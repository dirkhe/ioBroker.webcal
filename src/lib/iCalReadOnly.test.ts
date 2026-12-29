import type { AdapterInstance } from '@iobroker/adapter-core';
import { utils } from '@iobroker/testing';
import type { expect as ExpectType } from 'chai' with { 'resolution-mode': 'import' };
import proxyquire from 'proxyquire';
import sinon from 'sinon';
import type { ICalReadOnlyClient as ICalReadOnlyClientType, initLib as iCalROInitLibType } from './iCalReadOnly';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expect } = require('chai') as { expect: typeof ExpectType };

const sampleIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//Test//EN',
    'BEGIN:VEVENT',
    'UID:ro-1',
    'SUMMARY:Müllabfuhr',
    'DTSTART:20250610T080000Z',
    'DTEND:20250610T090000Z',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n');

describe('iCalReadOnly', () => {
    let axiosStub: sinon.SinonStub;
    let ICalReadOnlyClient: typeof ICalReadOnlyClientType;
    let initLib: typeof iCalROInitLibType;
    let origRejectUnauthorized: string | undefined;

    const baseConfig: webcal.IConfigCalendar = {
        inactive: false,
        name: 'Abfall',
        serverUrl: 'https://example.com/cal.ics',
        username: '',
        authMethod: 'Download',
        tokenUrl: '',
        refreshToken: '',
        clientId: '',
        password: '',
        ignoreSSL: false,
    };

    beforeEach(() => {
        origRejectUnauthorized = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
        axiosStub = sinon.stub();
        const mod = proxyquire('./iCalReadOnly', {
            axios: axiosStub,
        });
        ICalReadOnlyClient = mod.ICalReadOnlyClient;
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

    it('loads and parses events via axios and returns null on success', async () => {
        axiosStub.resolves({ data: sampleIcs });

        const client = new ICalReadOnlyClient({
            ...baseConfig,
            username: 'user1',
            password: 'secret',
        });
        const events: webcal.ICalendarEventBase[] = [];

        const err = await client.loadEvents(events, new Date('2025-06-09T00:00:00Z'), new Date('2025-06-12T00:00:00Z'));

        expect(err).to.equal(null);
        expect(events).to.have.lengthOf(1);
        expect(events[0].summary).to.equal('Müllabfuhr');
        expect(axiosStub.firstCall.args[0]).not.to.have.property('httpsAgent');
        expect(axiosStub.firstCall.args[0]).to.deep.include({
            method: 'get',
            responseType: 'text',
            url: 'https://example.com/cal.ics',
            auth: { username: 'user1', password: 'secret' },
        });
    });

    it('returns an error message when response data is empty', async () => {
        axiosStub.resolves({ data: '' });

        const client = new ICalReadOnlyClient(baseConfig);
        const err = await client.loadEvents([], new Date(), new Date());

        expect(err).to.equal('Error reading from URL "https://example.com/cal.ics": Received no data');
    });

    it('formats HTTP status, network, and generic errors', async () => {
        const client = new ICalReadOnlyClient(baseConfig);

        axiosStub.rejects({ response: { status: 404 } });
        expect(await client.loadEvents([], new Date(), new Date())).to.equal(
            'Error reading from URL "https://example.com/cal.ics": 404',
        );

        axiosStub.rejects({ request: {} });
        expect(await client.loadEvents([], new Date(), new Date())).to.equal(
            'Error reading from URL "https://example.com/cal.ics"',
        );

        axiosStub.rejects(new Error('bad url'));
        expect(await client.loadEvents([], new Date(), new Date())).to.equal(
            'Error reading from URL "https://example.com/cal.ics": bad url',
        );
    });

    it('scopes ignoreSSL to this calendar without changing global TLS settings', async () => {
        process.env.NODE_TLS_REJECT_UNAUTHORIZED = '1';
        let envInsideCall: string | undefined;
        axiosStub.callsFake(() => {
            envInsideCall = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
            return Promise.resolve({ data: sampleIcs });
        });

        const client = new ICalReadOnlyClient({ ...baseConfig, ignoreSSL: true });
        await client.loadEvents([], new Date('2025-06-09T00:00:00Z'), new Date('2025-06-12T00:00:00Z'));

        expect(axiosStub.firstCall.args[0].httpsAgent.options.rejectUnauthorized).to.equal(false);
        expect(envInsideCall).to.equal('1');
        expect(process.env.NODE_TLS_REJECT_UNAUTHORIZED).to.equal('1');
    });

    it('rejects write operations because calendar is readonly', async () => {
        const client = new ICalReadOnlyClient(baseConfig);

        const addRes = await client.addEvent({ summary: 'Test', startDate: '2025-06-10' });
        const updRes = await client.updateEvent({ summary: 'Test', startDate: '2025-06-10' });
        const delRes = await client.deleteEvent('id-1');

        expect(addRes).to.deep.equal({ ok: false, message: 'calender is readonly (Abfall)' });
        expect(updRes).to.deep.equal({ ok: false, message: 'calender is readonly (Abfall)' });
        expect(delRes).to.deep.equal({ ok: false, message: 'calender is readonly (Abfall)' });
    });
});
