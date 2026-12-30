import type { AdapterInstance } from '@iobroker/adapter-core';
import { utils } from '@iobroker/testing';
import type { expect as ExpectType } from 'chai' with { 'resolution-mode': 'import' };
import proxyquire from 'proxyquire';
import sinon from 'sinon';
import type {
    GoogleCalendar as GoogleCalendarType,
    GoogleCalendarEvent as GoogleCalendarEventType,
    initLib as googleInitLibType,
} from './google';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expect } = require('chai') as { expect: typeof ExpectType };

describe('google', () => {
    let oauth2Instance: { setCredentials: sinon.SinonStub };
    let calendarClient: {
        calendarList: { list: sinon.SinonStub };
        events: {
            list: sinon.SinonStub;
            insert: sinon.SinonStub;
            delete: sinon.SinonStub;
        };
    };
    let GoogleCalendar: typeof GoogleCalendarType;
    let GoogleCalendarEvent: typeof GoogleCalendarEventType;
    let initLib: typeof googleInitLibType;

    const baseConfig: webcal.IConfigCalendar = {
        inactive: false,
        name: 'Family',
        serverUrl: '',
        username: '',
        authMethod: 'google',
        tokenUrl: '',
        refreshToken: 'refresh-tok',
        clientId: 'client-id',
        password: 'client-secret',
        ignoreSSL: false,
    };

    beforeEach(() => {
        oauth2Instance = { setCredentials: sinon.stub() };
        calendarClient = {
            calendarList: {
                list: sinon.stub().resolves({
                    data: {
                        items: [
                            { id: 'primary-id', summary: 'Main', primary: true },
                            { id: 'family-id', summary: 'family' },
                        ],
                    },
                }),
            },
            events: {
                list: sinon.stub().resolves({ data: { items: [] } }),
                insert: sinon.stub().resolves({ data: { id: 'created-1' }, statusText: 'OK' }),
                delete: sinon.stub().resolves({ status: 204, statusText: 'No Content' }),
            },
        };

        const googleMock = {
            auth: {
                OAuth2: sinon.stub().returns(oauth2Instance),
            },
            calendar: sinon.stub().returns(calendarClient),
        };

        const mod = proxyquire('./google', {
            googleapis: { google: googleMock, '@noCallThru': true },
        });
        GoogleCalendar = mod.GoogleCalendar;
        GoogleCalendarEvent = mod.GoogleCalendarEvent;
        initLib = mod.initLib;

        const mocks = utils.unit.createMocks({ name: 'webcal' });
        initLib(mocks.adapter as unknown as AdapterInstance, 'Europe/Berlin');
    });

    describe('GoogleCalendarEvent', () => {
        it('parses all-day and timed Google events', () => {
            const allDay = new GoogleCalendarEvent(
                {
                    id: 'g-1',
                    summary: 'Urlaub',
                    description: 'Frei',
                    start: { date: '2025-06-10' },
                    end: { date: '2025-06-11' },
                },
                'Family',
                new Date('2025-06-20'),
            );

            const t1 = allDay.getNextTimeObj(true);
            expect(t1).to.not.equal(null);
            expect(t1!.startDate.getTime()).to.equal(new Date('2025-06-10T00:00').getTime());
            expect(t1!.endDate.getTime()).to.equal(new Date('2025-06-11T23:59').getTime());
            expect(allDay.getNextTimeObj(false)).to.equal(null);

            const timed = new GoogleCalendarEvent(
                {
                    id: 'g-2',
                    summary: 'Call',
                    reminders: { overrides: [{ method: 'popup', minutes: 15 }] },
                    start: { dateTime: '2025-06-10T14:00:00Z' },
                    end: { dateTime: '2025-06-10T15:00:00Z' },
                },
                'Family',
                new Date('2025-06-20'),
            );

            const t2 = timed.getNextTimeObj(true);
            expect(t2!.alarms).to.deep.equal([Date.parse('2025-06-10T13:45:00Z')]);
            expect(t2!.startDate.toISOString()).to.equal('2025-06-10T14:00:00.000Z');
            expect(t2!.endDate.toISOString()).to.equal('2025-06-10T15:00:00.000Z');
        });
    });

    describe('GoogleCalendar', () => {
        it('loadEvents matches calendar case-insensitively or falls back to primary', async () => {
            calendarClient.events.list.resolves({
                data: {
                    items: [
                        { id: 'ev-1', summary: 'Birthday', start: { date: '2025-06-10' }, end: { date: '2025-06-10' } },
                    ],
                },
            });

            const cal = new GoogleCalendar(baseConfig);
            const events: webcal.ICalendarEventBase[] = [];
            const err = await cal.loadEvents(
                events,
                new Date('2025-06-09T00:00:00Z'),
                new Date('2025-06-12T00:00:00Z'),
            );

            expect(err).to.equal(null);
            expect(calendarClient.events.list.firstCall.args[0]).to.deep.include({
                calendarId: 'family-id',
                singleEvents: true,
                orderBy: 'startTime',
                timeZone: 'Europe/Berlin',
            });
            expect(events).to.have.lengthOf(1);
            expect(events[0].summary).to.equal('Birthday');

            // Fallback to primary when no summary matches
            const otherCal = new GoogleCalendar({ ...baseConfig, name: 'NonMatching' });
            await otherCal.loadEvents([], new Date('2025-06-09T00:00:00Z'), new Date('2025-06-12T00:00:00Z'));
            expect(calendarClient.events.list.secondCall.args[0].calendarId).to.equal('primary-id');
        });

        it('loadEvents returns error message on API failure', async () => {
            calendarClient.events.list.rejects(new Error('quota exceeded'));
            const cal = new GoogleCalendar(baseConfig);
            const err = await cal.loadEvents([], new Date(), new Date());
            expect(err).to.equal('quota exceeded');
        });

        it('addEvent formats date/dateTime and optional fields, and catches errors', async () => {
            const cal = new GoogleCalendar(baseConfig);

            const res1 = await cal.addEvent({
                summary: 'All Day',
                startDate: '2025-06-10',
                location: 'Home',
                organizer: 'Dirk',
                color: '2',
            });
            expect(res1).to.deep.equal({ ok: true, message: 'OK' });
            expect(calendarClient.events.insert.firstCall.args[0]).to.deep.equal({
                calendarId: 'family-id',
                requestBody: {
                    summary: 'All Day',
                    description: 'ioBroker webCal',
                    start: { date: '2025-06-10' },
                    end: { date: '2025-06-10' },
                    location: 'Home',
                    organizer: { displayName: 'Dirk' },
                    colorId: '2',
                },
            });

            calendarClient.events.insert.rejects(new Error('insert error'));
            const res2 = await cal.addEvent({
                summary: 'Timed',
                startDate: { year: 2025, month: 6, day: 10, hour: 12, minute: 0, second: 0, isDate: false },
                endDate: { year: 2025, month: 6, day: 10, hour: 13, minute: 0, second: 0, isDate: false },
            });
            expect(res2).to.deep.equal({ ok: false, message: 'insert error' });
        });

        it('updateEvent throws not implemented and deleteEvent handles status and errors', async () => {
            const cal = new GoogleCalendar(baseConfig);

            expect(() => cal.updateEvent({ summary: 'X', startDate: '2025-06-10' })).to.throw(
                'Method not implemented.',
            );

            const okDel = await cal.deleteEvent('ev-1');
            expect(okDel).to.deep.equal({ ok: true, message: 'No Content' });

            calendarClient.events.delete.resolves({ status: 404, statusText: 'Not Found' });
            const badStatusDel = await cal.deleteEvent('ev-1');
            expect(badStatusDel).to.deep.equal({ ok: false, message: 'Not Found' });

            calendarClient.events.delete.rejects(new Error('auth failed'));
            const errDel = await cal.deleteEvent('ev-1');
            expect(errDel).to.deep.equal({ ok: false, message: 'auth failed' });
        });
    });
});
