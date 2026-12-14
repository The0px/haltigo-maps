# MyTEC Android

The Android app targets Android 16 and supports Android 9 and later. The signed APK packages the same Vite frontend as the public mobile website. The map, planner, walking view, cab, timetable and settings share one implementation. Kotlin handles permissions, tracking, speech during guidance, background notifications and update checks. No account is needed to use MyTEC.

The APK also contains the local street and public venue index in the signed `destinations.worker` asset. Try **Tirou → Rive Gauche**. Nearby suggestions work without an address service. The signed app also carries the public footpath graph. Test a new walking route in airplane mode, together with a station-to-station trip using the on-device timetable. House numbers and routes outside the graph require a connection. The signed WebView shares the website’s Mapbox GL JS, local map and usage controls. It renders a single map across the tram and walking views.

The normal `ACCESS_NETWORK_STATE` permission lets MyTEC tell its main WebView whether Android has validated the default connection. This works at launch and across network changes without an extra probe or a permission dialog. Test a cold start in airplane mode, then reconnect without reopening the app. A captive Wi-Fi login must leave the local plan available.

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
- The station access button opens the public `/plans.html` document in a separate WebView. It has no native message bridge, file access or phone location permission. Android Back closes it and resumes the local timetable. The selected station and optional line are validated by the main activity before loading the plan. No signing key or private map credential is bundled.
- Keep the domain-limited Mapbox display token out of the signed assets. Only the server can issue a map load or submit a walking route or search request. Check the local OSM and SPW fallback with data turned off and under exhausted quotas. The website’s service worker is unnecessary on Android because Gradle bundles the frontend, local workers and offline plan. Test the Apple map online and verify that the timetable and native guidance still work independently.

- `scripts/assets.ts` imports the shared timetable and surveyed tracks, including real station entrances and tunnel spans. Native code uses the same service calendar, the Brussels noon anchor, longitude-first coordinates and metre offsets. A newer published network is fetched via MyTEC and cached in private storage. A changed route can use its published shape.
- `Frontend` serves only bundled HTML, scripts, fonts, sound and scenery at the synthetic entry path `/android` on the MyTEC HTTPS origin. It allows the map tile host and the required JSON endpoints. `MyTECNative` accepts messages only from that exact main frame and visible activity. `Plan` validates the line, service date, station IDs, bounds and connection. Only a live guidance action starts the service. Viewing a cab, listening to a trial or exploring a timetable never starts location tracking.
- `NavigationService` is a private location foreground service. Start it from the visible activity. It handles walking, waiting, boarding, each stop, transfers and the final walk without needing WebView to run. The service ends on user stop, confirmed arrival, lost permission or the four-hour safety limit. A forced stop or process kill requires starting the journey again. The itinerary is held in memory.
- `PhoneSensors` uses fused location, GPS and network fallback, activity recognition, step events and an accelerometer. There is no general Bluetooth scan or assumed beacon database. Missing signals reduce confidence. The matching train can help after boarding. Motion can refine a predicted stop within a short time window. A schedule or vibration alone cannot trigger automatic boarding. Estimates remain labelled, and the rider can correct the station.
- On Android 16 the ongoing navigation notification requests promotion and uses system progress styling. `Paramètres → À bord` checks both eligibility and actual promotion. Samsung and other manufacturers decide which surfaces show it. Android notification settings and the per-channel choices still apply.
- Keep TEC credentials, GitHub tokens, private keys and GPS traces out of the APK. The application stores local preferences, recent places, favourites and public timetable data. The planner exchanges search and route endpoints with the public service. Sensor readings stay on the device. Background guidance uses a private, in-process Android session.
- At launch, at most once every six hours, MyTEC checks `GET /api/android` for the latest version number. A manual check is available under **Paramètres → Trajets → MyTEC Android**. The update link is constructed from a validated numeric version and a fixed private GitHub repository. The system browser handles downloads and GitHub sign-in.

## Private GitHub releases

[Android APK](https://github.com/The0px/mytec/actions/workflows/android.yml) runs on pushes to main except documentation-only changes. Manual dispatch accepts an optional higher version. Runs are serialized. The first release is 0.1.0, then the patch increments. The numeric Android code encodes major, minor and patch in groups of three decimal places. For example, 0.1.0 is 1000 and 0.1.1 is 1001. `version.json` is the minimum for a fresh checkout. CI writes the resolved version only in its workspace. The private releases are the published version history.

The read-only build job runs the web checks, local JVM tests and Android lint. It packages an unsigned APK and compares the embedded JSON to the generated files. The release job uses a separate runner without checking out source or running Gradle. It checks the artifact digest, signs it with Android Build Tools, deletes the temporary keystore, verifies alignment and certificate, and publishes the APK and checksum under `android-vX.Y.Z`. A successful rerun of an already published revision skips publication unless a different higher version was explicitly requested.

The private environment `mytec-android` is restricted to the main branch. Its two secrets are `MYTEC_ANDROID_KEYSTORE_B64` and `MYTEC_ANDROID_KEY_PASSWORD`. The durable local originals are in `~/.android/mytec/` on the signing Mac. Keep an encrypted backup of both files. Never regenerate the key for an ordinary update. The expected public signing certificate SHA-256 is `d0f213b56d7e68f5176c661db70059b5e6bb58816dda45b132f347df4a5368e9`.

The final job has only `id-token: write`. After publication it sends a short-lived, version-bound [GitHub OIDC assertion](https://docs.github.com/en/actions/reference/security/oidc) to MyTEC. The server verifies GitHub's signature, issuer, audience, private repository ID, workflow, branch and event. Only the monotonic version number is stored on the persistent data volume. A failed announcement can be retried by re-running that job. The APK stays on GitHub.

## Verification on a physical phone

The JUnit suites replay synthetic positions, sensor windows and public stations. They do not verify device permissions, real GPS accuracy, actual Google Play services responses, sleep behavior or OEM interfaces.

1. Install the signed APK. Check the home map, offline departure times, Android Back and settings. Plan a route by address and start live guidance. Verify that the selected tram, walking legs and deadline survive screen locking.
2. Start the M2 from Waterloo to Fontaine. Allow precise location, activity recognition and notifications. Walk to a station entrance, board and lock the phone. Check promotion and Samsung Now Bar settings, the fallback notification, and voice if enabled. Verify the source label around Leernes, the warning near Paradis and the exit at Fontaine.
3. Deny optional permissions, disable location, test stale data and change to a later train. Check manual boarding, corrections, transfer and final-walk transitions. Stop from the notification and check the location indicator clears.
4. Check portrait, landscape, large type, system insets, Android Back and a device without Google Play services. Install a higher signed version over the old build and confirm preferences survive.
