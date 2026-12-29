import type { AdapterInstance } from '@iobroker/adapter-core';
import { utils } from '@iobroker/testing';
import type { expect as ExpectType } from 'chai' with { 'resolution-mode': 'import' };
import dayjs from 'dayjs';
import sinon from 'sinon';
import { CalendarEvent, CalendarManager, type ICalendarTimeRangObj, jsonEvent } from './calendarManager';
import { Event, EventManager } from './eventManager';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expect } = require('chai') as { expect: typeof ExpectType };

class TestCalendarEvent extends CalendarEvent {
    private occurrences: ICalendarTimeRangObj[];
    private index = 0;

    constructor(
        endDate: Date,
        calendarName: string,
        id: string | null,
        summary: string,
        description: string,
        occurrences: ICalendarTimeRangObj[],
    ) {
        super(endDate, calendarName, id);
        this.summary = summary;
        this.description = description;
        this.occurrences = occurrences;
    }

    getNextTimeObj(isFirstCall: boolean): ICalendarTimeRangObj | null {
        if (isFirstCall) {
            this.index = 0;
        }
        if (this.index < this.occurrences.length) {
            return this.occurrences[this.index++];
        }
        return null;
    }
}

const defaultI18n: Record<string, string> = {
    allDay: 'all day',
    from: 'from',
    until: 'until',
    couldNotFoundCalendar: 'could not found calendar for',
};

describe('calendarManager', () => {
    let manager: CalendarManager;
    let mockAdapter: ReturnType<typeof utils.unit.createMocks>['adapter'];

    beforeEach(() => {
        Event.namespace = 'events.';
        const mocks = utils.unit.createMocks({ name: 'webcal' });
        mockAdapter = mocks.adapter;
        new EventManager(mockAdapter as unknown as AdapterInstance, defaultI18n);
        manager = new CalendarManager(mockAdapter as unknown as AdapterInstance, defaultI18n);
        CalendarEvent.daysFuture = 3;
        CalendarEvent.daysPast = 0;
        CalendarEvent.todayMidnight = dayjs('2025-06-10T00:00:00').startOf('d');
    });

    describe('jsonEvent', () => {
        it('detects all-day events and formats toString properly', () => {
            const calEv = new TestCalendarEvent(new Date('2025-06-15'), 'cal1', 'id1', 'Trash', '', []);
            const d = new Date('2025-06-10T00:00:00');

            const allDay = new jsonEvent(calEv, d);
            expect(allDay.isAllday()).to.equal(true);
            expect(allDay.toString()).to.equal('all day');

            const startOnly = new jsonEvent(calEv, d, '08:00');
            expect(startOnly.isAllday()).to.equal(false);
            expect(startOnly.toString()).to.equal('from 08:00');

            const endOnly = new jsonEvent(calEv, d, undefined, '18:00');
            expect(endOnly.isAllday()).to.equal(false);
            expect(endOnly.toString()).to.equal('until 18:00');

            const range = new jsonEvent(calEv, d, '08:00', '18:00');
            expect(range.isAllday()).to.equal(false);
            expect(range.toString()).to.equal('from 08:00 until 18:00');
        });
    });

    describe('CalendarEvent.parseDateTime', () => {
        it('parses ISO date and datetime formats', () => {
            expect(CalendarEvent.parseDateTime('2025-03-15')).to.deep.equal({
                year: 2025,
                month: 3,
                day: 15,
                hour: 0,
                minute: 0,
                second: 0,
                isDate: true,
            });

            expect(CalendarEvent.parseDateTime('2025-03-15T14:30')).to.deep.equal({
                year: 2025,
                month: 3,
                day: 15,
                hour: 14,
                minute: 30,
                second: 0,
                isDate: false,
            });

            expect(CalendarEvent.parseDateTime('2025-03-15 09:05')).to.deep.equal({
                year: 2025,
                month: 3,
                day: 15,
                hour: 9,
                minute: 5,
                second: 0,
                isDate: false,
            });
        });

        it('parses German dot date/datetime and 2-digit years', () => {
            expect(CalendarEvent.parseDateTime('12.8.26')).to.deep.equal({
                year: 2026,
                month: 8,
                day: 12,
                hour: 0,
                minute: 0,
                second: 0,
                isDate: true,
            });

            expect(CalendarEvent.parseDateTime('9.8.23 23:00')).to.deep.equal({
                year: 2023,
                month: 8,
                day: 9,
                hour: 23,
                minute: 0,
                second: 0,
                isDate: false,
            });

            expect(CalendarEvent.parseDateTime('15.03.2025')).to.deep.equal({
                year: 2025,
                month: 3,
                day: 15,
                hour: 0,
                minute: 0,
                second: 0,
                isDate: true,
            });
        });

        it('parses slash dates and 12-hour pm times', () => {
            expect(CalendarEvent.parseDateTime('03/15/2025')).to.deep.equal({
                year: 2025,
                month: 3,
                day: 15,
                hour: 0,
                minute: 0,
                second: 0,
                isDate: true,
            });

            expect(CalendarEvent.parseDateTime('15/03/2025')).to.deep.equal({
                year: 2025,
                month: 3,
                day: 15,
                hour: 0,
                minute: 0,
                second: 0,
                isDate: true,
            });

            expect(CalendarEvent.parseDateTime('12.1.25 11:30 pm')).to.deep.equal({
                year: 2025,
                month: 1,
                day: 12,
                hour: 23,
                minute: 30,
                second: 0,
                isDate: false,
            });
        });

        it('returns year 0 for invalid or incomplete strings', () => {
            expect(CalendarEvent.parseDateTime('9.8').year).to.equal(0);
            expect(CalendarEvent.parseDateTime('invalid').year).to.equal(0);
        });
    });

    describe('CalendarEvent.getDateTimeISOStringFromEventDateTime', () => {
        it('formats date-only objects as YYYY-MM-DD', () => {
            const str = CalendarEvent.getDateTimeISOStringFromEventDateTime({
                year: 2025,
                month: 3,
                day: 5,
                hour: 0,
                minute: 0,
                second: 0,
                isDate: true,
            });
            expect(str).to.equal('2025-03-05');
        });

        it('formats datetime objects as ISO string', () => {
            const dt = {
                year: 2025,
                month: 6,
                day: 10,
                hour: 14,
                minute: 30,
                second: 0,
                isDate: false,
            };
            const expected = new Date(2025, 5, 10, 14, 30, 0).toISOString();
            expect(CalendarEvent.getDateTimeISOStringFromEventDateTime(dt)).to.equal(expected);
        });
    });

    describe('CalendarEvent.calcDays', () => {
        it('calculates single-day timed event', () => {
            const calEv = new TestCalendarEvent(new Date('2025-06-15'), 'cal1', 'id1', 'Meeting', '', []);
            const days = calEv.calcDays({
                start: dayjs('2025-06-11T10:00:00'),
                end: dayjs('2025-06-11T12:30:00'),
            });

            expect(Object.keys(days)).to.deep.equal(['1']);
            expect(days[1].startTime).to.equal('10:00');
            expect(days[1].endTime).to.equal('12:30');
        });

        it('handles single-day all-day event ending at next midnight', () => {
            const calEv = new TestCalendarEvent(new Date('2025-06-15'), 'cal1', 'id1', 'Holiday', '', []);
            const days = calEv.calcDays({
                start: dayjs('2025-06-10T00:00:00'),
                end: dayjs('2025-06-11T00:00:00'),
            });

            expect(Object.keys(days)).to.deep.equal(['0']);
            expect(days[0].isAllday()).to.equal(true);
        });

        it('keeps today as a full day when an ongoing event ends beyond the window', () => {
            CalendarEvent.daysPast = 0;
            CalendarEvent.daysFuture = 0;
            const event = new TestCalendarEvent(new Date('2025-06-10'), 'cal1', 'id1', 'Vacation', '', []);
            for (const end of ['2025-06-11T17:00:00', '2025-06-12T00:00:00']) {
                const days = event.calcDays({ start: dayjs('2025-06-09T14:00:00'), end: dayjs(end) });
                expect(Object.keys(days)).to.deep.equal(['0']);
                expect(days[0].isAllday()).to.equal(true);
            }
        });

        it('clips multi-day event to daysPast and daysFuture', () => {
            CalendarEvent.daysPast = 1;
            CalendarEvent.daysFuture = 2;
            const calEv = new TestCalendarEvent(new Date('2025-06-15'), 'cal1', 'id1', 'Vacation', '', []);

            const days = calEv.calcDays({
                start: dayjs('2025-06-08T14:00:00'), // day -2
                end: dayjs('2025-06-12T16:45:00'), // day +2
            });

            expect(
                Object.keys(days)
                    .map(Number)
                    .sort((a, b) => a - b),
            ).to.deep.equal([-1, 0, 1, 2]);
            expect(days[-1].isAllday()).to.equal(true);
            expect(days[0].isAllday()).to.equal(true);
            expect(days[1].isAllday()).to.equal(true);
            expect(days[2].startTime).to.equal(undefined);
            expect(days[2].endTime).to.equal('16:45');
        });

        it('handles zero-duration event (start equals end)', () => {
            const calEv = new TestCalendarEvent(new Date('2025-06-15'), 'cal1', 'id1', 'Reminder', '', []);
            const days = calEv.calcDays({
                start: dayjs('2025-06-10T09:15:00'),
                end: dayjs('2025-06-10T09:15:00'),
            });

            expect(Object.keys(days)).to.deep.equal(['0']);
            expect(days[0].startTime).to.equal('09:15');
            expect(days[0].endTime).to.equal('09:15');
        });
    });

    describe('CalendarEvent.searchForEvents', () => {
        it('matches events and adds all recurring occurrences', () => {
            const calEv = new TestCalendarEvent(
                new Date('2025-06-15'),
                'home',
                'uid-1',
                'Gelber Sack',
                'Abholung morgens',
                [
                    {
                        startDate: new Date('2025-06-10T00:00:00'),
                        endDate: new Date('2025-06-11T00:00:00'),
                    },
                    {
                        startDate: new Date('2025-06-12T00:00:00'),
                        endDate: new Date('2025-06-13T00:00:00'),
                    },
                ],
            );

            const matchingEvent = new Event({ name: 'Gelber Sack', calendars: ['home'] });
            const otherCalendarEvent = new Event({ name: 'Gelber Sack', calendars: ['work'] });
            const addSpy1 = sinon.spy(matchingEvent, 'addCalendarEvent');
            const addSpy2 = sinon.spy(otherCalendarEvent, 'addCalendarEvent');

            calEv.searchForEvents({
                matching: matchingEvent,
                other: otherCalendarEvent,
            });

            expect(addSpy1.callCount).to.equal(2);
            expect(addSpy2.callCount).to.equal(0);
            expect(Object.keys(matchingEvent.stateValues).map(Number)).to.deep.equal([0, 2]);
        });

        it('evaluates per-occurrence summary and description overrides during searchForEvents', () => {
            class OverrideCalendarEvent extends TestCalendarEvent {
                override hasOccurrenceOverrides(): boolean {
                    return true;
                }
            }

            const calEv = new OverrideCalendarEvent(new Date('2025-06-15'), 'home', 'uid-2', 'Sport', '', [
                {
                    startDate: new Date('2025-06-10T18:00:00'),
                    endDate: new Date('2025-06-10T19:00:00'),
                },
                {
                    startDate: new Date('2025-06-11T15:00:00'),
                    endDate: new Date('2025-06-11T16:00:00'),
                    summary: 'Sondertraining',
                    description: 'Turnhalle',
                },
            ]);

            const sportEvent = new Event({ name: 'Sport' });
            const specialEvent = new Event({ name: 'Sondertraining' });

            calEv.searchForEvents({
                sport: sportEvent,
                special: specialEvent,
            });

            expect(Object.keys(sportEvent.stateValues).map(Number)).to.deep.equal([0]);
            expect(Object.keys(specialEvent.stateValues).map(Number)).to.deep.equal([1]);
            expect(specialEvent.stateValues[1][0].summary).to.equal('Sondertraining');
            expect(specialEvent.stateValues[1][0].startTime).to.equal('15:00');
            expect(specialEvent.stateValues[1][0].endTime).to.equal('16:00');
        });
    });

    describe('CalendarManager', () => {
        it('initializes daysFuture and daysPast from max of event and JSON settings', () => {
            manager.init({
                daysEventFuture: 2,
                daysJSONFuture: 7,
                daysEventPast: 3,
                daysJSONPast: 1,
                events: [],
                calendars: [],
                intervall: 0,
            });

            expect(CalendarEvent.daysFuture).to.equal(7);
            expect(CalendarEvent.daysPast).to.equal(3);
        });

        it('registers calendars and sets first non-null as defaultCalendar', () => {
            const calA: webcal.ICalendarBase = {
                name: 'calA',
                loadEvents: sinon.stub().resolves(null),
                addEvent: sinon.stub().resolves({ ok: true }),
                updateEvent: sinon.stub().resolves({ ok: true }),
                deleteEvent: sinon.stub().resolves({ ok: true }),
            };
            const calB: webcal.ICalendarBase = {
                name: 'calB',
                loadEvents: sinon.stub().resolves(null),
                addEvent: sinon.stub().resolves({ ok: true }),
                updateEvent: sinon.stub().resolves({ ok: true }),
                deleteEvent: sinon.stub().resolves({ ok: true }),
            };

            manager.addCalendar(null, 'ignored');
            expect(manager.defaultCalendar).to.equal(null);

            manager.addCalendar(calA, 'calA');
            manager.addCalendar(calB, 'calB');

            expect(manager.defaultCalendar).to.equal(calA);
            expect(Object.keys(manager.calendars)).to.deep.equal(['calA', 'calB']);
        });

        it('fetchCalendars collects events and logs errors from failing calendars', async () => {
            const fakeEvent = new TestCalendarEvent(new Date(), 'okCal', '1', 'Test', '', []);
            const okCal: webcal.ICalendarBase = {
                name: 'okCal',
                loadEvents: sinon.stub().callsFake((arr: webcal.ICalendarEventBase[]) => {
                    arr.push(fakeEvent);
                    return Promise.resolve(null);
                }),
                addEvent: sinon.stub(),
                updateEvent: sinon.stub(),
                deleteEvent: sinon.stub(),
            };
            const failingCal: webcal.ICalendarBase = {
                name: 'failCal',
                loadEvents: sinon.stub().resolves('network timeout'),
                addEvent: sinon.stub(),
                updateEvent: sinon.stub(),
                deleteEvent: sinon.stub(),
            };

            manager.addCalendar(okCal, 'okCal');
            manager.addCalendar(failingCal, 'failCal');

            const events = await manager.fetchCalendars();
            expect(events).to.have.lengthOf(1);
            expect(events[0]).to.equal(fakeEvent);
            expect(mockAdapter.log.error).to.have.been.calledWith('could not fetch Calendar failCal: network timeout');
        });

        it('addEvent delegates to named or default calendar and handles missing calendar', async () => {
            const missingRes = await manager.addEvent({ summary: 'Test', startDate: '2025-06-10' }, 'unknown');
            expect(missingRes.ok).to.equal(false);
            expect(missingRes.errNo).to.equal(1);

            const cal: webcal.ICalendarBase = {
                name: 'primary',
                loadEvents: sinon.stub().resolves(null),
                addEvent: sinon.stub().resolves({ ok: true, message: 'created', errNo: 0 }),
                updateEvent: sinon.stub(),
                deleteEvent: sinon.stub(),
            };
            manager.addCalendar(cal, 'primary');

            const res = await manager.addEvent({ summary: 'Test', startDate: '2025-06-10' });
            expect(res.ok).to.equal(true);
            expect(cal.addEvent).to.have.been.calledOnceWithExactly({ summary: 'Test', startDate: '2025-06-10' });
        });
    });
});
