import { Agent, fetch } from 'undici';
import type { AdapterInstance } from '@iobroker/adapter-core';
import { DAVClient, type DAVAccount, type DAVCalendar, type DAVCalendarObject, type DAVCredentials } from 'tsdav';
import { getAllIcalCalendarEvents, IcalCalendarEvent, initLib as IcalInit } from './IcalCalendarEvent';

let adapter: AdapterInstance;

export function initLib(adapterInstance: AdapterInstance): void {
    adapter = adapterInstance;
    IcalInit(adapterInstance);
}
export class DavCalCalendar implements webcal.ICalendarBase {
    name: string;
    client: DAVClient;
    calendar: DAVCalendar | undefined;

    constructor(calConfig: webcal.IConfigCalendar) {
        this.name = calConfig.name;
        const params: {
            serverUrl: string;
            credentials: DAVCredentials;
            fetch?: typeof globalThis.fetch;
            fetchOptions?: RequestInit & { dispatcher: Agent };
            authMethod?: 'Basic' | 'Oauth';
            defaultAccountType?: DAVAccount['accountType'] | undefined;
        } =
            calConfig.authMethod == 'Oauth'
                ? {
                      serverUrl: calConfig.serverUrl,
                      credentials: {
                          tokenUrl: calConfig.tokenUrl,
                          username: calConfig.username,
                          refreshToken: calConfig.refreshToken,
                          clientId: calConfig.clientId,
                          clientSecret: calConfig.password,
                      },
                      authMethod: calConfig.authMethod,
                      defaultAccountType: 'caldav',
                  }
                : {
                      serverUrl: calConfig.serverUrl,
                      credentials: {
                          username: calConfig.username,
                          password: calConfig.password,
                      },
                      authMethod: 'Basic',
                      defaultAccountType: 'caldav',
                  };
        if (!params.serverUrl.endsWith('/')) {
            params.serverUrl += '/';
        }
        if (calConfig.ignoreSSL) {
            // Keep fetch and its dispatcher on the same Undici version across Node releases.
            params.fetch = fetch;
            params.fetchOptions = { dispatcher: new Agent({ connect: { rejectUnauthorized: false } }) };
        }
        this.client = new DAVClient(params);
    }

    /**
     * load Calendars from Server
     *
     * @param displayName if set, try to return Calendar with this name
     * @returns Calender by displaName or last part of initial ServerUrl or first found Calendar
     */
    private async getCalendar(displayName?: string): Promise<DAVCalendar> {
        if (!this.calendar) {
            if (!this.client.account) {
                await this.client.login();
            }
            const calendars: Array<DAVCalendar> = await this.client.fetchCalendars();
            //console.log(calendars)
            if (displayName) {
                const displayNameLowerCase = displayName.toLocaleLowerCase();
                for (let i = 0; i < calendars.length; i++) {
                    if (
                        calendars[i].displayName &&
                        typeof calendars[i].displayName === 'string' &&
                        (calendars[i].displayName as string).toLowerCase() == displayNameLowerCase
                    ) {
                        this.calendar = calendars[i];
                        break;
                    }
                }
            } else {
                for (let i = 0; i < calendars.length; i++) {
                    if (calendars[i].url == this.client.serverUrl) {
                        this.calendar = calendars[i];
                        break;
                    }
                }
            }
            if (!this.calendar) {
                this.calendar = calendars[0];
            }
        }
        return this.calendar;
    }

    private async getCalendarObjects(start: Date, end: Date): Promise<DAVCalendarObject[]> {
        // CalDAV uses whole seconds. Include events ending exactly at the lower bound
        // and the final second of the requested day, even with strict server comparisons.
        const timeRange = {
            start: new Date(start.getTime() - 1000).toISOString(),
            end: new Date(end.getTime() + 1000).toISOString(),
        };
        adapter.log.debug(`CalDAV ${this.name} query from ${timeRange.start} to ${timeRange.end}`);
        return this.client.fetchCalendarObjects({
            calendar: await this.getCalendar(),
            timeRange,
            // The VEVENT query also matches resources with extensionless URLs.
            urlFilter: () => true,
        });
    }

    /**
     * fetch Events form Calendar and pushed them to calEvents Array
     *
     * @param calEvents target Array of ICalendarEventBase
     * @param startDate as date object
     * @param endDate as date object
     * @returns null or errorstring
     */
    loadEvents(calEvents: webcal.ICalendarEventBase[], startDate: Date, endDate: Date): Promise<null | string> {
        return this.getCalendarObjects(startDate, endDate)
            .then(calendarObjects => {
                if (calendarObjects) {
                    adapter.log.info(`found ${calendarObjects.length} calendar objects`);
                    for (const calObj of calendarObjects) {
                        adapter.log.debug(`parse calendar data:\n${calObj.data}`);
                        const events = getAllIcalCalendarEvents(calObj.data, this.name, startDate, endDate);
                        for (const event of events) {
                            calEvents.push(event);
                        }
                    }
                }
                return null;
            })
            .catch(reason => {
                return reason.message;
            });
    }

    /**
     * add Event to Calendar
     *
     * @param data event data
     * @returns Server response, like {ok:boolen}
     */
    async addEvent(data: webcal.ICalendarEventData): Promise<any> {
        let result;
        try {
            const calendarEventData = IcalCalendarEvent.createIcalEventString(data);
            result = await this.client.createCalendarObject({
                calendar: await this.getCalendar(),
                filename: `${data.id}.ics`,
                iCalString: calendarEventData,
            });
        } catch (error) {
            result = {
                ok: false,
                message: error,
            };
        }
        //console.log(result);
        //console.log(result.ok);
        return result;
    }
    async updateEvent(data: webcal.ICalendarEventData): Promise<any> {
        let result;
        try {
            const calendarEventData = IcalCalendarEvent.createIcalEventString(data);
            result = await this.client.updateCalendarObject({
                calendarObject: {
                    url: `${(await this.getCalendar()).url + data.id}.ics`,
                    data: calendarEventData,
                    etag: '',
                },
            });
        } catch (error) {
            result = {
                ok: false,
                message: error,
            };
        }
        //console.log(result);
        //console.log(result.ok);
        return result;
    }
    /**
     * delte Event from Calendar
     *
     * @param id event id
     * @returns Server response, like {ok:boolen}
     */
    async deleteEvent(id: string): Promise<any> {
        let result;
        try {
            result = await this.client.deleteCalendarObject({
                calendarObject: {
                    url: `${(await this.getCalendar()).url + id}.ics`,
                    etag: '',
                },
            });
        } catch (error) {
            result = {
                ok: false,
                message: error,
            };
        }
        //console.log(result);
        //console.log(result.ok);
        return result;
    }
}
