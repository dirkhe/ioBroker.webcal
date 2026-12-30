![Logo](admin/webcal.png)
# ioBroker.webcal

[![NPM version](https://img.shields.io/npm/v/iobroker.webcal.svg)](https://www.npmjs.com/package/iobroker.webcal)
[![Downloads](https://img.shields.io/npm/dm/iobroker.webcal.svg)](https://www.npmjs.com/package/iobroker.webcal)
![Number of Installations](https://iobroker.live/badges/webcal-installed.svg)
![Current version in stable repository](https://iobroker.live/badges/webcal-stable.svg)

[![NPM](https://nodei.co/npm/iobroker.webcal.png?downloads=true)](https://nodei.co/npm/iobroker.webcal/)

**Tests:** ![Test and Release](https://github.com/dirkhe/ioBroker.webcal/workflows/Test%20and%20Release/badge.svg)

## webcal adapter for ioBroker

with this ioBroker adapter you can 
- fetch events from WEBDAV, CALDAV, CARDDAV or Google Calendar (direct API access deprecated).
- add new Calendar items based on events

### Calendar Accounts
**Nextcloud**   
use basic auth and following Url (you can get it by shared link)

`https://<domain>/<optional basePath>/remote.php/dav/calendars/<username>/<optional displaName>`

**Google Calendar API (deprecated)**

The `google` authentication method still works with existing credentials and is scheduled for removal in an upcoming release. For external OAuth projects in **Testing**, Google Calendar refresh tokens expire after seven days. The effort required to complete and maintain Google OAuth verification is too high for this project.

For read-only access, switch to [iCal Download](doc/google.md#migrate-to-ical-download). If your automations create, update or delete events, you will need a writable calendar such as CalDAV. See the [Google Calendar guide](doc/google.md) for details.

**Download iCal**
  you can download an ical calendar for calendar, which not support dav. But this is than readonly, means no Calendar items could be added
  
### Reminders

In the **Events** table, enter a comma-separated list in **Reminders**, for example `1d 18:00,10m,0m,+15m,0d 08:00,CAL`. Leave the field empty to disable reminders for this event.

| Rule | When it fires for a 06:00 appointment |
| --- | --- |
| `1d 18:00` | 18:00 on the previous day |
| `10m` | 05:50 |
| `0m` | 06:00 |
| `+15m` | 06:15 |
| `0d 08:00` | 08:00 on the same day, even if the appointment has ended |
| `+1w 09:00` | 09:00 one week later |
| `CAL` | At the alarm times supplied by the calendar |

Use whole numbers with `m` (minutes), `h` (hours), `d` (days) or `w` (weeks). An unsigned offset counts back from the start. A leading `+` counts forward. Days and weeks accept an optional local clock time in `HH:mm` format. Each occurrence of a recurring event has its own reminders. Multi-day appointments use their original start day.

`CAL` reads iCalendar `VALARM` triggers (absolute or relative to the start or end) and explicit Google event reminder overrides. Webcal only updates the data point. Your automation decides what to do. Manual reminders also work with read-only calendars. When multiple rules match the same occurrence at the same instant, the manual rule takes precedence.

Webcal keeps the configured calendar range. Allow enough future days for advance reminders and enough past days for reminders after an event. Webcal uses the larger of the event and JSON ranges in each direction and logs a warning if a manual offset exceeds it. Only available appointments can trigger reminders.

#### Reminder data point

`events.<event>.reminder` contains a JSON string. Each active reminder appears in `now` for 30 seconds with the same fields as an entry in `data`, plus `reminder` identifying the rule. Simultaneous reminders appear together. The `next` array lists distinct upcoming times in ascending UTC order. Empty arrays are omitted. With no active or upcoming reminders the value is `{}`.

For example, before the next reminder the value could be `{"next":["2027-01-02T04:50:00.000Z"]}`. This ioBroker JavaScript example logs the first active reminder.

```js
on({ id: 'webcal.0.events.Restabfall.reminder', change: 'ne' }, ({ state }) => {
    const events = JSON.parse(state.val || '{}').now;
    if (events) {
        log(events[0].summary);
    }
});
```

If several reminders are active at once, loop over `events` to handle them all. A change to `next` during the 30-second window can trigger the example again.

### Datapoints
**add new Event**

you can add a new Calender Entry based on the Event. Please use the following Syntax:

`relDays[@calendar] | date|datetime[ - date|datetime][@calendar]`

	relDays - number of days from today
	or date/datetime as parsable date or datetime
	@calendar is optional the name of the calendar, default is first defined calendar

also possible via Script:
```
sendTo("webcal.0", "addEvents", {
    calendar: "smarthome",
    events: [
      {
        summary: "test2",
        description: "test add Event",
        location: "ort",
        color: "red",
        organizer: "ich",
        start: "12.1.25 23:00"
      },
      {
        summary: "failed test",
		    description: "long description",
        start: "9.8"
      }
    ]
  },function(events){
    /* callback function 
	   object events will be repeat from input, 
	   with additional status or error field, 
	   also startDate and endDate are provided as Object data   
	*/
	log(events);	
  })
```
output from log will be:
```
[
  {
    "id": "iob_676956946",
    "summary": "test",
    "start": "9.8.23 23:00",
    "end": "10.08.2023 14:00",
    "startDate": {
      "year": 2023,
      "month": 8,
      "day": 9,
      "hour": 23,
      "minute": 0,
      "second": 0,
      "isDate": false
    },
    "endDate": {
      "year": 2023,
      "month": 8,
      "day": 10,
      "hour": 14,
      "minute": 0,
      "second": 0,
      "isDate": false
    },
    "status": "successfully added"
  },
  {
    "summary": "failed test",
    "description": "long description",
    "start": "9.8",
    "startDate": {
      "year": 0,
      "month": 1,
      "day": 2,
      "hour": 0,
      "minute": 0,
      "second": 0,
      "isDate": false
    },
    "error": "start: invalid date"
  }
]
```

if `calendar` not given, defaultCalender will used

only fields `start` and ,`summary` are mandatory 

**update Event**
possible via Script:
```
sendTo("webcal.0", "updateEvents", {
    calendar: "smarthome",
    events: [
      {
        id: "a60327f1-905d-405d-91f6-21d3047da3f3",
        summary: "test2",
        description: "test add Event",
        location: "ort",
        color: "red",
        organizer: "ich",
        start: "12.1.25 23:00"
      }
    ]
  },function(events){
    /* callback function 
	   object events will be repeat from input, 
	   with additional status or error field, 
	   also startDate and endDate are provided as Object data   
	*/
	log(events);	
  })
```
only field `id` is mandatory, which could be found in events.XXX.data

**delete Event**
possible via Script:
```
sendTo("webcal.0", "deleteEvents", {
    calendar: "smarthome",
    events: [
      {
        id: "e3fcbf3b-651c-470f-b307-9d20be5902eb"
      },	  
      {
        id: "failed test"
      }
    ]
  },function(events){
    /* callback function 
	   object events will be repeat from input, 
	   with additional status or error field,   
	*/
	log(events);	
  })
```
output from log will be:
```
[
  {
    "id": "e3fcbf3b-651c-470f-b307-9d20be5902eb
    "status": "successfully deleted"
  },
  {
    "id": "failed test",
    "error": "not found"
  }
]
```

### Visualization 
if you want to use iobroker [vis-material-design](https://github.com/Scrounger/ioBroker.vis-materialdesign#calendar), you can use [this](doc/vis-material-design.js) script

### known errors
breaking (exception) a serie of events will be ignored 
### DISCLAIMER
This project uses the following components:
- [tsDav](https://github.com/natelindev/tsdav)
- [ical](https://github.com/kewisch/ical.js)
- [dayJS](https://github.com/iamkun/dayjs)


## Changelog
<!--
	Placeholder for the next version (at the beginning of the line):
  ### **WORK IN PROGRESS**
  * ()
-->
### **WORK IN PROGRESS**
* (dirkhe) Add [per-event reminders](#reminders) with manual schedules and calendar alarms (#130)
* (dirkhe) extend handling of dateparsing on addEvent
* (dirkhe) update typescript to 7.1.2

### 1.6.0 (2026-12-29)
* (dirkhe) Deprecate the Google Calendar API integration and warn users before its removal in an upcoming release. See the [migration guide](doc/google.md#migrate-to-ical-download).
* (dirkhe) Re-enable compact mode support
* (dirkhe) Include recurring and ongoing iCal events that started before the requested date range (#122)
* (dirkhe) adaptres reponsive design #88
* (dirkhe) replace ignoreSSL logik
* (dirkhe) add startLocale,endLocale and dateEnd to JSON data #134
- (ioBroker-Bot) Adapter requires js-controller >= 6.0.11 now.
- (iobroker-bot) Adapter requires node.js >= 22 now.
- (dirkhe) fix dependecies
- (dirkhe) add some translations

### 1.5.1 (2026-12-03)
  * (dirkhe) changed NPM Security
  * (dirkhe) fix linting

### 1.5.0 (2026-12-03)
* (dirkhe) Fix Error of changing SingleDate in Recuration #152
* (dirkhe) Fix error in compact mode  #161
* (dirkhe) add event-update function for JS
* (dirkhe) resolve dependecies 
* (dirkhe) Adapter requires node.js >= 22 now.

### 1.4.0 (2025-01-12)
* (dirkhe) add color,location and organizer for craeting Event
* (dirkhe) add fix for invalid apple calender data

### 1.3.13 (2025-01-03)
* (dirkhe) use internally node20

[Older changelogs can be found there](CHANGELOG_OLD.md)

## License
MIT License

Copyright (c) 2025-2027 dirkhe (dummy@gitlab.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.