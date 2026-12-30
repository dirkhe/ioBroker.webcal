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
var eventManager_exports = {};
__export(eventManager_exports, {
  Event: () => Event,
  EventManager: () => EventManager
});
module.exports = __toCommonJS(eventManager_exports);
var import_dayjs = __toESM(require("dayjs"));
var import_regex_escape = __toESM(require("regex-escape"));
var import_reminder = require("./reminder");
let adapter;
let i18n = {};
function serializeEvent(event, dInt = (0, import_dayjs.default)(event.date).startOf("day").diff((0, import_dayjs.default)().startOf("day"), "day")) {
  var _a;
  const d = String(dInt);
  const dateText = dInt < -1 ? i18n.xDaysAgo.replace("%d", Math.abs(dInt).toString()) : dInt == -1 ? (_a = i18n.Yesterday) != null ? _a : i18n.yesterday : dInt == 0 ? i18n.today : dInt == 1 ? i18n.Tomorrow : dInt > 1 ? i18n.inXDays.replace("%d", d) : "";
  return {
    ...event,
    timeText: event.toString(),
    dateText,
    startLocale: event.getStartLocale(i18n._locale),
    endLocale: event.getEndLocale(i18n._locale)
  };
}
class Event {
  static namespace = "events.";
  static daysFuture = 3;
  static daysPast = 0;
  id;
  name;
  regEx;
  calendars;
  defaultCalendar;
  useIQontrol;
  reminders;
  stateValues = {};
  nowFlag = null;
  constructor(config) {
    var _a, _b;
    this.name = config.name;
    this.id = this.name.replace(/[^a-z0-9_-]/gi, "");
    if ((_a = config.reminders) == null ? void 0 : _a.trim()) {
      this.reminders = new import_reminder.ReminderSchedule(
        adapter,
        `${Event.namespace}${this.id}.reminder`,
        config.reminders,
        serializeEvent
      );
    }
    this.regEx = new RegExp(config.regEx || (0, import_regex_escape.default)(config.name), "i");
    if (config.calendars) {
      this.calendars = [];
      for (const calObj of config.calendars) {
        if (calObj) {
          this.calendars.push(calObj);
        }
      }
      if (!((_b = this.calendars) == null ? void 0 : _b.length)) {
        this.calendars = void 0;
      }
    }
    this.defaultCalendar = config.defaultCalendar;
    this.useIQontrol = !!config.useIQontrol;
  }
  checkCalendarContent(content, calendarName) {
    if (calendarName && this.calendars && this.calendars.indexOf(calendarName) == -1) {
      return false;
    }
    return this.regEx.test(content) || content.indexOf(this.name) >= 0;
  }
  addCalendarEvent(days) {
    let values;
    for (const d in days) {
      const day = d;
      values = this.stateValues[day];
      if (!values) {
        values = this.stateValues[day] = [];
      }
      values.push(days[day]);
    }
    adapter.log.silly(`days for event '${this.name}': ${JSON.stringify(this.stateValues)}`);
    const today = days[0];
    if (today) {
      const startTime = today.startTime || "00:00";
      const endTime = today.endTime || "23:59";
      if (this.nowFlag) {
        if (!this.nowFlag.allDay) {
          let curTime = null;
          for (let i = 0; curTime == null && i < this.nowFlag.times.length; i++) {
            curTime = this.nowFlag.times[i];
            if (startTime < curTime.start) {
              if (curTime.start > endTime) {
                this.nowFlag.times.splice(i, 0, {
                  start: startTime,
                  end: endTime
                });
              } else {
                curTime.start = startTime;
                if (endTime > curTime.end) {
                  curTime.end = endTime;
                }
              }
            } else if (startTime == curTime.start || startTime < curTime.end) {
              if (endTime > curTime.end) {
                curTime.end = endTime;
              }
            } else {
              curTime = null;
            }
          }
          if (curTime == null) {
            this.nowFlag.times.push({
              start: startTime,
              end: endTime
            });
          } else if (curTime.start == "00:00" && curTime.end == "23:59") {
            this.nowFlag.allDay = true;
          }
        }
      } else {
        this.nowFlag = {
          times: [],
          timerID: void 0,
          allDay: today.isAllday()
        };
        if (!this.nowFlag.allDay) {
          this.nowFlag.times.push({ start: startTime, end: endTime });
        }
      }
    }
  }
  reset(refresh = false) {
    var _a;
    (_a = this.reminders) == null ? void 0 : _a.reset(refresh);
    this.stateValues = {};
    if (this.nowFlag && this.nowFlag.timerID) {
      adapter.clearTimeout(this.nowFlag.timerID);
    }
    this.nowFlag = null;
  }
  syncFlags() {
    var _a;
    void adapter.getStatesAsync(`${Event.namespace + this.id}.*`).then((states) => {
      if (states) {
        for (const stateId in states) {
          const evID = parseInt(stateId.split(".").pop() || "0", 10);
          if (!isNaN(evID)) {
            void adapter.setStateChangedAsync(stateId, (this.stateValues[evID] || []).join(", "), true);
          }
        }
      }
    });
    const jsonData = [];
    let next = /* @__PURE__ */ new Date("9999-12-31");
    const now = /* @__PURE__ */ new Date();
    for (const d in this.stateValues) {
      const dInt = parseInt(d, 10);
      const times = this.stateValues[d];
      for (const time of times) {
        jsonData.push(serializeEvent(time, dInt));
        if (time.date > now && time.date < next) {
          next = time.date;
        }
      }
    }
    void adapter.setStateChangedAsync(`${Event.namespace + this.id}.data`, JSON.stringify(jsonData), true);
    void adapter.setStateChangedAsync(
      `${Event.namespace + this.id}.next`,
      next.getFullYear() < 9999 ? next.toISOString() : "",
      true
    );
    (_a = this.reminders) == null ? void 0 : _a.sync();
    this.updateNowFlag();
  }
  updateNowFlag() {
    let stateText = "";
    if (this.nowFlag) {
      if (this.nowFlag.timerID != void 0) {
        adapter.clearTimeout(this.nowFlag.timerID);
        this.nowFlag.timerID = void 0;
      }
      if (this.nowFlag.allDay) {
        stateText = i18n.allDay;
      } else {
        for (let i = 0; i < this.nowFlag.times.length; i++) {
          const todayStr = (0, import_dayjs.default)().format("YYYY-MM-DDT");
          const timeUntilStart = (0, import_dayjs.default)(todayStr + this.nowFlag.times[i].start).diff();
          const timerUntilStop = (0, import_dayjs.default)(todayStr + this.nowFlag.times[i].end).diff();
          if (timeUntilStart <= 0 && timerUntilStop > 0) {
            stateText = this.nowFlag.times[i].start != "00:00" ? `${i18n.from} ${this.nowFlag.times[i].start}` : "";
            stateText += this.nowFlag.times[i].end != "23:59" ? `${(stateText ? " " : "") + i18n.until} ${this.nowFlag.times[i].end}` : "";
            this.nowFlag.timerID = adapter.setTimeout(
              function(event) {
                event.updateNowFlag();
              },
              timerUntilStop,
              this
            );
            break;
          } else {
            if (timeUntilStart > 0) {
              this.nowFlag.timerID = adapter.setTimeout(
                function(event) {
                  event.updateNowFlag();
                },
                timeUntilStart,
                this
              );
              break;
            }
          }
        }
      }
    }
    void adapter.setStateChangedAsync(`${Event.namespace + this.id}.now`, stateText, true);
  }
}
class EventManager {
  events;
  iQontrolTimerID;
  constructor(adapterInstance, i18nInstance) {
    adapter = adapterInstance;
    i18n = i18nInstance;
    this.events = {};
    Event.namespace = `${adapter.namespace}.events.`;
  }
  init(config) {
    adapter.log.info("init events");
    Event.daysFuture = config.daysEventFuture;
    Event.daysPast = config.daysEventPast;
    for (let i = 0; i < config.events.length; i++) {
      const event = new Event(config.events[i]);
      this.events[event.id] = event;
    }
    this.syncEventStateObjects();
  }
  /**
   * create/update/delete all Event State objects based on config
   */
  syncEventStateObjects() {
    const allEventIDs = {};
    for (const evID in this.events) {
      allEventIDs[evID] = true;
    }
    const eventFlags = {
      now: i18n.now,
      addEvent: i18n.addEvent,
      next: i18n.nextEvent,
      data: "data",
      0: i18n.today
    };
    for (let d = 1; d <= Event.daysPast; d++) {
      eventFlags[-d] = `${i18n.today} - ${d} ${d == 1 ? i18n.day : i18n.days}`;
    }
    for (let d = 1; d <= Event.daysFuture; d++) {
      eventFlags[d] = `${i18n.today} + ${d} ${d == 1 ? i18n.day : i18n.days}`;
    }
    const flagsFor = (id) => this.events[id].reminders ? { ...eventFlags, reminder: "Reminders" } : eventFlags;
    adapter.getChannelsOf("events", async (_err, eventObjs) => {
      if (eventObjs) {
        for (let e = 0; e < (eventObjs == null ? void 0 : eventObjs.length); e++) {
          const eventObj = eventObjs[e];
          const evID = eventObj._id.split(".").pop() || "";
          if (this.events[evID]) {
            const flags = flagsFor(evID);
            delete allEventIDs[evID];
            void adapter.getStatesAsync(`${eventObj._id}.*`).then((states) => {
              if (states) {
                for (const stateId in states) {
                  if (!flags[stateId.split(".").pop() || ""]) {
                    adapter.log.info(`delete flag ${stateId}`);
                    void adapter.delObjectAsync(stateId);
                  }
                }
              }
            });
            for (const id in flags) {
              this.addEventFlagObject(`${eventObj._id}.${id}`, flags[id]);
            }
          } else {
            adapter.log.info(`delete event state ${eventObj._id}`);
            void adapter.delObjectAsync(eventObj._id, { recursive: true });
          }
        }
      }
      for (const evID in allEventIDs) {
        adapter.log.info(`create event ${this.events[evID].name}`);
        await adapter.extendObject(`events.${evID}`, {
          type: "channel",
          common: {
            name: this.events[evID].name
          }
        });
        const flags = flagsFor(evID);
        for (const id in flags) {
          this.addEventFlagObject(`events.${evID}.${id}`, flags[id]);
        }
      }
    });
    this.iQontrolTimerID = adapter.setTimeout(this.syncIQontrolStates.bind(this), 2e3);
  }
  addEventFlagObject(id, name) {
    const obj = {
      type: "state",
      common: {
        name,
        type: "string",
        role: "text",
        read: true,
        write: false,
        def: "",
        desc: i18n.starttime
      },
      native: {},
      _id: id
    };
    if (id.endsWith("addEvent")) {
      obj.common.write = true;
      obj.common.desc = i18n.createNewEvent;
      const idTerms = id.split(".");
      if (this.events[idTerms[idTerms.length - 2]].useIQontrol) {
        obj.common.custom = {
          "iqontrol.0": {
            enabled: true,
            statesAddInput: true,
            statesAddInputCaption: i18n.dateOrPeriod,
            showOnlyTargetValues: false,
            type: "string",
            role: "text"
          }
        };
      }
    } else if (id.endsWith(".reminder")) {
      obj.common.role = "json";
      obj.common.desc = "Active and upcoming reminders";
      obj.common.def = "{}";
    } else if (id.endsWith("data")) {
      obj.common.desc = "data as JSON";
      obj.common.role = "json";
    }
    void adapter.extendObject(id, obj);
  }
  syncIQontrolStates() {
    if (this.iQontrolTimerID) {
      adapter.clearTimeout(this.iQontrolTimerID);
    }
    adapter.log.info("update addEvent-states");
    const iqontrolStates = {
      0: i18n.today,
      1: i18n.Tomorrow
    };
    const d = (/* @__PURE__ */ new Date()).getDay();
    for (let i = 2; i < 7; i++) {
      iqontrolStates[i.toString()] = `${i18n[`weekDaysFull${(d + i) % 7}`]} ${i18n.inXDays.replace("%d", i.toString())}`;
    }
    for (const id in this.events) {
      if (this.events[id].useIQontrol) {
        void adapter.getObjectAsync(`${Event.namespace + id}.addEvent`).then((eventObj) => {
          if (eventObj && eventObj.common.custom && eventObj.common.custom["iqontrol.0"]) {
            eventObj.common.custom["iqontrol.0"].states = iqontrolStates;
            void adapter.extendObject(eventObj._id, eventObj);
          }
        });
      }
    }
    const midNight = /* @__PURE__ */ new Date();
    midNight.setDate(midNight.getDate() + 1);
    midNight.setHours(0, 10, 0);
    this.iQontrolTimerID = adapter.setTimeout(
      this.syncIQontrolStates.bind(this),
      midNight.getTime() - (/* @__PURE__ */ new Date()).getTime()
    );
  }
  syncFlags() {
    for (const evID in this.events) {
      this.events[evID].syncFlags();
    }
  }
  resetAll(refresh = false) {
    for (const evID in this.events) {
      this.events[evID].reset(refresh);
    }
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  Event,
  EventManager
});
//# sourceMappingURL=eventManager.js.map
