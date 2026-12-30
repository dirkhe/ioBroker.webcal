"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var IcalCalendarEvent_exports = {};
__export(IcalCalendarEvent_exports, {
  IcalCalendarEvent: () => IcalCalendarEvent,
  getAllIcalCalendarEvents: () => getAllIcalCalendarEvents,
  initLib: () => initLib
});
module.exports = __toCommonJS(IcalCalendarEvent_exports);
var import_ical = __toESM(require("ical.js"));
var import_calendarManager = require("./calendarManager");
let adapter;
function initLib(adapterInstance) {
  adapter = adapterInstance;
}
function getAllIcalCalendarEvents(calendarEventData, calendarName, startDate, endDate, checkDateRange) {
  const result = [];
  try {
    adapter.log.silly(`parse calendar data:
${calendarEventData.replace(/\s*([:;=])\s*/gm, "$1")}`);
    const jcalData = import_ical.default.parse(calendarEventData);
    const comp = new import_ical.default.Component(jcalData);
    const calTimezoneComp = comp.getFirstSubcomponent("vtimezone");
    const calTimezone = calTimezoneComp ? new import_ical.default.Timezone(calTimezoneComp) : null;
    const allEvents = comp.getAllSubcomponents("vevent");
    const masterUids = /* @__PURE__ */ new Set();
    for (const event of allEvents) {
      if (!event.hasProperty("recurrence-id")) {
        const uid = event.getFirstPropertyValue("uid");
        if (typeof uid === "string") {
          masterUids.add(uid);
        }
      }
    }
    for (const event of allEvents) {
      if (event.hasProperty("recurrence-id")) {
        const uid = event.getFirstPropertyValue("uid");
        if (typeof uid === "string" && masterUids.has(uid)) {
          continue;
        }
      }
      const ev = new IcalCalendarEvent(event, calTimezone, calendarName, startDate, endDate, checkDateRange);
      if (!checkDateRange || ev.getNextTimeObj(true)) {
        result.push(ev);
      }
    }
  } catch (error) {
    adapter.log.error(`could not read calendar Event: ${error}`);
  }
  return result;
}
class IcalCalendarEvent extends import_calendarManager.CalendarEvent {
  icalEvent;
  timezone;
  recurIterator;
  range;
  static fromData(calendarEventData, calendarName, startDate, endDate) {
    try {
      adapter.log.debug(`parse calendar data:
${calendarEventData}`);
      const optimizedData = calendarEventData.replace(/X-[\s\S]*?(?=[A-Z-]+:)/gm, "");
      if (optimizedData.length != calendarEventData.length) {
        adapter.log.debug(`use corrected data :
${optimizedData}`);
      }
      const jcalData = import_ical.default.parse(optimizedData);
      const comp = new import_ical.default.Component(jcalData);
      const calTimezone = comp.getFirstSubcomponent("vtimezone");
      const vevents = comp.getAllSubcomponents("vevent");
      const masterEvent = vevents.find((vevent) => !vevent.hasProperty("recurrence-id")) || vevents[0];
      return new IcalCalendarEvent(
        masterEvent || void 0,
        calTimezone ? new import_ical.default.Timezone(calTimezone) : null,
        calendarName,
        startDate,
        endDate
      );
    } catch (error) {
      adapter.log.error(`could not read calendar Event: ${error}`);
      return null;
    }
  }
  constructor(eventComp, calTimezone, calendarName, startDate, endDate, checkDateRange = false) {
    super(endDate, calendarName, null);
    if (checkDateRange) {
      this.range = { start: startDate, end: endDate };
    }
    this.timezone = calTimezone;
    try {
      this.icalEvent = new import_ical.default.Event(eventComp);
      this.summary = this.icalEvent.summary || "";
      this.description = this.icalEvent.description || "";
      this.id = this.icalEvent.uid;
      if (this.icalEvent.isRecurring()) {
        this.recurIterator = this.icalEvent.iterator();
      }
    } catch (error) {
      adapter.log.error(`could not read calendar Event: ${error}`);
      this.icalEvent = void 0;
    }
  }
  hasOccurrenceOverrides() {
    return !!this.icalEvent && Object.keys(this.icalEvent.exceptions || {}).length > 0;
  }
  getRecurrenceStopUnixTime() {
    var _a;
    let stopUnixTime = this.maxUnixTime;
    if ((_a = this.icalEvent) == null ? void 0 : _a.exceptions) {
      for (const ex of Object.values(this.icalEvent.exceptions)) {
        if (ex.startDate && ex.recurrenceId) {
          const exStart = this.timezone && !ex.startDate.isDate ? ex.startDate.convertToZone(this.timezone) : ex.startDate;
          if (exStart.toUnixTime() <= this.maxUnixTime) {
            stopUnixTime = Math.max(stopUnixTime, ex.recurrenceId.toUnixTime());
          }
        }
      }
    }
    return stopUnixTime;
  }
  getNextTimeObj(isFirstCall) {
    let occurrence = this.nextOccurrence(isFirstCall);
    if (!this.range) {
      return occurrence;
    }
    const { start, end } = this.range;
    while (occurrence) {
      if (occurrence.startDate <= end && (occurrence.startDate >= start || occurrence.endDate > start)) {
        return occurrence;
      }
      occurrence = this.nextOccurrence(false);
    }
    return null;
  }
  nextOccurrence(isFirstCall) {
    var _a, _b;
    let start;
    let end;
    let itemSummary;
    let itemDescription;
    if (!this.icalEvent) {
      return null;
    }
    let item = this.icalEvent;
    if (this.recurIterator) {
      if (isFirstCall) {
        this.recurIterator = this.icalEvent.iterator();
      }
      const stopUnixTime = this.getRecurrenceStopUnixTime();
      while (true) {
        const occurrence = this.recurIterator.next();
        if (!occurrence || occurrence.toUnixTime() > stopUnixTime) {
          return null;
        }
        try {
          const details = this.icalEvent.getOccurrenceDetails(occurrence);
          start = details.startDate;
          end = details.endDate;
          if (details.item) {
            item = details.item;
            itemSummary = details.item.summary || "";
            itemDescription = details.item.description || "";
          } else {
            itemSummary = void 0;
            itemDescription = void 0;
          }
        } catch (error) {
          adapter.log.error(`could not get next Time Object: ${error}`);
          return null;
        }
        if (this.timezone && !start.isDate) {
          start = start.convertToZone(this.timezone);
        }
        if (start.toUnixTime() <= this.maxUnixTime) {
          break;
        }
      }
    } else if (isFirstCall) {
      start = this.icalEvent.startDate;
      if (this.timezone && !start.isDate) {
        start = start.convertToZone(this.timezone);
      }
      end = this.icalEvent.endDate;
    } else {
      return null;
    }
    if (this.timezone && !end.isDate) {
      end = end.convertToZone(this.timezone);
    }
    const timeObj = {
      startDate: start.toJSDate(),
      //.local();
      endDate: end.toJSDate()
      //.local();
    };
    for (const alarm of item.component.getAllSubcomponents("valarm")) {
      try {
        const trigger = alarm.getFirstProperty("trigger");
        const value = trigger == null ? void 0 : trigger.getFirstValue();
        if (value instanceof import_ical.default.Duration) {
          const base = (trigger == null ? void 0 : trigger.getParameter("related")) === "END" ? timeObj.endDate : timeObj.startDate;
          ((_a = timeObj.alarms) != null ? _a : timeObj.alarms = []).push(base.getTime() + value.toSeconds() * 1e3);
        } else if (value instanceof import_ical.default.Time) {
          ((_b = timeObj.alarms) != null ? _b : timeObj.alarms = []).push(value.toJSDate().getTime());
        }
      } catch (error) {
        adapter.log.warn(`Ignoring invalid calendar reminder: ${String(error)}`);
      }
    }
    if (itemSummary !== void 0) {
      timeObj.summary = itemSummary;
    }
    if (itemDescription !== void 0) {
      timeObj.description = itemDescription;
    }
    return timeObj;
  }
  static createIcalEventString(data) {
    const cal = new import_ical.default.Component(["vcalendar", [], []]);
    cal.updatePropertyWithValue("prodid", "-//ioBroker.webCal");
    const vevent = new import_ical.default.Component("vevent");
    const event = new import_ical.default.Event(vevent);
    if (!data.id) {
      data.id = `iob_${(/* @__PURE__ */ new Date()).getTime()}`;
    }
    event.summary = data.summary;
    event.description = data.description || "ioBroker webCal";
    event.uid = data.id;
    event.startDate = typeof data.startDate == "string" ? import_ical.default.Time.fromString(data.startDate, null) : import_ical.default.Time.fromData(data.startDate);
    if (data.endDate) {
      event.endDate = typeof data.endDate == "string" ? import_ical.default.Time.fromString(data.endDate, null) : import_ical.default.Time.fromData(data.endDate);
    }
    if (data.location) {
      event.location = data.location;
    }
    if (data.organizer) {
      event.organizer = data.organizer;
    }
    if (data.color) {
      event.color = data.color;
    }
    cal.addSubcomponent(vevent);
    return cal.toString();
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  IcalCalendarEvent,
  getAllIcalCalendarEvents,
  initLib
});
//# sourceMappingURL=IcalCalendarEvent.js.map
