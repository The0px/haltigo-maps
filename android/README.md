# Haltigo Maps Android · Public beta

The launcher is a native Kotlin app for Android 9 and later targeting Android 16. The home map, stops and lines, journey planning, date and time, directions, live vehicle, notifications, settings and updates use Jetpack Compose and Material 3 Expressive. The transport data comes from Haltigo's HTTPS server. No user account is needed.

`HaltigoMobile.kt` handles startup, edge-to-edge insets and the app theme. `NativeSheet.kt` uses a map sheet in portrait and a side panel on wide screens. `NativeDashboard.kt` owns the current page and cancels outstanding requests when their selection changes. `AndroidMap.kt` hosts Google Maps. `VehicleLayer.kt` draws articulated 3D vehicles in a transparent TextureView above the native map. Both clients read the same generated mesh data from `mobile/fleet.ts`. If 3D fails or is turned off, leave the labels interactive.

`PassengerWindow.kt` maps the current window and the separating or half-open fold reported by Jetpack WindowManager to usable rectangles. `PassengerGuide.kt` shares controls with the planner and keeps the practice state local. Verify the three appearance choices with the device in the opposite theme. Check an arrival time after folding in both axes, including with the keyboard open. Switch the display density with the line picker open and verify the selection and camera stay in place while map labels resize. On a 320 dp square window, verify that the map opens the full planner and that every date remains selectable. A small test window exercises the layout only. The device controls whether apps can open on its cover screen.

The optional **Paramètres → Visite 3D** opens the non-exported `ImmersiveActivity` for the detailed Charleroi experience. Only this activity needs the locally packaged Vite frontend. Its offline assets include the footpath graph, tram timetable, venue index, tunnels and local scenery. Keep the main-frame and origin checks in `Frontend.kt`. The normal `ACCESS_NETWORK_STATE` permission lets that view distinguish a validated connection from captive Wi-Fi.

## Updating from MyTEC

Open the signed [Haltigo Maps beta](https://github.com/The0px/haltigo-maps/releases) once on top of the installed app. Keep the application ID `com.nxtaigen.mytec`, signing certificate and monotonic version codes. The 0.1.7 downloader rejects the extra redirect GitHub adds after a repository rename. Version 0.2.0 and later use the new release path. The legacy immersive view can transfer allowlisted local WebView preferences across origins. Native preferences and favorites have separate device storage. Do not promise that preferences from the previous web interface carry over.

## National transport

The native home screen uses `NativeSearch.kt`, `NativeItinerary.kt` and `NativeGuidance.kt`. The four larger timetables are indexed on the server. An explicit favorite can keep one day of planned departures on the device. Open a course to see the route, stop sequence and available updates. A finished leg offers the next one in the same journey. Each new tracking session needs the rider's action.

`NativeTransit.kt` requests the public `/api/transit` contract through `Repository.kt`. The optional immersive view has its own allowlist. The app accepts an operator, a published trip reference, a Brussels date and the intended stop range from the UI. `Transit.kt` checks the schedule and sequence against the server response before starting the foreground service. The service refreshes only the changes for that trip and uses phone sensors locally. Never accept arbitrary endpoint URLs or replacement geometry from a bridge message. Distinguish a recent TEC position from a timetable estimate. Missing or stale data must not turn into a live fix.

### Using the map

Use the bottom bar to switch between the map, departures, favourites and transport filters. On small landscape screens the search field and results appear next to each other above the keyboard. Pull the sheet up to read the whole list. The drag handle changes its height independently of scrolling the list. Tap the compass to follow your direction, then tap it again for north. A recent course takes precedence over the orientation of a phone in a pocket. The map eases short position changes locally. Boarding and stop announcements still use the original readings.

The live TEC map requires a vehicle report less than 36 seconds old. A repeated point without a confirmed stop expires even if its timestamp keeps changing. Scheduled departures and explicit previews stay available. A shared label opens a choice of vehicles at the same place. Zoom in to separate them when there is space.

The first visit includes a short interactive tour. Reopen it from Settings. Add translated, rider-facing release notes to `mobile/riderGuide.ts` before shipping a feature. Each new edition has a stable ID. Neither a version bump nor a reinstall over an existing Android installation resets the tour.

## Languages

In **Settings → Language**, choose French, Dutch, German or English. Android 13 and later also expose the setting in system preferences. `shared/messages.ts` and `android/scripts/translations.ts` are compiled into the offline catalogue. The foreground service uses the selected language. Station names stay as published. Speech synthesis depends on an installed voice in the selected language. After an upgrade, verify the default line, an existing favorite, in-app language switching and an offline relaunch.

## Development

Use Bun, a JDK compatible with Android Gradle Plugin 9, Android SDK platform 37.1, Build Tools 36.0.0, and unzip. Set `ANDROID_HOME` and `JAVA_HOME` locally. Keep `bun` on PATH for the asset generator. The wrapper checks the distribution SHA-256. A single Gradle worker and an in-process Kotlin compiler are configured in `gradle.properties`.

Set `GOOGLE_MAPS_ANDROID_KEY` in the environment or the ignored `.cache/google-native.properties` file with mode 600. Restrict it to the Android Maps SDK, package `com.nxtaigen.mytec` and the SHA-1 fingerprint of the installed signing certificate. A debug package with the `.dev` suffix needs its own restriction and debug key. Keep the production restriction unchanged. The SDK key is visible in the APK. The Routes API key must stay on the VPS. Do not add a map ID or Street View to the standard native SDK view.

Run from the repository root.

```sh
bun install --frozen-lockfile
bun run check
bun run typecheck:mobile
(cd android && sh gradlew --no-daemon --max-workers=1 :app:testDebugUnitTest :app:lintRelease :app:assembleRelease)
```

Debug builds have a separate application ID. With no signing key the release task produces an unsigned APK. Only on the signing Mac, run `bun android/scripts/verify.ts` after assembling a release. This checks the release identity, Android permissions and bundled asset bytes, then writes a local APK and SHA-256 file under the ignored `.cache/android-release/` directory.

## Journey and privacy model

- Check all four floating navigation items by tapping and dragging. The action commits on release. Changing between M2, M3 and M4 must keep the filter controls in place, including when a request finishes late. Try a narrow cover display and an unfolded display. Verify a manual update check announces progress before the result.
- Only the map should zoom. Test a two-finger pinch on the network map, across the map/sheet boundary, on a journey form and in a time dialog. Verify that only the first gesture changes the map scale, controls stay anchored, single-finger scrolling works and Android font preferences are preserved. Repeat after rotating the display. The installed PWA uses the same gesture handling.
- The native map uses a standard SDK basemap, anonymous area queries and a separate app-controlled layer for transit lines, stops and 3D vehicles. The signed WebView can request the public site map in an isolated frame. Neither activity may expose a private credential or enable location inside a map frame.
- Walking routes are requested only for the chosen journey with budgets on both the device and the VPS. Keep detailed legs in memory, separate the initial, transfer and final walks, and never cache a Google route in starred departures. Map and timetable fixtures use public stop coordinates.
- **Paramètres → Aide entre voyageurs** arms sharing for the next eligible ride in memory. An active rider can join or leave using **Partager pour ce trajet**. Never restore this choice on app launch or automatically opt in after a transfer. `RideSharing.kt` exchanges temporary, quantized progress over HTTPS. Compatible phones may relay authenticated short-lived progress over BLE after joining online. `RideGatt.kt` handles characteristic reads, writes and subscriptions for iPhone peers. `RideBluetooth.kt` advertises the service and keeps the existing Android packet in the scan response. Keep the 13-byte fixture in sync with iOS. See the [two-phone relay check](../ios/README.md#two-phone-relay-check). `NearbyRiders.kt` counts temporary local participants including other courses. `RideSignal.kt` restricts assistance to the same run and a plausible time and section. No raw GPS positions, stable device identifiers or Bluetooth addresses go into a packet or server request. An assisted estimate cannot be rebroadcast as a measurement. Revoke permissions, disable Bluetooth and end a trip to test cleanup.

- `scripts/assets.ts` imports the shared timetable and surveyed tracks, including real station entrances and tunnel spans. Native code uses the same service calendar, the Brussels noon anchor, longitude-first coordinates and metre offsets. A newer published network is fetched via Haltigo Maps and cached in private storage. A changed route can use its published shape.
- `Frontend` serves only bundled HTML, scripts, fonts, sound and scenery at the synthetic entry path `/android` on the Haltigo Maps HTTPS origin. It allows the map tile host and the required JSON endpoints. `MyTECNative` accepts messages only from that exact main frame and visible activity. `Plan` validates the line, service date, station IDs, bounds and connection. Only a live guidance action starts the service. Viewing a station, listening to a trial or exploring a timetable never starts location tracking.
- `NavigationService` is a private location foreground service. Start it from the visible activity. It handles walking, waiting, boarding, each stop, transfers and the final walk without needing WebView to run. The service ends on user stop, confirmed arrival, lost permission or the four-hour safety limit. A forced stop or process kill requires starting the journey again. The itinerary is held in memory.
- `PhoneSensors` uses fused location, GPS and network fallback, activity recognition, step events and an accelerometer. There is no general Bluetooth scan or assumed beacon database. Missing signals reduce confidence. The matching train can help after boarding. Motion can refine a predicted stop within a short time window. A schedule or vibration alone cannot trigger automatic boarding. Estimates remain labelled, and the rider can correct the station.
- On Android 16 the ongoing navigation notification requests promotion and uses system progress styling. Samsung and other manufacturers decide which surfaces show it. Android notification settings and the per-channel choices still apply.
- Keep TEC credentials, GitHub tokens, private keys and GPS traces out of the APK. The application stores local preferences, recent places, favourites and public timetable data. The planner exchanges search and route endpoints with the public service. Sensor readings stay on the device. Background guidance uses a private, in-process Android session.
- At launch, at most once every six hours, Haltigo Maps checks `GET /api/android` for the latest version number. For a manual check, open **Paramètres** and scroll past the transfer margin to the installed version. Starting with 0.2.0, selecting **Télécharger la mise à jour** streams the APK from the official public release into this app’s private cache. No GitHub account or browser is needed for updates. First-time users and older installations need to open a [release APK](https://github.com/The0px/haltigo-maps/releases) once. Keep the existing installation to preserve preferences.

## In-app updates

- The bridge accepts commands only. Kotlin derives the file and checksum URLs from the validated version and follows only HTTPS redirects to release assets of the original repository. A separate executor keeps downloads off the live transport queue.
- The APK must match its SHA-256 file, the installed package and signing certificate, and the precise higher version announced by the server. Incomplete files stay outside the provider directory. Haltigo Maps rechecks cached APKs on launch and before installation.
- Installation waits until tracking ends. On first use, **Autoriser l’installation** opens [Android’s per-source setting](https://developer.android.com/reference/android/provider/Settings#ACTION_MANAGE_UNKNOWN_APP_SOURCES). Returning to Haltigo Maps refreshes the permission. **Installer la mise à jour** shares one read-only content URI with the system installer. Android asks for confirmation. No shared storage permission is needed.

## Public Android betas on GitHub

[Android APK](https://github.com/The0px/haltigo-maps/actions/workflows/android.yml) runs on pushes to main except documentation-only changes. Manual dispatch accepts an optional higher version. Runs are serialized. The first release is 0.1.0, then the patch increments. The numeric Android code encodes major, minor and patch in groups of three decimal places. For example, 0.1.0 is 1000 and 0.1.1 is 1001. `version.json` is the minimum for a fresh checkout. CI writes the resolved version only in its workspace. Published betas and earlier releases share one version sequence. The workflow marks new builds as GitHub pre-releases. Use the Releases page to find the newest beta because GitHub’s Latest link skips pre-releases. Only the original repository ID and its main branch can run the signing workflow.

The read-only build job receives the repository secret `GOOGLE_MAPS_ANDROID_KEY`, runs the web checks, local JVM tests and Android lint. It packages an unsigned APK and compares the embedded JSON to the generated files. The release job uses a separate runner without checking out source or running Gradle. It checks the artifact digest, signs it with Android Build Tools, deletes the temporary keystore, verifies alignment and certificate, and publishes the APK and checksum under `android-vX.Y.Z`. A successful rerun of an already published revision skips publication unless a different higher version was explicitly requested.

The protected environment `mytec-android` is restricted to the main branch. Its two secrets are `MYTEC_ANDROID_KEYSTORE_B64` and `MYTEC_ANDROID_KEY_PASSWORD`. The durable local originals are in `~/.android/mytec/` on the signing Mac. Keep an encrypted backup of both files. Never regenerate the key for an ordinary update. The expected public signing certificate SHA-256 is `d0f213b56d7e68f5176c661db70059b5e6bb58816dda45b132f347df4a5368e9`.

The final job has only `id-token: write`. After publication it sends a short-lived, version-bound [GitHub OIDC assertion](https://docs.github.com/en/actions/reference/security/oidc) to Haltigo Maps. The server verifies GitHub's signature, issuer, audience, public repository visibility and ID, workflow, branch and event. Only the monotonic version number is stored on the persistent data volume. A failed announcement can be retried by re-running that job. The APK stays on GitHub.

## Verification on a physical phone

Start with the national map. Switch between FR, NL and DE. Open a favorite on a poor connection. For each of the four operators, select a current run, start tracking for a subset of its stops, lock the screen, verify the live notification and stop tracking. Check boarding confirmation, station changes, loss of data and notification language. Verify that a cancelled or expired departure cannot start a new ride.

Check the home sheet, **Itinéraire**, **Horaires** and **Filtres** in both orientations. Zoom to a neighbourhood and open a 3D vehicle. Use a future departure to test the preview without initiating tracking. Use **Transports → TEC → Métro → M2**. For the dedicated station tour use **Paramètres → Visite 3D**.

The existing JUnit 4 suites replay synthetic positions, sensor windows and public stations. `NativeMapTest` verifies perspective, dwell and articulation, routing, foot links and rolling usage limits. The signal tests exercise stale packets and course identity. Use the Gradle XML suite results under `app/build/test-results/testDebugUnitTest` and keep device results separate. They do not verify device permissions, real GPS accuracy, actual Google Play services responses, sleep behavior or OEM interfaces.

1. Install the signed APK. Check the home map, offline departure times, Android Back and settings. Plan a route by address and start live guidance. Verify that the selected tram, walking legs and deadline survive screen locking.
2. Start the M2 from Waterloo to Fontaine. Allow precise location, activity recognition and notifications. Walk to a station entrance, board and lock the phone. Check promotion and Samsung Now Bar settings, the fallback notification, and voice if enabled. Verify the source label around Leernes, the warning near Paradis and the exit at Fontaine.
3. Deny optional permissions, disable location, test stale data and change to a later train. Check manual boarding, corrections, transfer and final-walk transitions. Stop from the notification and check the location indicator clears.
4. Check portrait, landscape, large type, system insets, Android Back and a device without Google Play services.
5. On a signed build with an available update, test cancellation, retry, closing the sheet, denying and allowing installation, and cancelling at Android’s confirmation. Install a higher signed version over the old build and confirm preferences survive.
