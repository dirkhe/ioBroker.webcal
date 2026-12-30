import type { AdapterInstance } from '@iobroker/adapter-core';
import type { expect as ExpectType } from 'chai' with { 'resolution-mode': 'import' };
import dayjs from 'dayjs';
import sinon from 'sinon';
import { CalendarEvent, CalendarManager } from './calendarManager';
import { Event, EventManager } from './eventManager';
import { getAllIcalCalendarEvents, initLib } from './IcalCalendarEvent';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expect } = require('chai') as { expect: typeof ExpectType };

describe('reminders', () => {
    const start = new Date(2027, 0, 2, 6);
    const iso = (day: number, hour: number, minute = 0): string => new Date(2027, 0, day, hour, minute).toISOString();
    const write = sinon.stub().resolves();
    const warn = sinon.stub();
    const oldMidnight = CalendarEvent.todayMidnight;
    const oldNamespace = Event.namespace;
    let clock: sinon.SinonFakeTimers;
    let manager: EventManager;
    const adapter = {
        namespace: 'webcal.0',
        config: { daysEventFuture: 1, daysJSONFuture: 7, daysEventPast: 1, daysJSONPast: 0 },
        log: { warn, debug: sinon.stub(), silly: sinon.stub(), error: sinon.stub() },
        setStateChangedAsync: write,
        getStatesAsync: () => Promise.resolve({}),
        setTimeout: (fn: (...args: unknown[]) => void, ms: number, ...args: unknown[]) => setTimeout(fn, ms, ...args),
        clearTimeout: (id: NodeJS.Timeout) => clearTimeout(id),
    } as unknown as AdapterInstance;
    const i18n = {
        today: 'today',
        Tomorrow: 'tomorrow',
        from: 'from',
        until: 'until',
        inXDays: 'in %d days',
        allDay: 'all day',
    };

    beforeEach(() => {
        clock = sinon.useFakeTimers({
            now: start.getTime() - 11 * 60000,
            toFake: ['Date', 'setTimeout', 'clearTimeout'],
        });
        write.resetHistory();
        warn.resetHistory();
        initLib(adapter);
        manager = new EventManager(adapter, i18n);
        new CalendarManager(adapter, i18n);
        CalendarEvent.todayMidnight = dayjs().startOf('day');
    });

    afterEach(() => {
        manager.resetAll();
        CalendarEvent.todayMidnight = oldMidnight;
        Event.namespace = oldNamespace;
        clock.restore();
    });

    function load(reminders: string, extra: string[] = [], ids = ['one'], end = '20270102T061000'): void {
        manager.events.Bin ??= new Event({ name: 'Bin', reminders });
        const data = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            ...ids.flatMap(id => [
                'BEGIN:VEVENT',
                `UID:${id}`,
                'SUMMARY:Bin',
                'DTSTART:20270102T060000',
                `DTEND:${end}`,
                ...extra,
                'END:VEVENT',
            ]),
            'END:VCALENDAR',
        ].join('\r\n');
        const events = getAllIcalCalendarEvents(data, 'home', new Date(2027, 0, 2), new Date(2027, 0, 4), true);
        for (const event of events) {
            (event as CalendarEvent).searchForEvents(manager.events);
        }
        manager.syncFlags();
    }

    function state(name = 'reminder'): any {
        const calls = write.getCalls().filter(call => call.args[0] === `webcal.0.events.Bin.${name}`);
        return JSON.parse(calls.at(-1)!.args[1]);
    }

    it('combines simultaneous events, deduplicates times and keeps the original expiry across refreshes', () => {
        load('10m,10m, CAL', ['BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', 'END:VALARM'], ['one', 'two']);
        expect(state()).to.deep.equal({ next: [iso(2, 5, 50)] });
        clock.tick(60000);
        const now = state('data').map((item: object) => ({ ...item, reminder: '10m' }));
        expect(now).to.have.lengthOf(2);
        expect(state()).to.deep.equal({ now });
        clock.tick(10000);
        manager.resetAll(true);
        load('10m', [], []);
        expect(state()).to.deep.equal({ now });
        clock.tick(19999);
        expect(state()).to.deep.equal({ now });
        clock.tick(1);
        expect(state()).to.deep.equal({});
    });

    it('supports post-event reminders, local clock times, weeks and the calendar range warning', () => {
        load('1w, 8d, +2d, 0d 08:00, +1d 09:00, +15m, 0m, 1h, +2h');
        expect(warn.callCount).to.equal(2);
        expect(state()).to.deep.equal({ next: [iso(2, 6), iso(2, 6, 15), iso(2, 8), iso(3, 9), iso(4, 6)] });
        clock.tick(11 * 60000);
        expect(state().now[0].reminder).to.equal('0m');
        expect(state().next[0]).to.equal(iso(2, 6, 15));
        clock.tick(2 * 3600000);
        expect(state().now[0].reminder).to.equal('0d 08:00');
        manager.resetAll();
        expect(clock.countTimers()).to.equal(0);
    });

    it('schedules a multi-day appointment once and rejects invalid rules independently', () => {
        load('1h 12:00,0d 24:00,-10m,bad,10m', [], ['one'], '20270103T080000');
        expect(warn.callCount).to.equal(4);
        expect(state()).to.deep.equal({ next: [iso(2, 5, 50)] });
    });

    it('combines manual and recurring VALARM triggers relative to start and end', () => {
        load('CAL,5m', [
            'RRULE:FREQ=DAILY;COUNT=2',
            'BEGIN:VALARM',
            'TRIGGER:-PT10M',
            'END:VALARM',
            'BEGIN:VALARM',
            'TRIGGER;RELATED=END:PT5M',
            'END:VALARM',
        ]);
        expect(state()).to.deep.equal({
            next: [iso(2, 5, 50), iso(2, 5, 55), iso(2, 6, 15), iso(3, 5, 50), iso(3, 5, 55), iso(3, 6, 15)],
        });
        clock.tick(60000);
        expect(state().now[0].reminder).to.equal('CAL');
    });

    it('expires overlapping calendar alarms independently and accepts absolute UTC triggers', () => {
        const absolute = new Date(start.getTime() - 590000).toISOString().replace(/[-:]/g, '').replace('.000', '');
        load('CAL', [
            'BEGIN:VALARM',
            'TRIGGER:-PT10M',
            'END:VALARM',
            'BEGIN:VALARM',
            `TRIGGER;VALUE=DATE-TIME:${absolute}`,
            'END:VALARM',
        ]);
        clock.tick(60000);
        expect(state().now).to.have.lengthOf(1);
        clock.tick(10000);
        expect(state().now).to.have.lengthOf(2);
        clock.tick(20000);
        expect(state().now).to.have.lengthOf(1);
        clock.tick(10000);
        expect(state()).to.deep.equal({});
    });

    it('uses the previous local day for a fixed reminder and replaces the schedule on refresh', () => {
        load('1d 18:00', ['RRULE:FREQ=DAILY;COUNT=2']);
        expect(state()).to.deep.equal({ next: [iso(2, 18)] });
        manager.resetAll(true);
        load('1d 18:00');
        expect(state()).to.deep.equal({});
    });

    it('uses the local date of an all-day appointment even when midnight has passed', () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'BEGIN:VEVENT',
            'UID:all-day',
            'SUMMARY:Bin',
            'DTSTART;VALUE=DATE:20270102',
            'DTEND;VALUE=DATE:20270103',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n');
        manager.events.Bin = new Event({ name: 'Bin', reminders: '0d 08:00' });
        const [event] = getAllIcalCalendarEvents(ics, 'home', new Date(2027, 0, 2), new Date(2027, 0, 4), true);
        (event as CalendarEvent).searchForEvents(manager.events);
        manager.syncFlags();
        expect(state()).to.deep.equal({ next: [iso(2, 8)] });
        clock.tick(new Date(2027, 0, 2, 8).getTime() - Date.now());
        expect(state().now[0]).to.include({ timeText: 'all day', reminder: '0d 08:00' });
    });

    it('ignores calendar alarms unless CAL is configured and cancels removed appointments', () => {
        load('5m', ['BEGIN:VALARM', 'TRIGGER:-PT10M', 'END:VALARM']);
        expect(state()).to.deep.equal({ next: [iso(2, 5, 55)] });
        manager.resetAll(true);
        load('5m', [], []);
        expect(state()).to.deep.equal({});
        expect(clock.countTimers()).to.equal(0);
    });

    it('omits the reminder state for unconfigured events', () => {
        load(' ');
        expect(write.getCalls().some(call => call.args[0].endsWith('.reminder'))).to.equal(false);
    });
});
