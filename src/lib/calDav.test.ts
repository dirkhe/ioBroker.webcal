import dayjs from 'dayjs';
import { CalendarEvent, CalendarManager } from './calendarManager';
import { Agent, fetch } from 'undici';
import type { AdapterInstance } from '@iobroker/adapter-core';
import { utils } from '@iobroker/testing';
import type { expect as ExpectType } from 'chai' with { 'resolution-mode': 'import' };
import proxyquire from 'proxyquire';
import sinon from 'sinon';
import type { DavCalCalendar as DavCalCalendarType, initLib as calDavInitLibType } from './calDav';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expect } = require('chai') as { expect: typeof ExpectType };

const sampleIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//Test//EN',
    'BEGIN:VEVENT',
    'UID:dav-1',
    'SUMMARY:Nextcloud Termin',
    'DTSTART:20250610T120000Z',
    'DTEND:20250610T130000Z',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n');

describe('calDav', () => {
    let davClientStub: sinon.SinonStub;
    let mockDavInstance: {
        serverUrl: string;
        account: unknown;
        login: sinon.SinonStub;
        fetchCalendars: sinon.SinonStub;
        fetchCalendarObjects: sinon.SinonStub;
        createCalendarObject: sinon.SinonStub;
        updateCalendarObject: sinon.SinonStub;
        deleteCalendarObject: sinon.SinonStub;
    };
    let DavCalCalendar: typeof DavCalCalendarType;
    let adapter: AdapterInstance;
    let initLib: typeof calDavInitLibType;

    const baseConfig: webcal.IConfigCalendar = {
        inactive: false,
        name: 'Nextcloud',
        serverUrl: 'https://cloud.example.com/remote.php/dav/calendars/user/personal',
        username: 'user',
        authMethod: 'Basic',
        tokenUrl: '',
        refreshToken: '',
        clientId: '',
        password: 'secret',
        ignoreSSL: false,
    };

    beforeEach(() => {
        mockDavInstance = {
            serverUrl: 'https://cloud.example.com/remote.php/dav/calendars/user/personal/',
            account: undefined,
            login: sinon.stub().resolves(),
            fetchCalendars: sinon.stub().resolves([
                { url: 'https://cloud.example.com/other/', displayName: 'Other' },
                {
                    url: 'https://cloud.example.com/remote.php/dav/calendars/user/personal/',
                    displayName: 'Personal',
                },
            ]),
            fetchCalendarObjects: sinon.stub().resolves([{ data: sampleIcs }]),
            createCalendarObject: sinon.stub().resolves({ ok: true }),
            updateCalendarObject: sinon.stub().resolves({ ok: true }),
            deleteCalendarObject: sinon.stub().resolves({ ok: true }),
        };
        davClientStub = sinon.stub().callsFake((params: any) => {
            mockDavInstance.serverUrl = params.serverUrl;
            return mockDavInstance;
        });

        const mod = proxyquire('./calDav', {
            tsdav: { DAVClient: davClientStub },
        });
        DavCalCalendar = mod.DavCalCalendar;
        initLib = mod.initLib;

        const mocks = utils.unit.createMocks({ name: 'webcal' });
        adapter = mocks.adapter as unknown as AdapterInstance;
        initLib(adapter);
    });

    it('configures Basic and Oauth DAVClient and appends trailing slash to serverUrl', () => {
        new DavCalCalendar(baseConfig);
        expect(davClientStub.firstCall.args[0]).to.deep.equal({
            serverUrl: 'https://cloud.example.com/remote.php/dav/calendars/user/personal/',
            credentials: { username: 'user', password: 'secret' },
            authMethod: 'Basic',
            defaultAccountType: 'caldav',
        });

        new DavCalCalendar({
            ...baseConfig,
            serverUrl: 'https://cloud.example.com/dav/',
            authMethod: 'Oauth',
            tokenUrl: 'https://cloud.example.com/token',
            refreshToken: 'ref-1',
            clientId: 'cid-1',
        });
        expect(davClientStub.secondCall.args[0]).to.deep.equal({
            serverUrl: 'https://cloud.example.com/dav/',
            credentials: {
                tokenUrl: 'https://cloud.example.com/token',
                username: 'user',
                refreshToken: 'ref-1',
                clientId: 'cid-1',
                clientSecret: 'secret',
            },
            authMethod: 'Oauth',
            defaultAccountType: 'caldav',
        });
    });

    it('loadEvents logs in, selects matching calendar, parses ICS events, and handles errors', async () => {
        const cal = new DavCalCalendar(baseConfig);
        const events: webcal.ICalendarEventBase[] = [];
        const start = new Date('2025-06-09T00:00:00Z');
        const end = new Date('2025-06-12T00:00:00Z');

        const err = await cal.loadEvents(events, start, end);
        expect(err).to.equal(null);
        expect(mockDavInstance.login).to.have.been.calledOnce;
        expect(mockDavInstance.fetchCalendars).to.have.been.calledOnce;
        const query = mockDavInstance.fetchCalendarObjects.firstCall.args[0];
        expect(query.calendar.displayName).to.equal('Personal');
        expect(query.urlFilter('https://cloud.example.com/personal/123')).to.equal(true);
        expect(query.timeRange).to.deep.equal({
            start: '2025-06-08T23:59:59.000Z',
            end: '2025-06-12T00:00:01.000Z',
        });
        expect(events).to.have.lengthOf(1);
        expect(events[0].summary).to.equal('Nextcloud Termin');

        mockDavInstance.fetchCalendarObjects.rejects(new Error('dav error'));
        const err2 = await cal.loadEvents(events, start, end);
        expect(err2).to.equal('dav error');
    });

    it('imports multiple zero-duration events from one CalDAV resource', async () => {
        const data = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'BEGIN:VEVENT',
            'UID:first',
            'DTSTART:20270102T050000Z',
            'DTEND:20270102T050000Z',
            'DESCRIPTION:Restabfall',
            'LOCATION:Feldstraße\\, Rietberg',
            'END:VEVENT',
            'BEGIN:VEVENT',
            'UID:d7bca753-7dcb-4b44-9ce6-e0a4b3089571',
            'DTSTAMP:20261225T123702Z',
            'SUMMARY;LANGUAGE=de:Restabfall',
            'DTSTART:20270116T050000Z',
            'DTEND:20270116T050000Z',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n');
        mockDavInstance.fetchCalendarObjects.resolves([{ data }]);
        const events: CalendarEvent[] = [];
        const cal = new DavCalCalendar({ ...baseConfig, name: 'smarthome' });
        const start = new Date('2026-12-28T23:00:00.000Z');
        const end = new Date('2027-01-28T22:59:59.999Z');
        expect(await cal.loadEvents(events, start, end)).to.equal(null);
        expect(events).to.have.lengthOf(2);
        expect(events[0].description).to.equal('Restabfall');
        expect(events[1].summary).to.equal('Restabfall');
        expect(events.map(event => event.getNextTimeObj(true)?.startDate.toISOString())).to.deep.equal([
            '2027-01-02T05:00:00.000Z',
            '2027-01-16T05:00:00.000Z',
        ]);
    });

    for (const time of ['00:00', '09:15', '23:59']) {
        it(`imports a CalDAV event with identical start and end at ${time}`, async () => {
            const manager = new CalendarManager(adapter, {});
            manager.addCalendar(new DavCalCalendar(baseConfig), baseConfig.name);
            const timestamp = `${dayjs().format('YYYYMMDD')}T${time.replace(':', '')}00`;
            const data = sampleIcs.replace(/20250610T\d{6}Z/g, timestamp);
            mockDavInstance.fetchCalendarObjects.resolves([{ data }]);

            const previousMidnight = CalendarEvent.todayMidnight;
            try {
                const [event] = await manager.fetchCalendars();
                const occurrence = event.getNextTimeObj(true)!;
                const days = event.calcDays({ start: dayjs(occurrence.startDate), end: dayjs(occurrence.endDate) });
                expect(days[0]).to.include({ startTime: time, endTime: time });
            } finally {
                CalendarEvent.todayMidnight = previousMidnight;
            }
        });
    }

    it('configures an Undici dispatcher when ignoreSSL is enabled', () => {
        new DavCalCalendar({ ...baseConfig, ignoreSSL: true });
        expect(davClientStub.firstCall.args[0].fetch).to.equal(fetch);
        expect(davClientStub.firstCall.args[0].fetchOptions.dispatcher).to.be.instanceOf(Agent);
    });

    it('addEvent, updateEvent, and deleteEvent call DAV methods and wrap errors', async () => {
        const cal = new DavCalCalendar(baseConfig);

        const addRes = await cal.addEvent({
            id: 'ev-1',
            summary: 'New Event',
            startDate: '2025-06-10',
        });
        expect(addRes).to.deep.equal({ ok: true });
        expect(mockDavInstance.createCalendarObject.firstCall.args[0].filename).to.equal('ev-1.ics');

        const updRes = await cal.updateEvent({
            id: 'ev-1',
            summary: 'Updated Event',
            startDate: '2025-06-11',
        });
        expect(updRes).to.deep.equal({ ok: true });
        expect(mockDavInstance.updateCalendarObject.firstCall.args[0].calendarObject.url).to.equal(
            'https://cloud.example.com/remote.php/dav/calendars/user/personal/ev-1.ics',
        );

        const delRes = await cal.deleteEvent('ev-1');
        expect(delRes).to.deep.equal({ ok: true });
        expect(mockDavInstance.deleteCalendarObject.firstCall.args[0].calendarObject.url).to.equal(
            'https://cloud.example.com/remote.php/dav/calendars/user/personal/ev-1.ics',
        );

        const boom = new Error('write failed');
        mockDavInstance.deleteCalendarObject.rejects(boom);
        const failRes = await cal.deleteEvent('ev-1');
        expect(failRes).to.deep.equal({ ok: false, message: boom });
    });
});
