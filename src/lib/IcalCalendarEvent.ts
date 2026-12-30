// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import ICAL from 'ical.js';
import { CalendarEvent, type ICalendarTimeRangObj } from './calendarManager';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import type { AdapterInstance } from '@iobroker/adapter-core';
let adapter: AdapterInstance;

export function initLib(adapterInstance: AdapterInstance): void {
    adapter = adapterInstance;
    //ICAL.Timezone.localTimezone = new ICAL.Timezone({ tzID: localTimeZone });
}

export function getAllIcalCalendarEvents(
    calendarEventData: string,
    calendarName: string,
    startDate: Date,
    endDate: Date,
    checkDateRange?: boolean,
): webcal.ICalendarEventBase[] {
    const result: webcal.ICalendarEventBase[] = [];
    try {
        adapter.log.silly(`parse calendar data:\n${calendarEventData.replace(/\s*([:;=])\s*/gm, '$1')}`);
        const jcalData = ICAL.parse(calendarEventData);
        const comp = new ICAL.Component(jcalData);
        const calTimezoneComp = comp.getFirstSubcomponent('vtimezone');
        const calTimezone = calTimezoneComp ? new ICAL.Timezone(calTimezoneComp) : null;
        const allEvents = comp.getAllSubcomponents('vevent');
        const masterUids = new Set<string>();
        for (const event of allEvents) {
            if (!event.hasProperty('recurrence-id')) {
                const uid = event.getFirstPropertyValue('uid');
                if (typeof uid === 'string') {
                    masterUids.add(uid);
                }
            }
        }

        for (const event of allEvents) {
            if (event.hasProperty('recurrence-id')) {
                const uid = event.getFirstPropertyValue('uid');
                if (typeof uid === 'string' && masterUids.has(uid)) {
                    // Exception VEVENTs are already attached to their master VEVENT by ical.js
                    continue;
                }
            }
            const ev = new IcalCalendarEvent(event, calTimezone, calendarName, startDate, endDate, checkDateRange);
            if (!checkDateRange || ev.getNextTimeObj(true)) {
                result.push(ev);
            }
        }
    } catch (error: any) {
        adapter.log.error(`could not read calendar Event: ${error}`);
    }
    return result;
}

export class IcalCalendarEvent extends CalendarEvent {
    icalEvent?: ICAL.Event;
    timezone?: ICAL.Timezone | null;
    recurIterator?: ICAL.RecurExpansion;
    private readonly range?: { start: Date; end: Date };

    static fromData(
        calendarEventData: string,
        calendarName: string,
        startDate: Date,
        endDate: Date,
    ): IcalCalendarEvent | null {
        try {
            adapter.log.debug(`parse calendar data:\n${calendarEventData}`);
            const optimizedData = calendarEventData.replace(/X-[\s\S]*?(?=[A-Z-]+:)/gm, '');
            if (optimizedData.length != calendarEventData.length) {
                adapter.log.debug(`use corrected data :\n${optimizedData}`);
            }
            const jcalData = ICAL.parse(optimizedData);
            const comp = new ICAL.Component(jcalData);
            const calTimezone = comp.getFirstSubcomponent('vtimezone');
            const vevents = comp.getAllSubcomponents('vevent');
            const masterEvent = vevents.find(vevent => !vevent.hasProperty('recurrence-id')) || vevents[0];

            return new IcalCalendarEvent(
                masterEvent || undefined,
                calTimezone ? new ICAL.Timezone(calTimezone) : null,
                calendarName,
                startDate,
                endDate,
            );
        } catch (error: any) {
            adapter.log.error(`could not read calendar Event: ${error}`);
            return null;
        }
    }

    constructor(
        eventComp: ICAL.Component | undefined,
        calTimezone: ICAL.Timezone | null,
        calendarName: string,
        startDate: Date,
        endDate: Date,
        checkDateRange = false,
    ) {
        super(endDate, calendarName, null);
        if (checkDateRange) {
            this.range = { start: startDate, end: endDate };
        }
        this.timezone = calTimezone;
        try {
            this.icalEvent = new ICAL.Event(eventComp);
            this.summary = this.icalEvent.summary || '';
            this.description = this.icalEvent.description || '';
            this.id = this.icalEvent.uid;

            if (this.icalEvent.isRecurring()) {
                this.recurIterator = this.icalEvent.iterator();
            }
        } catch (error: any) {
            adapter.log.error(`could not read calendar Event: ${error}`);
            this.icalEvent = undefined;
        }
    }

    hasOccurrenceOverrides(): boolean {
        return !!this.icalEvent && Object.keys(this.icalEvent.exceptions || {}).length > 0;
    }

    private getRecurrenceStopUnixTime(): number {
        let stopUnixTime = this.maxUnixTime;
        if (this.icalEvent?.exceptions) {
            for (const ex of Object.values<ICAL.Event>(this.icalEvent.exceptions)) {
                if (ex.startDate && ex.recurrenceId) {
                    const exStart =
                        this.timezone && !ex.startDate.isDate
                            ? ex.startDate.convertToZone(this.timezone)
                            : ex.startDate;
                    if (exStart.toUnixTime() <= this.maxUnixTime) {
                        stopUnixTime = Math.max(stopUnixTime, ex.recurrenceId.toUnixTime());
                    }
                }
            }
        }
        return stopUnixTime;
    }

    getNextTimeObj(isFirstCall: boolean): ICalendarTimeRangObj | null {
        let occurrence = this.nextOccurrence(isFirstCall);
        if (!this.range) {
            return occurrence;
        }
        const { start, end } = this.range;
        while (occurrence) {
            // An event ending at the lower bound is over, but a reminder at that instant belongs to today.
            if (occurrence.startDate <= end && (occurrence.startDate >= start || occurrence.endDate > start)) {
                return occurrence;
            }
            occurrence = this.nextOccurrence(false);
        }
        return null;
    }

    private nextOccurrence(isFirstCall: boolean): ICalendarTimeRangObj | null {
        let start: ICAL.Time;
        let end: ICAL.Time;
        let itemSummary: string | undefined;
        let itemDescription: string | undefined;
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
                        itemSummary = details.item.summary || '';
                        itemDescription = details.item.description || '';
                    } else {
                        itemSummary = undefined;
                        itemDescription = undefined;
                    }
                } catch (error: any) {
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
        const timeObj: ICalendarTimeRangObj = {
            startDate: start.toJSDate(), //.local();
            endDate: end.toJSDate(), //.local();
        };
        for (const alarm of item.component.getAllSubcomponents('valarm')) {
            try {
                const trigger = alarm.getFirstProperty('trigger');
                const value = trigger?.getFirstValue();
                if (value instanceof ICAL.Duration) {
                    const base = trigger?.getParameter('related') === 'END' ? timeObj.endDate : timeObj.startDate;
                    (timeObj.alarms ??= []).push(base.getTime() + value.toSeconds() * 1000);
                } else if (value instanceof ICAL.Time) {
                    (timeObj.alarms ??= []).push(value.toJSDate().getTime());
                }
            } catch (error) {
                adapter.log.warn(`Ignoring invalid calendar reminder: ${String(error)}`);
            }
        }
        if (itemSummary !== undefined) {
            timeObj.summary = itemSummary;
        }
        if (itemDescription !== undefined) {
            timeObj.description = itemDescription;
        }
        return timeObj;
    }

    static createIcalEventString(data: webcal.ICalendarEventData): string {
        const cal = new ICAL.Component(['vcalendar', [], []]);
        cal.updatePropertyWithValue('prodid', '-//ioBroker.webCal');
        const vevent = new ICAL.Component('vevent');
        const event = new ICAL.Event(vevent);

        if (!data.id) {
            data.id = `iob_${new Date().getTime()}`;
        }
        event.summary = data.summary;
        event.description = data.description || 'ioBroker webCal';
        event.uid = data.id;
        event.startDate =
            typeof data.startDate == 'string'
                ? ICAL.Time.fromString(data.startDate, null)
                : ICAL.Time.fromData(data.startDate);
        if (data.endDate) {
            event.endDate =
                typeof data.endDate == 'string'
                    ? ICAL.Time.fromString(data.endDate, null)
                    : ICAL.Time.fromData(data.endDate);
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
