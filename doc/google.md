# Google Calendar API (deprecated)

> [!WARNING]
> Webcal will remove the `google` authentication method in an upcoming release. Existing configurations remain supported for now. Webcal logs a warning when it initializes an active Google API calendar.

For external Google OAuth projects with publishing status **Testing**, [Google limits refresh tokens to seven days](https://developers.google.com/identity/protocols/oauth2#expiration) when Calendar access is requested. After expiry you must authorize access again. This specific limit does not apply to projects in **Production**. The effort required to complete and maintain Google OAuth verification is too high for this project.

## Migrate to iCal Download

If you only read events, you can continue using Google Calendar through an iCal feed.

1. In Google Calendar on the web, open **Settings**, select the calendar and open **Integrate calendar**.
2. Copy the [secret address in iCal format](https://support.google.com/calendar/answer/37648?hl=en). Keep it private, including in screenshots and logs. Your organization may restrict this option.
3. In Webcal, keep the existing calendar name so event filters still match. Clear the client ID, refresh token and client secret before switching the authentication method to **Download**. Paste the iCal address into the server URL field.
4. Save the settings and verify that the expected events appear in the adapter's data points.

**Download is read-only.** If your automations create, update or delete events, migrate them to a writable calendar such as CalDAV before the Google API integration is removed.

## Legacy Google API setup

The following instructions are retained for existing installations.

- SignIn on [https://console.developers.google.com/projectselector/apis/credentials](https://console.developers.google.com/projectselector/apis/credentials)
- Click on create a project [![grafik.png](images/google/Utkgrafik.png)](images/google/Utkgrafik.png)

[![grafik.png](images/google/Fb0grafik.png)](images/google/Fb0grafik.png)

[![grafik.png](images/google/xPmgrafik.png)](images/google/xPmgrafik.png)

Configure consent screen

- UserType external

[![grafik.png](images/google/KUcgrafik.png)](images/google/KUcgrafik.png)

- for Application Name use `ioBroker.webCal`
- choose your email adress for support and developer contact

[![grafik.png](images/google/zvAgrafik.png)](images/google/zvAgrafik.png)

- click save three times
- click back to dasboard
- Set publishing to production

[![grafik.png](images/google/vmpgrafik.png)](images/google/vmpgrafik.png)

Click on "+ create Credentials" and add new OAuth Client ID

[![grafik.png](images/google/2Hcgrafik.png)](images/google/2Hcgrafik.png)

- type Webapplication
- name `ioBroker.webCal`
- Authorized redirect URIs: `https://developers.google.com/oauthplayground`
- click on "Create" and download JSON in next screen

[![grafik.png](images/google/kUXgrafik.png)](images/google/kUXgrafik.png)

- Click Library on the side menu
- search for "webdav" and click on result tile 

[![grafik.png](images/google/S5sgrafik.png)](images/google/S5sgrafik.png)
- Click Enable to enable the calDAV API.

[![grafik.png](images/google/VCigrafik.png)](images/google/VCigrafik.png)

Open [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/)

- click OAuth 2.0 Configuration button in the Right top corner.
- Select `Use your own OAuth credentials` in the bottom and provide the Client ID and Client Secret values from JSON file.

[![grafik.png](images/google/CCZgrafik.png)](images/google/CCZgrafik.png)

- click close
- Under Step 1 on left side search for Google Calendar and click on  
    `https://www.googleapis.com/auth/calendar` and [`https://www.googleapis.com/auth/calendar.events`](https://www.googleapis.com/auth/calendar.events)  
    [![grafik.png](images/google/tsLgrafik.png)](images/google/tsLgrafik.png)
- click on Authorize API's 
    - now you have to accept and trust yourself.... (perhaps you have to click on advanced)
    - [![grafik.png](images/google/0Elgrafik.png)](images/google/0Elgrafik.png)
        
        [![grafik.png](images/google/8hMgrafik.png)](images/google/8hMgrafik.png)

- Click `Button Exchange authorization code for tokens` on Step 2  
    [![grafik.png](images/google/LW2grafik.png)](images/google/LW2grafik.png)
- here we need the refresh-token

Use the following settings in ioBroker

- Authentication method = Google Calendar (deprecated)
- Secret = Client Secret (from JSON file)
- refresh token = which you get from above
- client ID = your clientID (from JSON file)