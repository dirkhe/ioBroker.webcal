"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var calDav_exports = {};
__export(calDav_exports, {
  DavCalCalendar: () => DavCalCalendar,
  initLib: () => initLib
});
module.exports = __toCommonJS(calDav_exports);
var import_undici = require("undici");
var import_tsdav = require("tsdav");
var import_IcalCalendarEvent = require("./IcalCalendarEvent");
let adapter;
function initLib(adapterInstance) {
  adapter = adapterInstance;
  (0, import_IcalCalendarEvent.initLib)(adapterInstance);
}
class DavCalCalendar {
  name;
  client;
  calendar;
  constructor(calConfig) {
    this.name = calConfig.name;
    const params = calConfig.authMethod == "Oauth" ? {
      serverUrl: calConfig.serverUrl,
      credentials: {
        tokenUrl: calConfig.tokenUrl,
        username: calConfig.username,
        refreshToken: calConfig.refreshToken,
        clientId: calConfig.clientId,
        clientSecret: calConfig.password
      },
      authMethod: calConfig.authMethod,
      defaultAccountType: "caldav"
    } : {
      serverUrl: calConfig.serverUrl,
      credentials: {
        username: calConfig.username,
        password: calConfig.password
      },
      authMethod: "Basic",
      defaultAccountType: "caldav"
    };
    if (!params.serverUrl.endsWith("/")) {
      params.serverUrl += "/";
    }
    if (calConfig.ignoreSSL) {
      params.fetch = import_undici.fetch;
      params.fetchOptions = { dispatcher: new import_undici.Agent({ connect: { rejectUnauthorized: false } }) };
    }
    this.client = new import_tsdav.DAVClient(params);
  }
  /**
   * load Calendars from Server
   *
   * @param displayName if set, try to return Calendar with this name
   * @returns Calender by displaName or last part of initial ServerUrl or first found Calendar
   */
  async getCalendar(displayName) {
    if (!this.calendar) {
      if (!this.client.account) {
        await this.client.login();
      }
      const calendars = await this.client.fetchCalendars();
      if (displayName) {
        const displayNameLowerCase = displayName.toLocaleLowerCase();
        for (let i = 0; i < calendars.length; i++) {
          if (calendars[i].displayName && typeof calendars[i].displayName === "string" && calendars[i].displayName.toLowerCase() == displayNameLowerCase) {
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
  async getCalendarObjects(start, end) {
    const timeRange = {
      start: new Date(start.getTime() - 1e3).toISOString(),
      end: new Date(end.getTime() + 1e3).toISOString()
    };
    adapter.log.debug(`CalDAV ${this.name} query from ${timeRange.start} to ${timeRange.end}`);
    return this.client.fetchCalendarObjects({
      calendar: await this.getCalendar(),
      timeRange,
      // The VEVENT query also matches resources with extensionless URLs.
      urlFilter: () => true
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
  loadEvents(calEvents, startDate, endDate) {
    return this.getCalendarObjects(startDate, endDate).then((calendarObjects) => {
      if (calendarObjects) {
        adapter.log.info(`found ${calendarObjects.length} calendar objects`);
        for (const calObj of calendarObjects) {
          adapter.log.debug(`parse calendar data:
${calObj.data}`);
          const events = (0, import_IcalCalendarEvent.getAllIcalCalendarEvents)(calObj.data, this.name, startDate, endDate);
          for (const event of events) {
            calEvents.push(event);
          }
        }
      }
      return null;
    }).catch((reason) => {
      return reason.message;
    });
  }
  /**
   * add Event to Calendar
   *
   * @param data event data
   * @returns Server response, like {ok:boolen}
   */
  async addEvent(data) {
    let result;
    try {
      const calendarEventData = import_IcalCalendarEvent.IcalCalendarEvent.createIcalEventString(data);
      result = await this.client.createCalendarObject({
        calendar: await this.getCalendar(),
        filename: `${data.id}.ics`,
        iCalString: calendarEventData
      });
    } catch (error) {
      result = {
        ok: false,
        message: error
      };
    }
    return result;
  }
  async updateEvent(data) {
    let result;
    try {
      const calendarEventData = import_IcalCalendarEvent.IcalCalendarEvent.createIcalEventString(data);
      result = await this.client.updateCalendarObject({
        calendarObject: {
          url: `${(await this.getCalendar()).url + data.id}.ics`,
          data: calendarEventData,
          etag: ""
        }
      });
    } catch (error) {
      result = {
        ok: false,
        message: error
      };
    }
    return result;
  }
  /**
   * delte Event from Calendar
   *
   * @param id event id
   * @returns Server response, like {ok:boolen}
   */
  async deleteEvent(id) {
    let result;
    try {
      result = await this.client.deleteCalendarObject({
        calendarObject: {
          url: `${(await this.getCalendar()).url + id}.ics`,
          etag: ""
        }
      });
    } catch (error) {
      result = {
        ok: false,
        message: error
      };
    }
    return result;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DavCalCalendar,
  initLib
});
//# sourceMappingURL=calDav.js.map
