import type { AdapterInstance } from '@iobroker/adapter-core';
import dayjs from 'dayjs';
import type { jsonEvent } from './calendarManager';

type Rule = { label: string; offset: number; unit: 'm' | 'h' | 'd' | 'w'; hour?: number; minute?: number };
type Entry = { time: number; event: jsonEvent; reminder: string };
const activeMs = 30_000;
const maxTimeout = 2_147_483_647;

export class ReminderSchedule {
    private readonly rules: Rule[] = [];
    private readonly adapter: AdapterInstance;
    private readonly id: string;
    private readonly serialize: (event: jsonEvent) => object;
    private timer?: ioBroker.Timeout;
    private entries = new Map<string, Entry>();
    private queue: Entry[] = [];
    private calendar = false;

    constructor(adapter: AdapterInstance, id: string, input: string, serialize: (event: jsonEvent) => object) {
        this.adapter = adapter;
        this.id = id;
        this.serialize = serialize;
        for (const label of new Set(
            input
                .split(',')
                .map(s => s.trim())
                .filter(Boolean),
        )) {
            if (label.toUpperCase() === 'CAL') {
                this.calendar = true;
                continue;
            }
            const match = /^(\+?)(\d+)([mhdw])(?:\s+([01]\d|2[0-3]):([0-5]\d))?$/.exec(label);
            if (!match || (match[4] && !['d', 'w'].includes(match[3])) || !Number.isSafeInteger(Number(match[2]))) {
                adapter.log.warn(`${id}: Invalid reminder "${label}"`);
                continue;
            }
            const offset = Number(match[2]) * (match[1] ? 1 : -1);
            const unit = match[3] as Rule['unit'];
            this.rules.push({ label, offset, unit, ...(match[4] ? { hour: +match[4], minute: +match[5] } : {}) });
            const days = Math.ceil(Math.abs(offset) * { m: 1 / 1440, h: 1 / 24, d: 1, w: 7 }[unit]);
            const config = adapter.config;
            const range =
                offset > 0
                    ? Math.max(config.daysEventPast || 0, config.daysJSONPast || 0)
                    : Math.max(config.daysEventFuture || 0, config.daysJSONFuture || 0);
            if (days > range) {
                adapter.log.warn(
                    `${id}: Reminder "${label}" exceeds the configured ${offset > 0 ? 'past' : 'future'} range of ${range} days. Some reminders may be missed.`,
                );
            }
        }
    }

    add(event: jsonEvent, alarms: number[] = []): void {
        const addTime = (time: number, reminder: string): void => {
            if (!Number.isFinite(time) || time + activeMs <= Date.now()) {
                return;
            }
            const key = JSON.stringify([event.calendarName, event.id ?? event.summary, event.date, time]);
            if (!this.entries.has(key)) {
                this.entries.set(key, { time, event, reminder });
            }
        };
        for (const rule of this.rules) {
            let when = dayjs(event.date).add(rule.offset, rule.unit);
            if (rule.hour !== undefined) {
                when = when.startOf('day').hour(rule.hour).minute(rule.minute!);
            }
            addTime(when.valueOf(), rule.label);
        }
        if (this.calendar) {
            for (const time of alarms) {
                addTime(time, 'CAL');
            }
        }
    }

    sync(): void {
        this.queue = [...this.entries.values()].sort((a, b) => a.time - b.time);
        this.update();
    }

    reset(keepActive = false): void {
        if (this.timer !== undefined) {
            this.adapter.clearTimeout(this.timer);
            this.timer = undefined;
        }
        // Keep active reminders through a refresh, even if a calendar is temporarily unavailable.
        const now = Date.now();
        for (const [key, { time }] of this.entries) {
            if (!keepActive || time > now || time + activeMs <= now) {
                this.entries.delete(key);
            }
        }
        this.queue = [];
    }

    private update(): void {
        const now = Date.now();
        const active: object[] = [];
        const next = new Set<string>();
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
        const json = JSON.stringify({ ...(active.length && { now: active }), ...(next.size && { next: [...next] }) });
        void this.adapter.setStateChangedAsync(this.id, json, true);
        this.timer = Number.isFinite(wake)
            ? this.adapter.setTimeout(() => this.update(), Math.min(wake - now, maxTimeout))
            : undefined;
    }
}
