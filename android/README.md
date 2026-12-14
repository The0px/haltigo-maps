# Haltigo Maps Android

The Android app targets Android 16 and supports Android 9 and later. The signed APK packages the same Vite frontend as the public mobile website. The map, planner, walking view, cab, timetable and settings share one implementation. Kotlin handles permissions, tracking, speech during guidance, background notifications and in-app updates. No account is needed to use Haltigo Maps.

The APK also contains the local street and public venue index in the signed `destinations.worker` asset. Try **Tirou → Rive Gauche**. Nearby suggestions work without an address service. The signed app also carries the public footpath graph. Test a new walking route in airplane mode, together with a station-to-station trip using the on-device timetable. House numbers and routes outside the graph require a connection. The signed WebView shares the website’s Mapbox GL JS, local map and usage controls. It renders a single map across the tram and walking views.

The normal `ACCESS_NETWORK_STATE` permission lets Haltigo Maps tell its main WebView whether Android has validated the default connection. This works at launch and across network changes without an extra probe or a permission dialog. Test a cold start in airplane mode, then reconnect without reopening the app. A captive Wi-Fi login must leave the local plan available.

## Updating from MyTEC

Open the signed [Haltigo Maps release](https://github.com/The0px/haltigo-maps/releases/latest) once on top of the installed app. Keep the application ID `com.nxtaigen.mytec`, signing certificate and monotonic version codes. The 0.1.7 downloader rejects the extra redirect GitHub adds after a repository rename. Version 0.2.0 and later use the new release path. The first run transfers the allowlisted preferences, favorites and usage counters between WebView origins inside the APK. No remote page participates in the transfer.

## National transport

The home screen uses the shared `client/transit/` UI. The signed app keeps the detailed Charleroi experience offline. The four larger timetables are indexed on the server. An explicit favorite can keep one day of planned departures on the device. Open a course to see the route, stop sequence and available updates. When transferring, select the next course and start tracking it separately.

`Frontend.kt` permits same-origin queries to `/api/transit`. The app accepts an operator, a published trip reference, a Brussels date and the intended stop range from the UI. `Transit.kt` checks the schedule and sequence against the server response before starting the foreground service. The service refreshes only the changes for that trip and uses phone sensors locally. Never accept arbitrary endpoint URLs or replacement geometry from a bridge message. Distinguish a recent TEC position from a timetable estimate. Missing or stale data must not turn into a live fix.

## Languages

In **Settings → Trips → Language**, choose the device setting, French, Dutch or German. Android 13 and later also expose the setting in system preferences. `shared/messages.ts` and `android/scripts/translations.ts` are compiled into the offline catalogue. The foreground service and the WebView share the same preference. Station names stay as published. Speech synthesis depends on an installed voice in the selected language. After an upgrade, verify the default line, an existing favorite, in-app language switching and an offline relaunch.

## Development

Use Bun, a JDK compatible with Android Gradle Plugin 9, Android SDK platform 36, Build Tools 36.0.0, and unzip. Set `ANDROID_HOME` and `JAVA_HOME` locally. Keep `bun` on PATH for the asset generator. The wrapper checks the distribution SHA-256. A single Gradle worker and an in-process Kotlin compiler are configured in `gradle.properties`.

Run from the repository root.

```sh
bun install --frozen-lockfile
bun run check
(cd android && sh gradlew --no-daemon :app:testDebugUnitTest :app:lintRelease :app:assembleRelease)
```

Debug builds have a separate application ID. With no signing key the release task produces an unsigned APK. Only on the signing Mac, run `bun android/scripts/verify.ts` after assembling a release. This checks the release identity, Android permissions and bundled asset bytes, then writes a local APK and SHA-256 file under the ignored `.cache/android-release/` directory.

## Journey and privacy model

- Only the map should zoom. Test a two-finger pinch on the network map, across the map/sheet boundary, on a journey form and in a time dialog. Verify that only the first gesture changes the map scale, controls stay anchored, single-finger scrolling works and Android font preferences are preserved. Repeat after rotating the display. The installed PWA uses the same gesture handling.
- The station access and Apple Maps search buttons open the public `/plans.html` document in a separate WebView. It has no native message bridge, file access or phone location permission. Android Back closes it and resumes the local timetable. The activity validates the station and optional line. For search, the signed UI passes only the initial query and public display preferences to the exact HTTPS search page by a one-way web message. A user tap on a public stop link is intercepted locally. The main UI resolves that ID against the timetable. Apple places and coordinates never enter the planner. No signing key or private map credential is bundled.
- Keep the domain-limited Mapbox display token out of the signed assets. Only the server can issue a map load or submit a walking route or search request. Check the local OSM and SPW fallback with data turned off and under exhausted quotas. The website’s service worker is unnecessary on Android because Gradle bundles the frontend, local workers and offline plan. Test the Apple map online and verify that the timetable and native guidance still work independently.

- `scripts/assets.ts` imports the shared timetable and surveyed tracks, including real station entrances and tunnel spans. Native code uses the same service calendar, the Brussels noon anchor, longitude-first coordinates and metre offsets. A newer published network is fetched via Haltigo Maps and cached in private storage. A changed route can use its published shape.
- `Frontend` serves only bundled HTML, scripts, fonts, sound and scenery at the synthetic entry path `/android` on the Haltigo Maps HTTPS origin. It allows the map tile host and the required JSON endpoints. `MyTECNative` accepts messages only from that exact main frame and visible activity. `Plan` validates the line, service date, station IDs, bounds and connection. Only a live guidance action starts the service. Viewing a cab, listening to a trial or exploring a timetable never starts location tracking.
- `NavigationService` is a private location foreground service. Start it from the visible activity. It handles walking, waiting, boarding, each stop, transfers and the final walk without needing WebView to run. The service ends on user stop, confirmed arrival, lost permission or the four-hour safety limit. A forced stop or process kill requires starting the journey again. The itinerary is held in memory.
- `PhoneSensors` uses fused location, GPS and network fallback, activity recognition, step events and an accelerometer. There is no general Bluetooth scan or assumed beacon database. Missing signals reduce confidence. The matching train can help after boarding. Motion can refine a predicted stop within a short time window. A schedule or vibration alone cannot trigger automatic boarding. Estimates remain labelled, and the rider can correct the station.
- On Android 16 the ongoing navigation notification requests promotion and uses system progress styling. `Paramètres → À bord` checks both eligibility and actual promotion. Samsung and other manufacturers decide which surfaces show it. Android notification settings and the per-channel choices still apply.
- Keep TEC credentials, GitHub tokens, private keys and GPS traces out of the APK. The application stores local preferences, recent places, favourites and public timetable data. The planner exchanges search and route endpoints with the public service. Sensor readings stay on the device. Background guidance uses a private, in-process Android session.
- At launch, at most once every six hours, Haltigo Maps checks `GET /api/android` for the latest version number. A manual check is available under **Paramètres → Trajets → Haltigo Maps Android**. Starting with 0.2.0, selecting **Télécharger la mise à jour** streams the APK from the official public release into this app’s private cache. No GitHub account or browser is needed for updates. First-time users and older installations need to open a [release APK](https://github.com/The0px/haltigo-maps/releases/latest) once. Keep the existing installation to preserve preferences.

## In-app updates

- The bridge accepts commands only. Kotlin derives the file and checksum URLs from the validated version and follows only HTTPS redirects to release assets of the original repository. A separate executor keeps downloads off the live transport queue.
- The APK must match its SHA-256 file, the installed package and signing certificate, and the precise higher version announced by the server. Incomplete files stay outside the provider directory. Haltigo Maps rechecks cached APKs on launch and before installation.
- Installation waits until tracking ends. On first use, **Autoriser Haltigo Maps** opens [Android’s per-source setting](https://developer.android.com/reference/android/provider/Settings#ACTION_MANAGE_UNKNOWN_APP_SOURCES). Returning to Haltigo Maps refreshes the permission. **Installer la mise à jour** shares one read-only content URI with the system installer. Android asks for confirmation. No shared storage permission is needed.

## Public GitHub releases

[Android APK](https://github.com/The0px/haltigo-maps/actions/workflows/android.yml) runs on pushes to main except documentation-only changes. Manual dispatch accepts an optional higher version. Runs are serialized. The first release is 0.1.0, then the patch increments. The numeric Android code encodes major, minor and patch in groups of three decimal places. For example, 0.1.0 is 1000 and 0.1.1 is 1001. `version.json` is the minimum for a fresh checkout. CI writes the resolved version only in its workspace. Published GitHub releases provide the version history. Only the original repository ID and its main branch can run the signing workflow.

The read-only build job runs the web checks, local JVM tests and Android lint. It packages an unsigned APK and compares the embedded JSON to the generated files. The release job uses a separate runner without checking out source or running Gradle. It checks the artifact digest, signs it with Android Build Tools, deletes the temporary keystore, verifies alignment and certificate, and publishes the APK and checksum under `android-vX.Y.Z`. A successful rerun of an already published revision skips publication unless a different higher version was explicitly requested.

The protected environment `mytec-android` is restricted to the main branch. Its two secrets are `MYTEC_ANDROID_KEYSTORE_B64` and `MYTEC_ANDROID_KEY_PASSWORD`. The durable local originals are in `~/.android/mytec/` on the signing Mac. Keep an encrypted backup of both files. Never regenerate the key for an ordinary update. The expected public signing certificate SHA-256 is `d0f213b56d7e68f5176c661db70059b5e6bb58816dda45b132f347df4a5368e9`.

The final job has only `id-token: write`. After publication it sends a short-lived, version-bound [GitHub OIDC assertion](https://docs.github.com/en/actions/reference/security/oidc) to Haltigo Maps. The server verifies GitHub's signature, issuer, audience, public repository visibility and ID, workflow, branch and event. Only the monotonic version number is stored on the persistent data volume. A failed announcement can be retried by re-running that job. The APK stays on GitHub.

## Verification on a physical phone

Start with the national map. Switch between FR, NL and DE. Open a favorite on a poor connection. For each of the four operators, select a current run, start tracking for a subset of its stops, lock the screen, verify the live notification and stop tracking. Check boarding confirmation, station changes, loss of data and notification language. Verify that a cancelled or expired departure cannot start a new ride.

Check the home sheet, **Itinéraire**, **Horaires** and **Filtres** in both orientations. Zoom to a neighbourhood and open a 3D vehicle. Use a future departure to test the preview without initiating tracking. Open **Filtres → Métro léger de Charleroi** for the following checks, then return via **Toutes** on the home sheet.

The JUnit suites replay synthetic positions, sensor windows and public stations. They do not verify device permissions, real GPS accuracy, actual Google Play services responses, sleep behavior or OEM interfaces.

1. Install the signed APK. Check the home map, offline departure times, Android Back and settings. Plan a route by address and start live guidance. Verify that the selected tram, walking legs and deadline survive screen locking.
2. Start the M2 from Waterloo to Fontaine. Allow precise location, activity recognition and notifications. Walk to a station entrance, board and lock the phone. Check promotion and Samsung Now Bar settings, the fallback notification, and voice if enabled. Verify the source label around Leernes, the warning near Paradis and the exit at Fontaine.
3. Deny optional permissions, disable location, test stale data and change to a later train. Check manual boarding, corrections, transfer and final-walk transitions. Stop from the notification and check the location indicator clears.
4. Check portrait, landscape, large type, system insets, Android Back and a device without Google Play services.
5. On a signed build with an available update, test cancellation, retry, closing the sheet, denying and allowing installation, and cancelling at Android’s confirmation. Install a higher signed version over the old build and confirm preferences survive.
