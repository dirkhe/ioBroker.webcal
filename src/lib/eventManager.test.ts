import type { AdapterInstance } from '@iobroker/adapter-core';
import { utils } from '@iobroker/testing';
import type { expect as ExpectType } from 'chai' with { 'resolution-mode': 'import' };
import sinon from 'sinon';
import { CalendarEvent, jsonEvent } from './calendarManager';
import { Event, EventManager } from './eventManager';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expect } = require('chai') as { expect: typeof ExpectType };

class DummyCalEvent extends CalendarEvent {
    getNextTimeObj(): null {
        return null;
    }
}

const defaultI18n: Record<string, string> = {
    allDay: 'all day',
    from: 'from',
    until: 'until',
    now: 'now',
    today: 'today',
    day: 'day',
    days: 'days',
    starttime: 'starttime',
    addEvent: 'add Event',
    createNewEvent: 'create new Event in calendar, see Readme',
    Tomorrow: 'Tomorrow',
    yesterday: 'Yesterday',
    xDaysAgo: '%d days ago',
    inXDays: 'in %d days',
    dateOrPeriod: 'date or time period',
    nextEvent: 'next Event',
    weekDaysFull0: 'Sunday',
    weekDaysFull1: 'Monday',
    weekDaysFull2: 'Tuesday',
    weekDaysFull3: 'Wednesday',
    weekDaysFull4: 'Thursday',
    weekDaysFull5: 'Friday',
    weekDaysFull6: 'Saturday',
};

describe('eventManager', () => {
    let mockAdapter: ReturnType<typeof utils.unit.createMocks>['adapter'];
    let database: ReturnType<typeof utils.unit.createMocks>['database'];
    let eventManager: EventManager;
    let clock: sinon.SinonFakeTimers | undefined;

    beforeEach(() => {
        Event.namespace = 'events.';
        Event.daysFuture = 3;
        Event.daysPast = 0;

        const mocks = utils.unit.createMocks({ name: 'webcal' });
        mockAdapter = mocks.adapter;
        mockAdapter.setTimeout = sinon
            .stub()
            .callsFake((fn: (...args: unknown[]) => void, ms: number, ...args: unknown[]) =>
                setTimeout(fn, ms, ...args),
            ) as any;
        mockAdapter.clearTimeout = sinon.stub().callsFake((id: any) => clearTimeout(id)) as any;
        database = mocks.database;
        eventManager = new EventManager(mockAdapter as unknown as AdapterInstance, defaultI18n);
    });

    afterEach(() => {
        eventManager.resetAll();
        if (eventManager.iQontrolTimerID) {
            clearTimeout(eventManager.iQontrolTimerID);
            eventManager.iQontrolTimerID = undefined;
        }
        if (clock) {
            clock.restore();
            clock = undefined;
        }
    });

    describe('Event', () => {
        it('sanitizes id, builds case-insensitive regEx, and filters empty calendars', () => {
            const ev1 = new Event({
                name: 'Bio Müll (Haus)!',
                calendars: ['', 'home'],
                useIQontrol: true,
            });
            expect(ev1.id).to.equal('BioMllHaus');
            expect(ev1.calendars).to.deep.equal(['home']);
            expect(ev1.useIQontrol).to.equal(true);
            expect(ev1.checkCalendarContent('bio müll (haus)! heute', 'home')).to.equal(true);
            expect(ev1.checkCalendarContent('bio müll (haus)! heute', 'work')).to.equal(false);

            const ev2 = new Event({
                name: 'Trash',
                regEx: 'gelber\\s+sack',
                calendars: [''],
            });
            expect(ev2.calendars).to.equal(undefined);
            expect(ev2.checkCalendarContent('Gelber  Sack', 'any')).to.equal(true);
            expect(ev2.checkCalendarContent('Trash', 'any')).to.equal(true);
        });

        it('merges overlapping and non-overlapping today timeframes in addCalendarEvent', () => {
            const calEv = new DummyCalEvent(new Date(), 'home', 'id1');
            const ev = new Event({ name: 'Work' });
            const baseDate = new Date('2025-06-10T00:00:00');

            ev.addCalendarEvent({ 0: new jsonEvent(calEv, baseDate, '10:00', '12:00') });
            ev.addCalendarEvent({ 0: new jsonEvent(calEv, baseDate, '14:00', '16:00') });
            ev.addCalendarEvent({ 0: new jsonEvent(calEv, baseDate, '08:00', '09:00') });
            ev.addCalendarEvent({ 0: new jsonEvent(calEv, baseDate, '11:00', '13:00') });

            expect(ev.nowFlag).to.not.equal(null);
            expect(ev.nowFlag?.allDay).to.equal(false);
            expect(ev.nowFlag?.times).to.deep.equal([
                { start: '08:00', end: '09:00' },
                { start: '10:00', end: '13:00' },
                { start: '14:00', end: '16:00' },
            ]);
        });

        it('promotes nowFlag to allDay when merged range covers 00:00 to 23:59', () => {
            const calEv = new DummyCalEvent(new Date(), 'home', 'id1');
            const ev = new Event({ name: 'AllDay' });
            const baseDate = new Date('2025-06-10T00:00:00');

            ev.addCalendarEvent({ 0: new jsonEvent(calEv, baseDate, '10:00', '23:59') });
            ev.addCalendarEvent({ 0: new jsonEvent(calEv, baseDate, '00:00', '12:00') });

            expect(ev.nowFlag?.allDay).to.equal(true);
        });

        it('syncFlags updates day states, json data, next state, and now state with timer transitions', async () => {
            clock = sinon.useFakeTimers({
                now: new Date(2025, 5, 10, 9, 55, 0).getTime(),
                toFake: ['Date', 'setTimeout', 'clearTimeout'],
            });

            const calEv = new DummyCalEvent(new Date(2025, 5, 15), 'home', 'id1');
            calEv.summary = 'Meeting';
            const ev = new Event({ name: 'Meeting' });

            const todayDate = new Date(2025, 5, 10, 10, 0, 0);
            const tomorrowDate = new Date(2025, 5, 11, 14, 0, 0);
            ev.addCalendarEvent({
                0: new jsonEvent(calEv, todayDate, '10:00', '11:00'),
                1: new jsonEvent(calEv, tomorrowDate, '14:00', '15:00'),
            });

            database.publishStates({
                'webcal.0.events.Meeting.0': { val: '' },
                'webcal.0.events.Meeting.1': { val: '' },
                'webcal.0.events.Meeting.now': { val: '' },
            });

            ev.syncFlags();
            await new Promise(resolve => setImmediate(resolve));

            expect(mockAdapter.setStateChangedAsync).to.have.been.calledWith(
                'webcal.0.events.Meeting.0',
                'from 10:00 until 11:00',
                true,
            );
            expect(mockAdapter.setStateChangedAsync).to.have.been.calledWith(
                'webcal.0.events.Meeting.1',
                'from 14:00 until 15:00',
                true,
            );
            expect(mockAdapter.setStateChangedAsync).to.have.been.calledWith(
                'webcal.0.events.Meeting.next',
                todayDate.toISOString(),
                true,
            );
            // Before 10:00 -> now is ''
            expect(mockAdapter.setStateChangedAsync).to.have.been.calledWith('webcal.0.events.Meeting.now', '', true);

            const dataCall = mockAdapter.setStateChangedAsync
                .getCalls()
                .find(c => c.args[0] === 'webcal.0.events.Meeting.data');
            expect(dataCall).to.not.equal(undefined);
            const parsedData = JSON.parse(dataCall!.args[1] as string);
            expect(parsedData).to.have.lengthOf(2);
            expect(parsedData[0].dateText).to.equal('today');
            expect(parsedData[1].dateText).to.equal('Tomorrow');

            // Advance 5 minutes to 10:00 -> now becomes 'from 10:00 until 11:00'
            clock.tick(5 * 60 * 1000);
            expect(mockAdapter.setStateChangedAsync).to.have.been.calledWith(
                'webcal.0.events.Meeting.now',
                'from 10:00 until 11:00',
                true,
            );

            // Advance 60 minutes to 11:00 -> now resets to ''
            clock.tick(60 * 60 * 1000);
            expect(mockAdapter.setStateChangedAsync.lastCall.args).to.deep.equal([
                'webcal.0.events.Meeting.now',
                '',
                true,
            ]);

            ev.reset();
        });
    });

    describe('EventManager', () => {
        it('syncs existing, deleted, and newly configured event channels and states', async () => {
            clock = sinon.useFakeTimers({
                now: new Date(2025, 5, 10, 12, 0, 0).getTime(),
                toFake: ['Date', 'setTimeout', 'clearTimeout'],
            });

            mockAdapter.getChannelsOf = sinon.stub().callsFake((_parent: string, cb: any) => {
                cb(null, [{ _id: 'webcal.0.events.KeepMe' }, { _id: 'webcal.0.events.DeleteMe' }]);
            }) as any;
            mockAdapter.createChannel = sinon.stub().callsFake((_parent: string, id: string, cb: any) => {
                database.publishChannelObjects({ _id: `webcal.0.events.${id}`, common: { name: id }, native: {} });
                cb(null, { id: `webcal.0.events.${id}` });
            }) as any;
            mockAdapter.delObjectAsync = sinon.stub().resolves() as any;
            database.publishStateObjects(
                {
                    _id: 'webcal.0.events.KeepMe.0',
                    common: { name: 'today', type: 'string', role: 'text', read: true, write: false },
                    native: {},
                },
                {
                    _id: 'webcal.0.events.KeepMe.5',
                    common: { name: 'old', type: 'string', role: 'text', read: true, write: false },
                    native: {},
                },
            );
            database.publishStates({
                'webcal.0.events.KeepMe.0': { val: '' },
                'webcal.0.events.KeepMe.5': { val: '' },
            });

            eventManager.init({
                daysEventFuture: 1,
                daysEventPast: 1,
                daysJSONFuture: 1,
                daysJSONPast: 0,
                intervall: 0,
                calendars: [],
                events: [{ name: 'KeepMe' }, { name: 'NewOne', useIQontrol: true, reminders: 'CAL' }],
            });

            await new Promise(resolve => setImmediate(resolve));

            expect(mockAdapter.delObjectAsync).to.have.been.calledWith('webcal.0.events.DeleteMe', { recursive: true });
            expect(mockAdapter.delObjectAsync).to.have.been.calledWith('webcal.0.events.KeepMe.5');
            expect(database.hasObject('webcal.0.events.NewOne')).to.equal(true);

            const reminder = database.getObject('webcal.0.events.NewOne.reminder') as ioBroker.StateObject;
            expect(reminder.common).to.include({ role: 'json', type: 'string', write: false, def: '{}' });
            expect(database.hasObject('webcal.0.events.KeepMe.reminder')).to.equal(false);

            const newOneAddEventObj = database.getObject('webcal.0.events.NewOne.addEvent') as ioBroker.StateObject;
            expect(newOneAddEventObj).to.not.equal(undefined);
            expect(newOneAddEventObj.common.custom?.['iqontrol.0']?.enabled).to.equal(true);

            // Trigger 2000ms timer for syncIQontrolStates
            await clock.tickAsync(2000);

            const updatedObj = database.getObject('webcal.0.events.NewOne.addEvent') as ioBroker.StateObject;
            expect(updatedObj.common.custom?.['iqontrol.0']?.states).to.include({
                0: 'today',
                1: 'Tomorrow',
                2: 'Thursday in 2 days',
            });
        });
    });
});
