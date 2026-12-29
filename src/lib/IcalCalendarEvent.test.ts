import type { AdapterInstance } from '@iobroker/adapter-core';
import { utils } from '@iobroker/testing';
import type { expect as ExpectType } from 'chai' with { 'resolution-mode': 'import' };
import { getAllIcalCalendarEvents, IcalCalendarEvent, initLib } from './IcalCalendarEvent';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expect } = require('chai') as { expect: typeof ExpectType };

const sampleSingleEventIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//Test//EN',
    'BEGIN:VEVENT',
    'UID:single-event-1',
    'SUMMARY:Restmüll',
    'DESCRIPTION:Bitte rausstellen',
    'DTSTART:20250610T080000Z',
    'DTEND:20250610T100000Z',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n');

const sampleAppleBrokenXPropIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Apple Inc.//Mac OS X//EN',
    'BEGIN:VEVENT',
    'UID:apple-event-1',
    'X-APPLE-STRUCTURED-LOCATION;VALUE=URI;X-ADDRESS="Musterstr 1\n 12345 Stadt":geo:52.5,13.4',
    'SUMMARY:Apple Termin',
    'DTSTART:20250611T090000Z',
    'DTEND:20250611T100000Z',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n');

const sampleRecurringIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//Test//EN',
    'BEGIN:VEVENT',
    'UID:recur-1',
    'SUMMARY:Daily Standup',
    'DTSTART:20250610T090000Z',
    'DTEND:20250610T091500Z',
    'RRULE:FREQ=DAILY;COUNT=5',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n');

const sampleMultiEventIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//Test//EN',
    'BEGIN:VEVENT',
    'UID:ev-in-range',
    'SUMMARY:In Range',
    'DTSTART:20250610T100000Z',
    'DTEND:20250610T110000Z',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:ev-out-of-range',
    'SUMMARY:Out Of Range',
    'DTSTART:20250620T100000Z',
    'DTEND:20250620T110000Z',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n');

describe('IcalCalendarEvent', () => {
    let mockAdapter: ReturnType<typeof utils.unit.createMocks>['adapter'];

    beforeEach(() => {
        const mocks = utils.unit.createMocks({ name: 'webcal' });
        mockAdapter = mocks.adapter;
        initLib(mockAdapter as unknown as AdapterInstance);
    });

    describe('fromData & getNextTimeObj', () => {
        it('parses a single VEVENT and returns time range only on first call', () => {
            const start = new Date('2025-06-09T00:00:00Z');
            const end = new Date('2025-06-15T23:59:59Z');
            const ev = IcalCalendarEvent.fromData(sampleSingleEventIcs, 'home', start, end);

            expect(ev).to.not.equal(null);
            expect(ev!.id).to.equal('single-event-1');
            expect(ev!.summary).to.equal('Restmüll');
            expect(ev!.description).to.equal('Bitte rausstellen');
            expect(ev!.calendarName).to.equal('home');

            const first = ev!.getNextTimeObj(true);
            expect(first).to.not.equal(null);
            expect(first!.startDate.toISOString()).to.equal('2025-06-10T08:00:00.000Z');
            expect(first!.endDate.toISOString()).to.equal('2025-06-10T10:00:00.000Z');
            expect(ev!.getNextTimeObj(false)).to.equal(null);
        });

        it('strips X- properties that can break ical parsing (Apple calendar workaround)', () => {
            const ev = IcalCalendarEvent.fromData(
                sampleAppleBrokenXPropIcs,
                'apple',
                new Date('2025-06-10T00:00:00Z'),
                new Date('2025-06-15T23:59:59Z'),
            );

            expect(ev).to.not.equal(null);
            expect(ev!.summary).to.equal('Apple Termin');
            expect(ev!.id).to.equal('apple-event-1');
        });

        it('returns null and logs error on invalid ICS input', () => {
            const ev = IcalCalendarEvent.fromData(
                'NOT VALID ICAL DATA',
                'home',
                new Date('2025-06-10T00:00:00Z'),
                new Date('2025-06-15T23:59:59Z'),
            );

            expect(ev).to.equal(null);
            expect(mockAdapter.log.error).to.have.been.calledOnce;
        });

        it('expands recurring events up to endDate and resets on isFirstCall=true', () => {
            const start = new Date('2025-06-10T00:00:00Z');
            const end = new Date('2025-06-12T23:59:59Z'); // allows Jun 10, 11, 12 (3 of 5)
            const ev = IcalCalendarEvent.fromData(sampleRecurringIcs, 'work', start, end);

            expect(ev).to.not.equal(null);
            const occurrences: string[] = [];
            let current = ev!.getNextTimeObj(true);
            while (current) {
                occurrences.push(current.startDate.toISOString());
                current = ev!.getNextTimeObj(false);
            }
            expect(occurrences).to.deep.equal([
                '2025-06-10T09:00:00.000Z',
                '2025-06-11T09:00:00.000Z',
                '2025-06-12T09:00:00.000Z',
            ]);

            // Calling with isFirstCall = true restarts iteration
            const restarted = ev!.getNextTimeObj(true);
            expect(restarted?.startDate.toISOString()).to.equal('2025-06-10T09:00:00.000Z');
        });

        it('applies modified startDate and endDate for a single changed occurrence (issue #152)', () => {
            const icsWithModifiedOccurrence = [
                'BEGIN:VCALENDAR',
                'VERSION:2.0',
                'PRODID:-//Test//Test//EN',
                'BEGIN:VTIMEZONE',
                'TZID:Europe/Berlin',
                'BEGIN:DAYLIGHT',
                'TZOFFSETFROM:+0100',
                'TZOFFSETTO:+0200',
                'TZNAME:CEST',
                'DTSTART:19700329T020000',
                'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
                'END:DAYLIGHT',
                'BEGIN:STANDARD',
                'TZOFFSETFROM:+0200',
                'TZOFFSETTO:+0100',
                'TZNAME:CET',
                'DTSTART:19701025T030000',
                'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
                'END:STANDARD',
                'END:VTIMEZONE',
                'BEGIN:VEVENT',
                'UID:issue-152',
                'SUMMARY:Sonntagstermin',
                'DTSTART;TZID=Europe/Berlin:20260816T120000',
                'DTEND;TZID=Europe/Berlin:20260816T130000',
                'RRULE:FREQ=WEEKLY;COUNT=3',
                'END:VEVENT',
                'BEGIN:VEVENT',
                'UID:issue-152',
                'RECURRENCE-ID;TZID=Europe/Berlin:20260823T120000',
                'SUMMARY:Sonntagstermin',
                'DTSTART;TZID=Europe/Berlin:20260823T150000',
                'DTEND;TZID=Europe/Berlin:20260823T163000',
                'END:VEVENT',
                'END:VCALENDAR',
            ].join('\r\n');

            const start = new Date('2026-08-16T00:00:00Z');
            const end = new Date('2026-08-31T23:59:59Z');
            const ev = IcalCalendarEvent.fromData(icsWithModifiedOccurrence, 'radical', start, end);

            expect(ev).to.not.equal(null);
            const occurrences: Array<{ start: string; end: string }> = [];
            let current = ev!.getNextTimeObj(true);
            while (current) {
                occurrences.push({
                    start: current.startDate.toISOString(),
                    end: current.endDate.toISOString(),
                });
                current = ev!.getNextTimeObj(false);
            }

            expect(occurrences).to.deep.equal([
                { start: '2026-08-16T10:00:00.000Z', end: '2026-08-16T11:00:00.000Z' },
                { start: '2026-08-23T13:00:00.000Z', end: '2026-08-23T14:30:00.000Z' },
                { start: '2026-08-30T10:00:00.000Z', end: '2026-08-30T11:00:00.000Z' },
            ]);
        });

        it('finds master VEVENT even when exception VEVENT appears first in ICS', () => {
            const icsExceptionFirst = [
                'BEGIN:VCALENDAR',
                'VERSION:2.0',
                'PRODID:-//Test//Test//EN',
                'BEGIN:VEVENT',
                'UID:order-test',
                'RECURRENCE-ID:20260823T120000Z',
                'SUMMARY:Serie',
                'DTSTART:20260824T090000Z',
                'DTEND:20260824T100000Z',
                'END:VEVENT',
                'BEGIN:VEVENT',
                'UID:order-test',
                'SUMMARY:Serie',
                'DTSTART:20260816T120000Z',
                'DTEND:20260816T130000Z',
                'RRULE:FREQ=WEEKLY;COUNT=3',
                'END:VEVENT',
                'END:VCALENDAR',
            ].join('\r\n');

            const ev = IcalCalendarEvent.fromData(
                icsExceptionFirst,
                'radical',
                new Date('2026-08-16T00:00:00Z'),
                new Date('2026-08-31T23:59:59Z'),
            );

            expect(ev).to.not.equal(null);
            const starts: string[] = [];
            let current = ev!.getNextTimeObj(true);
            while (current) {
                starts.push(current.startDate.toISOString());
                current = ev!.getNextTimeObj(false);
            }

            expect(starts).to.deep.equal([
                '2026-08-16T12:00:00.000Z',
                '2026-08-24T09:00:00.000Z',
                '2026-08-30T12:00:00.000Z',
            ]);
        });

        it('handles modified occurrence moved backward into range and skips occurrences moved out of range', () => {
            const icsMovedAcrossRange = [
                'BEGIN:VCALENDAR',
                'VERSION:2.0',
                'PRODID:-//Test//Test//EN',
                'BEGIN:VEVENT',
                'UID:moved-range',
                'SUMMARY:Serie',
                'DTSTART:20260816T120000Z',
                'DTEND:20260816T130000Z',
                'RRULE:FREQ=WEEKLY',
                'END:VEVENT',
                // Aug 23 moved OUT of range (to Sep 05)
                'BEGIN:VEVENT',
                'UID:moved-range',
                'RECURRENCE-ID:20260823T120000Z',
                'SUMMARY:Serie',
                'DTSTART:20260905T120000Z',
                'DTEND:20260905T130000Z',
                'END:VEVENT',
                // Aug 30 (originally out of range) moved INTO range (to Aug 22)
                'BEGIN:VEVENT',
                'UID:moved-range',
                'RECURRENCE-ID:20260830T120000Z',
                'SUMMARY:Serie',
                'DTSTART:20260822T150000Z',
                'DTEND:20260822T160000Z',
                'END:VEVENT',
                'END:VCALENDAR',
            ].join('\r\n');

            const ev = IcalCalendarEvent.fromData(
                icsMovedAcrossRange,
                'radical',
                new Date('2026-08-16T00:00:00Z'),
                new Date('2026-08-25T23:59:59Z'),
            );

            expect(ev).to.not.equal(null);
            const starts: string[] = [];
            let current = ev!.getNextTimeObj(true);
            while (current) {
                starts.push(current.startDate.toISOString());
                current = ev!.getNextTimeObj(false);
            }

            expect(starts).to.deep.equal(['2026-08-16T12:00:00.000Z', '2026-08-22T15:00:00.000Z']);
        });
    });

    describe('getAllIcalCalendarEvents', () => {
        it('includes a biweekly Monday series that started before the requested day (#122)', () => {
            const ics = [
                'BEGIN:VCALENDAR',
                'VERSION:2.0',
                'BEGIN:VEVENT',
                'UID:biweekly',
                'SUMMARY:Putzfrau',
                'DTSTART;TZID=Europe/Berlin:20250407T071500',
                'DTEND;TZID=Europe/Berlin:20250407T093000',
                'RRULE:FREQ=WEEKLY;WKST=MO;INTERVAL=2;BYDAY=MO',
                'END:VEVENT',
                'END:VCALENDAR',
            ].join('\r\n');
            const monday = new Date('2025-05-05T00:00:00');
            const events = getAllIcalCalendarEvents(ics, 'home', monday, new Date('2025-05-05T23:59:59'), true);
            expect(events).to.have.lengthOf(1);
            const event = events[0] as IcalCalendarEvent;
            expect(event.getNextTimeObj(true)?.startDate).to.deep.equal(new Date('2025-05-05T07:15:00'));
            expect(event.getNextTimeObj(false)).to.equal(null);
            const offWeek = getAllIcalCalendarEvents(
                ics,
                'home',
                new Date('2025-05-12T00:00:00'),
                new Date('2025-05-12T23:59:59'),
                true,
            );
            expect(offWeek).to.have.lengthOf(0);
        });

        it('keeps ongoing events and distinguishes midnight reminders from events ending at midnight', () => {
            const start = new Date('2025-06-14T00:00:00Z');
            const end = new Date('2025-06-14T23:59:59Z');
            const count = (from: string, to: string): number => {
                const ics = sampleSingleEventIcs.replace('20250610T080000Z', from).replace('20250610T100000Z', to);
                return getAllIcalCalendarEvents(ics, 'home', start, end, true).length;
            };
            expect(count('20250613T140000Z', '20250615T170000Z')).to.equal(1);
            expect(count('20250613T140000Z', '20250614T000000Z')).to.equal(0);
            expect(count('20250614T000000Z', '20250614T000000Z')).to.equal(1);
        });

        it('returns all events or filters by date range when checkDateRange is true', () => {
            const start = new Date('2025-06-09T00:00:00Z');
            const end = new Date('2025-06-12T23:59:59Z');

            const all = getAllIcalCalendarEvents(sampleMultiEventIcs, 'cal', start, end, false);
            expect(all).to.have.lengthOf(2);

            const filtered = getAllIcalCalendarEvents(sampleMultiEventIcs, 'cal', start, end, true);
            expect(filtered).to.have.lengthOf(1);
            expect(filtered[0].summary).to.equal('In Range');
        });

        it('does not duplicate exception VEVENTs when master VEVENT with same UID is present', () => {
            const icsWithException = [
                'BEGIN:VCALENDAR',
                'VERSION:2.0',
                'PRODID:-//Test//Test//EN',
                'BEGIN:VEVENT',
                'UID:ro-series',
                'SUMMARY:Serie',
                'DTSTART:20250610T100000Z',
                'DTEND:20250610T110000Z',
                'RRULE:FREQ=DAILY;COUNT=2',
                'END:VEVENT',
                'BEGIN:VEVENT',
                'UID:ro-series',
                'RECURRENCE-ID:20250611T100000Z',
                'SUMMARY:Serie Verschoben',
                'DTSTART:20250611T140000Z',
                'DTEND:20250611T150000Z',
                'END:VEVENT',
                'END:VCALENDAR',
            ].join('\r\n');

            const events = getAllIcalCalendarEvents(
                icsWithException,
                'cal',
                new Date('2025-06-09T00:00:00Z'),
                new Date('2025-06-15T23:59:59Z'),
                false,
            );
            expect(events).to.have.lengthOf(1);
        });

        it('returns empty array and logs error on malformed ICS', () => {
            const res = getAllIcalCalendarEvents('BROKEN', 'cal', new Date(), new Date(), true);
            expect(res).to.deep.equal([]);
            expect(mockAdapter.log.error).to.have.been.calledOnce;
        });
    });

    describe('createIcalEventString', () => {
        it('creates a valid iCal string with optional fields and round-trips through fromData', () => {
            const ics = IcalCalendarEvent.createIcalEventString({
                id: 'custom-uid-42',
                summary: 'Party',
                description: 'Bring snacks',
                location: 'Garden',
                organizer: 'mailto:host@example.com',
                color: 'blue',
                startDate: {
                    year: 2025,
                    month: 7,
                    day: 20,
                    hour: 18,
                    minute: 30,
                    second: 0,
                    isDate: false,
                },
                endDate: {
                    year: 2025,
                    month: 7,
                    day: 20,
                    hour: 22,
                    minute: 0,
                    second: 0,
                    isDate: false,
                },
            });

            expect(ics).to.include('PRODID:-//ioBroker.webCal');
            expect(ics).to.include('UID:custom-uid-42');
            expect(ics).to.include('LOCATION:Garden');
            expect(ics).to.include('COLOR:blue');

            const parsed = IcalCalendarEvent.fromData(
                ics,
                'home',
                new Date('2025-07-01T00:00:00Z'),
                new Date('2025-07-31T23:59:59Z'),
            );
            expect(parsed).to.not.equal(null);
            expect(parsed!.summary).to.equal('Party');
            expect(parsed!.description).to.equal('Bring snacks');
            expect(parsed!.id).to.equal('custom-uid-42');
        });

        it('generates an iob_ id and default description when omitted', () => {
            const data: webcal.ICalendarEventData = {
                summary: 'All Day Event',
                startDate: '2025-08-01',
            };
            const ics = IcalCalendarEvent.createIcalEventString(data);

            expect(data.id).to.match(/^iob_\d+$/);
            expect(ics).to.include('DESCRIPTION:ioBroker webCal');
            expect(ics).to.include('SUMMARY:All Day Event');
        });
    });
});
