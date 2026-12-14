# MyTEC Android

The Kotlin client targets Android 16 and supports Android 9 and later. The home screen, schedule, line search, deadline planning, route diagram, active guidance, voice, notifications and settings use native Android APIs. **Carte 3D** reuses the private MyTEC website for the address planner, the full network map and the cab and walking views. Connect there to use the protected live feeds.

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

- `scripts/assets.ts` imports the shared timetable and surveyed tracks, including real station entrances and tunnel spans. Native code uses the same service calendar, the Brussels noon anchor, longitude-first coordinates and metre offsets. A newer published network is fetched via MyTEC and cached in private storage. A changed route can use its published shape.
- `PrivateMap` accepts a route only from the main frame of the exact HTTPS origin. It uses an origin-scoped AndroidX web message listener. `Plan` validates the line, service date, station IDs, bounds and connection. The rider must confirm in the visible activity. The web session stays behind Cloudflare Access. Only the MyTEC authorization cookie travels to the same host's API, without following redirects.
- `NavigationService` is a private location foreground service. Start it from the visible activity. It handles walking, waiting, boarding, each stop, transfers and the final walk without needing WebView to run. The service ends on user stop, confirmed arrival, lost permission or the four-hour safety limit. A forced stop or process kill requires starting the journey again. The itinerary is held in memory.
- `PhoneSensors` uses fused location, GPS and network fallback, activity recognition, step events and an accelerometer. There is no general Bluetooth scan or assumed beacon database. Missing signals reduce confidence. The matching train can help after boarding. Motion can refine a predicted stop within a short time window. A schedule or vibration alone cannot trigger automatic boarding. Estimates remain labelled, and the rider can correct the station.
- On Android 16 the ongoing navigation notification requests promotion and uses system progress styling. `Réglages` checks both eligibility and actual promotion. Samsung and other manufacturers decide which surfaces show it. Android notification settings and the per-channel choices still apply.
- No TEC credential, GitHub token, private signing key or GPS trace belongs in an APK. Only preferences, public schedule data and browser session data persist. The web planner still exchanges the addresses and endpoints needed for routing with the private server. Native stop notifications are generated on the device. Voice uses an installed French offline voice.
- The daily release check follows the private repository's latest-release redirect in a separate script-free WebView using GitHub's existing login session. Kotlin accepts only strict numeric tags under this repository. Downloads open in the user's browser. A private-repository 404 can mean a missing GitHub session.

## Private GitHub releases

[Android APK](https://github.com/The0px/mytec/actions/workflows/android.yml) runs on pushes to main except documentation-only changes. Manual dispatch accepts an optional higher version. Runs are serialized. The first release is 0.1.0, then the patch increments. The numeric Android code encodes major, minor and patch in groups of three decimal places. For example, 0.1.0 is 1000 and 0.1.1 is 1001. `version.json` is the minimum for a fresh checkout. CI writes the resolved version only in its workspace. The private releases are the published version history.

The read-only build job runs the web checks, local JVM tests and Android lint. It packages an unsigned APK and compares the embedded JSON to the generated files. The release job uses a separate runner without checking out source or running Gradle. It checks the artifact digest, signs it with Android Build Tools, deletes the temporary keystore, verifies alignment and certificate, and publishes the APK and checksum under `android-vX.Y.Z`. A successful rerun of an already published revision skips publication unless a different higher version was explicitly requested.

The private environment `mytec-android` is restricted to the main branch. Its two secrets are `MYTEC_ANDROID_KEYSTORE_B64` and `MYTEC_ANDROID_KEY_PASSWORD`. The durable local originals are in `~/.android/mytec/` on the signing Mac. Keep an encrypted backup of both files. Never regenerate the key for an ordinary update. The expected public signing certificate SHA-256 is `d0f213b56d7e68f5176c661db70059b5e6bb58816dda45b132f347df4a5368e9`.

## Verification on a physical phone

The JUnit suites replay synthetic positions, sensor windows and public stations. They do not verify device permissions, real GPS accuracy, actual Google Play services responses, sleep behavior or OEM interfaces.

1. Install the signed APK. Check the offline line choices and departure times. In Carte 3D sign in to the private site, plan a route by address and select Suivi Android. Check that the selected tram, walking legs and deadline survive the handoff.
2. Start the M2 from Waterloo to Fontaine. Allow precise location, activity recognition and notifications. Walk to a station entrance, board and lock the phone. Check promotion and Samsung Now Bar settings, the fallback notification, and voice if enabled. Verify the source label around Leernes, the warning near Paradis and the exit at Fontaine.
3. Deny optional permissions, disable location, test stale data and change to a later train. Check manual boarding, corrections, transfer and final-walk transitions. Stop from the notification and check the location indicator clears.
4. Check portrait, landscape, large type, system insets, Android Back and a device without Google Play services. Install a higher signed version over the old build and confirm preferences survive.
