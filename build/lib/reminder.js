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
var reminder_exports = {};
__export(reminder_exports, {
  ReminderSchedule: () => ReminderSchedule
});
module.exports = __toCommonJS(reminder_exports);
var import_dayjs = __toESM(require("dayjs"));
const activeMs = 3e4;
const maxTimeout = 2147483647;
class ReminderSchedule {
  rules = [];
  adapter;
  id;
  serialize;
  timer;
  entries = /* @__PURE__ */ new Map();
  queue = [];
  calendar = false;
  constructor(adapter, id, input, serialize) {
    this.adapter = adapter;
    this.id = id;
    this.serialize = serialize;
    for (const label of new Set(
      input.split(",").map((s) => s.trim()).filter(Boolean)
    )) {
      if (label.toUpperCase() === "CAL") {
        this.calendar = true;
        continue;
      }
      const match = /^(\+?)(\d+)([mhdw])(?:\s+([01]\d|2[0-3]):([0-5]\d))?$/.exec(label);
      if (!match || match[4] && !["d", "w"].includes(match[3]) || !Number.isSafeInteger(Number(match[2]))) {
        adapter.log.warn(`${id}: Invalid reminder "${label}"`);
        continue;
      }
      const offset = Number(match[2]) * (match[1] ? 1 : -1);
      const unit = match[3];
      this.rules.push({ label, offset, unit, ...match[4] ? { hour: +match[4], minute: +match[5] } : {} });
      const days = Math.ceil(Math.abs(offset) * { m: 1 / 1440, h: 1 / 24, d: 1, w: 7 }[unit]);
      const config = adapter.config;
      const range = offset > 0 ? Math.max(config.daysEventPast || 0, config.daysJSONPast || 0) : Math.max(config.daysEventFuture || 0, config.daysJSONFuture || 0);
      if (days > range) {
        adapter.log.warn(
          `${id}: Reminder "${label}" exceeds the configured ${offset > 0 ? "past" : "future"} range of ${range} days. Some reminders may be missed.`
        );
      }
    }
  }
  add(event, alarms = []) {
    const addTime = (time, reminder) => {
      var _a;
      if (!Number.isFinite(time) || time + activeMs <= Date.now()) {
        return;
      }
      const key = JSON.stringify([event.calendarName, (_a = event.id) != null ? _a : event.summary, event.date, time]);
      if (!this.entries.has(key)) {
        this.entries.set(key, { time, event, reminder });
      }
    };
    for (const rule of this.rules) {
      let when = (0, import_dayjs.default)(event.date).add(rule.offset, rule.unit);
      if (rule.hour !== void 0) {
        when = when.startOf("day").hour(rule.hour).minute(rule.minute);
      }
      addTime(when.valueOf(), rule.label);
    }
    if (this.calendar) {
      for (const time of alarms) {
        addTime(time, "CAL");
      }
    }
  }
  sync() {
    this.queue = [...this.entries.values()].sort((a, b) => a.time - b.time);
    this.update();
  }
  reset(keepActive = false) {
    if (this.timer !== void 0) {
      this.adapter.clearTimeout(this.timer);
      this.timer = void 0;
    }
    const now = Date.now();
    for (const [key, { time }] of this.entries) {
      if (!keepActive || time > now || time + activeMs <= now) {
        this.entries.delete(key);
      }
    }
    this.queue = [];
  }
  update() {
    const now = Date.now();
    const active = [];
    const next = /* @__PURE__ */ new Set();
    let wake = Infinity;
    for (const entry of this.queue) {
      if (entry.time > now) {
        next.add(new Date(entry.time).toISOString());
        wake = Math.min(wake, entry.time);
      } else if (entry.time + activeMs > now) {
        active.push({ ...this.serialize(entry.event), reminder: entry.reminder });
        wake = Math.min(wake, entry.time + activeMs);
      }
    }
    const json = JSON.stringify({ ...active.length && { now: active }, ...next.size && { next: [...next] } });
    void this.adapter.setStateChangedAsync(this.id, json, true);
    this.timer = Number.isFinite(wake) ? this.adapter.setTimeout(() => this.update(), Math.min(wake - now, maxTimeout)) : void 0;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ReminderSchedule
});
//# sourceMappingURL=reminder.js.map
