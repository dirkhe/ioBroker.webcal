import { utils } from '@iobroker/testing';
import type { expect as ExpectType } from 'chai' with { 'resolution-mode': 'import' };
import proxyquire from 'proxyquire';
import sinon from 'sinon';
import { Event } from './lib/eventManager';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { expect } = require('chai') as { expect: typeof ExpectType };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { mockAdapterCore } = require('@iobroker/testing/build/tests/unit/mocks/mockAdapterCore');

describe('main (Webcal adapter)', () => {
    let database: ReturnType<typeof utils.unit.createMocks>['database'];
    let adapterInstance: any;
    let clock: sinon.SinonFakeTimers | undefined;

    let DavCalCalendarStub: sinon.SinonStub;
    let GoogleCalendarStub: sinon.SinonStub;
    let ICalReadOnlyClientStub: sinon.SinonStub;
    let fakeDavCal: any;
    let fakeGoogleCal: any;
    let fakeReadOnlyCal: any;

    function createWebcalInstance(config: Partial<ioBroker.AdapterConfig> = {}): any {
        const mocks = utils.unit.createMocks({ name: 'webcal' });
        database = mocks.database;

        const adapterCoreStub = mockAdapterCore(database, {
            onAdapterCreated: (ad: any) => {
                ad.setTimeout = sinon.stub().callsFake((fn: () => void, ms: number) => setTimeout(fn, ms));
                ad.clearTimeout = sinon.stub().callsFake((id: any) => clearTimeout(id));
                ad.setInterval = sinon.stub().callsFake((fn: () => void, ms: number) => setInterval(fn, ms));
                ad.clearInterval = sinon.stub().callsFake((id: any) => clearInterval(id));
                ad.delObjectAsync = sinon.stub().resolves();
                ad.getChannelsOf = sinon.stub().callsFake((_p: string, cb: any) => cb(null, []));
                ad.createChannel = sinon.stub().callsFake((_p: string, id: string, cb: any) => {
                    database.publishChannelObjects({ _id: `webcal.0.events.${id}`, common: { name: id }, native: {} });
                    cb(null, { id: `webcal.0.events.${id}` });
                });
                ad.config = {
                    events: [],
                    calendars: [],
                    daysEventFuture: 3,
                    daysEventPast: 0,
                    daysJSONFuture: 3,
                    daysJSONPast: 0,
                    intervall: 0,
                    ...config,
                };
            },
        });

        const createMain = proxyquire('./main', {
            '@iobroker/adapter-core': { ...adapterCoreStub, '@noCallThru': true },
            './lib/calDav': {
                DavCalCalendar: DavCalCalendarStub,
                initLib: sinon.stub(),
                '@noCallThru': true,
            },
            './lib/google': {
                GoogleCalendar: GoogleCalendarStub,
                initLib: sinon.stub(),
                '@noCallThru': true,
            },
            './lib/iCalReadOnly': {
                ICalReadOnlyClient: ICalReadOnlyClientStub,
                initLib: sinon.stub(),
                '@noCallThru': true,
            },
        });

        return createMain({ name: 'webcal' });
    }

    beforeEach(() => {
        Event.namespace = 'events.';

        fakeDavCal = {
            name: 'davCal',
            loadEvents: sinon.stub().resolves(null),
            addEvent: sinon.stub().resolves({ ok: true }),
            updateEvent: sinon.stub().resolves({ ok: true }),
            deleteEvent: sinon.stub().resolves({ ok: true }),
        };
        fakeGoogleCal = {
            name: 'googleCal',
            loadEvents: sinon.stub().resolves(null),
            addEvent: sinon.stub().resolves({ ok: true }),
            updateEvent: sinon.stub().resolves({ ok: true }),
            deleteEvent: sinon.stub().resolves({ ok: true }),
        };
        fakeReadOnlyCal = {
            name: 'roCal',
            loadEvents: sinon.stub().resolves(null),
            addEvent: sinon.stub().resolves({ ok: false, message: 'readonly' }),
            updateEvent: sinon.stub().resolves({ ok: false, message: 'readonly' }),
            deleteEvent: sinon.stub().resolves({ ok: false, message: 'readonly' }),
        };

        DavCalCalendarStub = sinon.stub().returns(fakeDavCal);
        GoogleCalendarStub = sinon.stub().returns(fakeGoogleCal);
        ICalReadOnlyClientStub = sinon.stub().returns(fakeReadOnlyCal);

        adapterInstance = createWebcalInstance();
    });

    afterEach(() => {
        if (adapterInstance?.unloadHandler) {
            adapterInstance.unloadHandler(() => {});
        }
        if (clock) {
            clock.restore();
            clock = undefined;
        }
    });

    describe('createCalendarFromConfig', () => {
        const baseCal: webcal.IConfigCalendar = {
            inactive: false,
            name: 'TestCal',
            serverUrl: 'https://example.com',
            username: 'u',
            authMethod: 'Basic',
            tokenUrl: '',
            refreshToken: '',
            clientId: '',
            password: 'pw',
            ignoreSSL: false,
        };

        it('returns null for inactive calendar or missing password (non-Download)', () => {
            expect(adapterInstance.createCalendarFromConfig({ ...baseCal, inactive: true })).to.equal(null);
            expect(adapterInstance.createCalendarFromConfig({ ...baseCal, password: '' })).to.equal(null);
            expect(adapterInstance.log.warn).to.have.been.calledWith('calendar TestCal has no password set');
        });

        it('creates Download, Google, or DAV calendar based on authMethod', () => {
            const dl = adapterInstance.createCalendarFromConfig({
                ...baseCal,
                authMethod: 'Download',
                password: '',
            });
            expect(dl).to.equal(fakeReadOnlyCal);

            const gg = adapterInstance.createCalendarFromConfig({ ...baseCal, authMethod: 'google' });
            expect(gg).to.equal(fakeGoogleCal);
            expect(adapterInstance.log.warn).to.have.been.calledWith(
                sinon.match(/TestCal.*Google Calendar API support is deprecated/),
            );

            const dav = adapterInstance.createCalendarFromConfig({ ...baseCal, authMethod: 'Basic' });
            expect(dav).to.equal(fakeDavCal);
            adapterInstance.createCalendarFromConfig({ ...baseCal, authMethod: 'google', inactive: true });
            expect(adapterInstance.log.warn).to.have.been.calledOnce;
        });
    });

    describe('onReady & initLocales', () => {
        it('loads locales, initializes calendars/events, enforces min interval 10m, and subscribes states', async () => {
            clock = sinon.useFakeTimers({
                now: new Date(2025, 5, 10, 12, 0, 0).getTime(),
                toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
            });

            adapterInstance = createWebcalInstance({
                intervall: 5,
                events: [{ name: 'Trash' }],
                calendars: [
                    {
                        inactive: false,
                        name: 'roCal',
                        serverUrl: 'https://example.com/cal.ics',
                        username: '',
                        authMethod: 'Download',
                        tokenUrl: '',
                        refreshToken: '',
                        clientId: '',
                        password: '',
                        ignoreSSL: false,
                    },
                ],
            });

            database.publishObject({
                _id: 'system.config',
                type: 'config',
                common: { language: 'de' },
                native: {},
            } as any);

            await adapterInstance.readyHandler();

            expect(adapterInstance.config.intervall).to.equal(10);
            expect(adapterInstance.setInterval).to.have.been.calledOnce;
            expect(adapterInstance.setInterval.firstCall.args[1]).to.equal(10 * 60000);
            expect(adapterInstance.subscribeStates).to.have.been.calledWith('fetchCal');
            expect(adapterInstance.subscribeStates).to.have.been.calledWith('events.*.addEvent');
            expect(fakeReadOnlyCal.loadEvents).to.have.been.calledOnce;
        });
    });

    describe('addEvent', () => {
        beforeEach(() => {
            adapterInstance.calendarManager.addCalendar(fakeDavCal, 'davCal');
        });

        const startDay = { year: 2025, month: 6, day: 15, hour: 0, minute: 0, second: 0, isDate: true };
        const endDay = { ...startDay, day: 16 };
        const startTime = { ...startDay, hour: 23, minute: 45, isDate: false };
        const endTime = { ...endDay, hour: 0, minute: 15, isDate: false };

        for (const [format, start, end, timeSeparator] of [
            ['German', '15.06.2025', '16.06.2025', ' '],
            ['short German', '15.6.25', '16.6.25', ' '],
            ['US', '06/15/2025', '06/16/2025', ' '],
            ['day first', '15/06/2025', '16/06/2025', ' '],
            ['ISO', '2025-06-15', '2025-06-16', 'T'],
            ['ISO with space', '2025-06-15', '2025-06-16', ' '],
            ['mixed', '15.06.2025', '2025-06-16', ' '],
            ['reverse mixed', '2025-06-15', '16.06.2025', ' '],
        ]) {
            it(`parses ${format} dates and times with and without a range or calendar`, async () => {
                adapterInstance.calendarManager.addCalendar(fakeGoogleCal, 'work-calendar');
                for (const withCalendar of [false, true]) {
                    const target = withCalendar ? fakeGoogleCal : fakeDavCal;
                    const other = withCalendar ? fakeDavCal : fakeGoogleCal;
                    const suffix = withCalendar ? '@work-calendar' : '';
                    for (const timedStart of [false, true]) {
                        const from = timedStart ? `${start}${timeSeparator}23:45` : start;
                        const startDate = timedStart ? startTime : startDay;
                        const check = async (input: string, endDate?: webcal.IEventDateTime): Promise<void> => {
                            const expression = input + suffix;
                            const result = await adapterInstance.addEvent(expression, 'Meeting');
                            expect(result.errNo, expression).to.equal(0);
                            expect(target.addEvent.callCount, expression).to.equal(1);
                            expect(other.addEvent.callCount, expression).to.equal(0);
                            expect(target.addEvent.firstCall.args[0], expression).to.deep.equal({
                                summary: 'Meeting',
                                startDate,
                                ...(endDate ? { endDate } : {}),
                            });
                            target.addEvent.resetHistory();
                        };
                        await check(from);
                        for (const separator of ['-', ' - ', '- ', ' -', '  -   ', '\t-\t']) {
                            await check(from + separator + end, endDay);
                            await check(`${from}${separator}${end}${timeSeparator}00:15`, endTime);
                        }
                    }
                }
            });
        }

        it('distinguishes midnight from an all-day date and preserves identical times', async () => {
            const midnight = { ...startDay, isDate: false };
            await adapterInstance.addEvent('15.06.2025 00:00-15.06.2025 00:00', 'Reminder');
            expect(fakeDavCal.addEvent.firstCall.args[0]).to.deep.equal({
                summary: 'Reminder',
                startDate: midnight,
                endDate: midnight,
            });
        });

        it('uses the event default calendar unless an explicit calendar overrides it', async () => {
            adapterInstance.calendarManager.addCalendar(fakeGoogleCal, 'work');
            adapterInstance.eventManager.events.Meeting = { defaultCalendar: 'work' };
            const input = '15.6.25 1:15 pm-15.6.25 2:30 pm';
            await adapterInstance.addEvent(input, 'Meeting');
            await adapterInstance.addEvent(`${input}@davCal`, 'Meeting');
            for (const cal of [fakeGoogleCal, fakeDavCal]) {
                expect(cal.addEvent).to.have.been.calledOnce;
                expect(cal.addEvent.firstCall.args[0]).to.deep.equal({
                    summary: 'Meeting',
                    startDate: { ...startDay, hour: 13, minute: 15, isDate: false },
                    endDate: { ...startDay, hour: 14, minute: 30, isDate: false },
                });
            }
        });

        it('rejects malformed ranges and unknown calendars without writing events', async () => {
            for (const [input, code] of [
                ['invalid-15.06.2025', 2],
                ['-15.06.2025', 2],
                ['15.06.2025-invalid', 3],
                ['2025-06-15T10:00-bad@davCal', 3],
                ['15.06.2025-', 3],
                ['2025-06-15 - ', 3],
                ['15.06.2025-16.06.2025-17.06.2025', 3],
                ['15.06.2025-16.06.2025@unknown', 5],
            ] as const) {
                const result = await adapterInstance.addEvent(input, 'Meeting');
                expect(result.errNo, input).to.equal(code);
                expect(fakeDavCal.addEvent.callCount, input).to.equal(0);
            }
        });

        it('adds relative day event and date-range event', async () => {
            clock = sinon.useFakeTimers({
                now: new Date(2025, 5, 10, 12, 0, 0).getTime(),
                toFake: ['Date'],
            });

            const relRes = await adapterInstance.addEvent('2@davCal', 'Trash');
            expect(relRes.errNo).to.equal(0);
            expect(fakeDavCal.addEvent).to.have.been.calledWithMatch({
                summary: 'Trash',
                startDate: '2025-06-12',
            });

            const rangeRes = await adapterInstance.addEvent('15.06.2025 10:00 - 15.06.2025 12:00', 'Meeting');
            expect(rangeRes.errNo).to.equal(0);
            expect(fakeDavCal.addEvent.secondCall.args[0].startDate).to.include({
                year: 2025,
                month: 6,
                day: 15,
                hour: 10,
                minute: 0,
            });
            expect(fakeDavCal.addEvent.secondCall.args[0].endDate).to.include({
                year: 2025,
                month: 6,
                day: 15,
                hour: 12,
                minute: 0,
            });
        });

        it('returns specific error codes for invalid dates and backend failure', async () => {
            expect((await adapterInstance.addEvent('abc', 'Trash')).errNo).to.equal(4);
            expect((await adapterInstance.addEvent('invalid', 'Trash')).errNo).to.equal(2);
            expect((await adapterInstance.addEvent('15.06.2025 - bad', 'Trash')).errNo).to.equal(3);

            fakeDavCal.addEvent.resolves({ ok: false, message: 'server rejected' });
            const failRes = await adapterInstance.addEvent('1@davCal', 'Trash');
            expect(failRes.errNo).to.equal(5);
            expect(failRes.statusText).to.include('server rejected');
        });
    });

    describe('onStateChange', () => {
        it('ignores acked states, handles fetchCal, and handles addEvent with auto-clear timer', async () => {
            clock = sinon.useFakeTimers({
                now: new Date(2025, 5, 10, 12, 0, 0).getTime(),
                toFake: ['Date', 'setTimeout', 'clearTimeout'],
            });

            adapterInstance.calendarManager.addCalendar(fakeDavCal, 'davCal');
            database.publishChannelObjects({
                _id: 'webcal.0.events.Trash',
                common: { name: 'Trash' },
                native: {},
            });

            // Acked state should be ignored
            adapterInstance.stateChangeHandler('webcal.0.fetchCal', { val: true, ack: true });
            expect(fakeDavCal.loadEvents).to.not.have.been.called;

            // fetchCal = true triggers fetchCalendars and resets fetchCal
            adapterInstance.stateChangeHandler('webcal.0.fetchCal', { val: true, ack: false });
            await new Promise(resolve => setImmediate(resolve));
            expect(fakeDavCal.loadEvents).to.have.been.calledOnce;
            expect(adapterInstance.setState).to.have.been.calledWith('webcal.0.fetchCal', false, true);

            // addEvent writes status and clears after 60s
            adapterInstance.stateChangeHandler('webcal.0.events.Trash.addEvent', { val: '1', ack: false });
            await new Promise(resolve => setImmediate(resolve));
            expect(adapterInstance.setState).to.have.been.calledWith(
                'webcal.0.events.Trash.addEvent',
                'successfully added 1',
                true,
            );

            await clock.tickAsync(60000);
            expect(adapterInstance.setState).to.have.been.calledWith('webcal.0.events.Trash.addEvent', '', true);
        });
    });

    describe('onMessage', () => {
        beforeEach(() => {
            adapterInstance.config.calendars = [
                {
                    inactive: false,
                    name: 'davCal',
                    serverUrl: 'https://example.com',
                    username: 'u',
                    authMethod: 'Basic',
                    tokenUrl: '',
                    refreshToken: '',
                    clientId: '',
                    password: 'pw',
                    ignoreSSL: false,
                },
            ];
            adapterInstance.calendarManager.addCalendar(fakeDavCal, 'davCal');
        });

        it('handles getCalendars and testCalendar commands', async () => {
            await adapterInstance.messageHandler({
                from: 'admin.0',
                command: 'getCalendars',
                message: {},
                callback: 'cb1',
            });
            expect(adapterInstance.sendTo).to.have.been.calledWith(
                'admin.0',
                'getCalendars',
                [{ label: 'davCal', value: 'davCal' }],
                'cb1',
            );

            await adapterInstance.messageHandler({
                from: 'admin.0',
                command: 'testCalendar',
                message: { calData: adapterInstance.config.calendars[0] },
                callback: 'cb2',
            });
            expect(adapterInstance.sendTo).to.have.been.calledWith(
                'admin.0',
                'testCalendar',
                { result: 'success' },
                'cb2',
            );
        });

        it('handles addEvents, updateEvents, and deleteEvents commands', async () => {
            const addPayload = {
                calendar: 'davCal',
                events: [
                    { summary: 'Good', start: '10.06.2025 10:00' },
                    { summary: 'Bad', start: '9.8' },
                ],
            };
            await adapterInstance.messageHandler({
                from: 'javascript.0',
                command: 'addEvents',
                message: addPayload,
                callback: 'cb-add',
            });
            expect(addPayload.events[0]).to.include({ status: 'successfully added' });
            expect(addPayload.events[1]).to.include({ error: 'start: invalid date' });

            const updPayload = {
                events: [
                    { id: 'ev-1', summary: 'Updated', start: '11.06.2025' },
                    { id: '', summary: 'MissingId', start: '11.06.2025' },
                ],
            };
            await adapterInstance.messageHandler({
                from: 'javascript.0',
                command: 'updateEvents',
                message: updPayload,
                callback: 'cb-upd',
            });
            expect(updPayload.events[0]).to.include({ status: 'successfully updated' });
            expect(updPayload.events[1]).to.include({ error: 'id: invalid id' });

            const delPayload = {
                calendar: 'davCal',
                events: [{ id: 'ev-1' }, { id: '' }],
            };
            await adapterInstance.messageHandler({
                from: 'javascript.0',
                command: 'deleteEvents',
                message: delPayload,
                callback: 'cb-del',
            });
            expect(delPayload.events[0]).to.include({ status: 'successfully deleted' });
            expect(delPayload.events[1]).to.include({ error: 'invalid id' });

            // deleteEvents without calendar returns error
            await adapterInstance.messageHandler({
                from: 'javascript.0',
                command: 'deleteEvents',
                message: { events: [{ id: 'ev-1' }] },
                callback: 'cb-del-err',
            });
            expect(adapterInstance.sendTo.lastCall.args[2]).to.deep.equal({
                error: 'could not found calendar for name: undefined',
            });
        });
    });

    describe('onUnload', () => {
        it('clears intervals, timers, resets events, and invokes callback', () => {
            const cb = sinon.spy();
            const fakeTimer = setTimeout(() => {}, 10000);
            adapterInstance.addTimer(fakeTimer);
            adapterInstance.eventManager.iQontrolTimerID = setTimeout(() => {}, 10000);

            adapterInstance.unloadHandler(cb);

            expect(cb).to.have.been.calledOnce;
            expect(adapterInstance.clearTimeout).to.have.been.calledTwice;
        });
    });
});
