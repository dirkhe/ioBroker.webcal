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
    let initLib: typeof calDavInitLibType;
    let origRejectUnauthorized: string | undefined;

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
        origRejectUnauthorized = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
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
        initLib(mocks.adapter as unknown as AdapterInstance);
    });

    afterEach(() => {
        if (origRejectUnauthorized === undefined) {
            delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
        } else {
            process.env.NODE_TLS_REJECT_UNAUTHORIZED = origRejectUnauthorized;
        }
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
        expect(mockDavInstance.fetchCalendarObjects.firstCall.args[0].calendar.displayName).to.equal('Personal');
        expect(events).to.have.lengthOf(1);
        expect(events[0].summary).to.equal('Nextcloud Termin');

        mockDavInstance.fetchCalendarObjects.rejects(new Error('dav error'));
        const err2 = await cal.loadEvents(events, start, end);
        expect(err2).to.equal('dav error');
    });

    it('scopes ignoreSSL to this calendar without changing global TLS settings', async () => {
        process.env.NODE_TLS_REJECT_UNAUTHORIZED = '1';
        let envInsideFetch: string | undefined;
        mockDavInstance.fetchCalendarObjects.callsFake(() => {
            envInsideFetch = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
            return Promise.resolve([]);
        });

        const cal = new DavCalCalendar({ ...baseConfig, ignoreSSL: true });
        await cal.loadEvents([], new Date('2025-06-09T00:00:00Z'), new Date('2025-06-12T00:00:00Z'));

        expect(davClientStub.firstCall.args[0].fetch).to.equal(fetch);
        expect(davClientStub.firstCall.args[0].fetchOptions.dispatcher).to.be.instanceOf(Agent);
        expect(envInsideFetch).to.equal('1');
        expect(process.env.NODE_TLS_REJECT_UNAUTHORIZED).to.equal('1');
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
