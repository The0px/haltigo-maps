# Working on Haltigo Maps

Haltigo Maps serves Belgian public transport on the public web, Android and iOS. The national map covers SNCB/NMBS, TEC, STIB/MIVB and De Lijn. The Charleroi light rail view retains the detailed walking, metro and station views. Keep rider-facing text, voice guidance and notifications available in Belgian French, Dutch, German and English. Use `shared/messages.ts` for the shared labels and `android/scripts/translations.ts` for additional native labels. Use an operator's official translation when provided. Keep counters, diagnostics and implementation details out of passenger screens. Write Git commit messages and pull requests in English without assistant attribution.

## Run and verify

Use Bun from the repository root. The timetable importer also needs `unzip`. The bundled data is enough for the test suite.

| Command                                 | Purpose                                                                                 |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `bun install --frozen-lockfile`         | Install the versions recorded in `bun.lock`.                                            |
| `bun run dev`                           | Start Vite at `http://127.0.0.1:5173/` with the Bun API proxied under `/api`.           |
| `bun start`                             | Build and serve the app locally at `http://127.0.0.1:4173/`.                            |
| `bun test tests/footNavigation.test.ts` | Run one focused suite. Replace the path for other features.                             |
| `bun run check`                         | Run strict TypeScript checks, all tests and the production build. Docker runs this too. |

Reuse a running dev server when possible. Check `git status -sb` before editing, preserve unrelated work and review the diff before committing. Format the files you touched with `bun run prettier --write <paths>`. Run `git diff --check` and use `bun run check` to validate code changes.

## Shared mobile clients

Use `bun run typecheck:mobile` after changes to `mobile/` or the asset scripts. The iOS and Android clients consume the same `native: true` contract in `server/transit/mobile.ts`. Preserve the existing IDs and response shapes for installed versions. Only the server interprets feed changes, computes alignment, marks matched tunnel spans and chooses model families. The native map projects the resulting geography into its current camera. Keep the primary dashboard and navigation native on both platforms.

Read [ios/README.md](ios/README.md) for the iOS 26+ project, simulator tests, ActivityKit extension and signing. Regenerate project membership with `bun ios/prepare.ts` after adding Swift files. Verify Release using `bun ios/verify.ts` on the built application. No automatic distribution to Apple. Local Google Maps SDK configuration belongs only in the ignored `.cache/google-native.properties`. Use a separate public key restricted to each app. Never reuse a web or server key for a mobile SDK.

## Native Android

Read [android/README.md](android/README.md) for the build, sensor model and signing process. From `android/`, run `sh gradlew :app:testDebugUnitTest :app:lintRelease :app:assembleRelease` with a single worker. Use local JVM tests for deterministic routes. Report physical-device coverage separately. Keep the notification service independent of WebView. Preserve the exact origin and main-frame checks on the itinerary handoff. The launcher uses `HaltigoMobile.kt`, `NativeDashboard.kt` and `AndroidMap.kt` with Jetpack Compose and Material 3. Check signed assets, back gestures, notifications, window sizes and physical insets. Only the optional immersive Charleroi activity uses the bundled frontend. Keep its controls in `client/components/AndroidControls.tsx` and message protocol in `client/android.ts` and `Frontend.kt`.

The official Android workflow publishes a signed APK on pushes to `main` except documentation-only changes. Its signing environment is restricted to that branch. Keep the release key and password out of the repository, build output, messages and logs. Preserve the signing certificate across updates. The in-app updater reads public APKs from the official GitHub releases. Keep downloads native, validate the checksum, package, version and signer, and require Android user confirmation. No app-store submission or VPS hosting of APK files.

## Where to make changes

| Concern                    | Starting points                                                                                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| National network           | `client/transit/` handles the planner, departures, map and ride controls. Reuse `HomeControls`, `MapDock`, `RouteFields` and `BoardCard` on both views. `shared/transit.ts` defines the typed API and service progress.                                                         |
| National schedules         | `server/transit/import.ts` builds one SQLite file per operator. The worker in `server/transit/worker.ts` handles schedule reads, search, realtime updates, geometry and routing. The planner supports forward and arrive-by searches.                                           |
| Screens and state          | `client/App.tsx` coordinates planning, walking and riding. Reuse `client/components/Modal.tsx`, `client/components/MobileSheet.tsx` and the existing input components.                                                                                                          |
| Routes and arrival times   | `client/routing.ts` combines walking legs and tram options. `shared/journey.ts` handles connections and deadlines. `shared/metro.ts` builds the timetable.                                                                                                                      |
| Walking                    | `server/places.ts` uses Google Routes for eligible walking legs, the graph in `shared/foot.ts` for nearby stations and offline navigation and OSRM as a fallback. `shared/walking.ts` measures progress. `client/walk/` renders the street view, plan, controls and voice cues. |
| Map and first-person views | `client/map/` shares tram layers and articulated trams across `client/google/` and the MapLibre fallback. `client/cab/` keeps track and station geometry. `client/city/` shares geometry and landmarks. The walking view uses `client/city/viewport.ts` and `client/render.ts`. |
| Live data                  | `server/import.ts` handles GTFS schedules. `server/live.ts` normalizes real-time feeds. `server/bmc.ts` and `server/quota.ts` account for provider requests. `client/data.ts` manages client polling and offline state.                                                         |
| Ride tracking and alerts   | `shared/tracking.ts`, `client/hybrid.ts` and `client/rideSensors.ts` track a ride. `server/push.ts` and `server/stopAlerts.ts` drive remote alerts. `client/public/alerts.js` is the service worker.                                                                            |

Keep shared calculations in `shared/` and reusable UI in `client/components/`. Keep scripts in modules and event handling in React. Use the existing strict TypeScript settings and Prettier configuration. Use the `find-docs` skill for library, framework, SDK, API and CLI documentation.

## Invariants worth testing

- **Time and routing.** Use `shared/time.ts` for Europe/Brussels service dates and Unix seconds. Browser animation clocks use milliseconds. An arrival deadline covers the final walk. Preserve the selected line, boarding station, walking pace and transfer margin when recalculating.
- **Coordinates.** A `Coord` is `[longitude, latitude]`. Distances are in metres. Convert to local east, up and south axes with `client/city/space.ts`. Keep the surface entrances in `shared/stationAccess.ts` and `client/city/access.ts` separate from boarding coordinates. A walk can reach a door before it reaches the underground platform.
- **Guidance.** Use the same path and metre offsets for the camera, turn prompts, voice and remaining time. Preview works without location permission. During live walking, pause on stale or inaccurate fixes. Clean up geolocation, speech, sensors and wake locks when the corresponding mode ends.
- **Walking compass.** `client/walk/compass.ts` converts absolute sensor readings to degrees clockwise from north. Phone rotation changes the view and the direction cue only. Preserve the route-facing fallback, the north-up overview and the manual preview toggle. Keep raw readings on the device.
- **Data quality.** Preserve provider timestamps through unchanged responses. Keep measured, estimated and simulated positions distinguishable. Share server fetches across tabs and remote alerts. Route provider requests through the quota ledger.
- **Rendering.** Reuse the on-demand frame loop, release GPU resources and handle context loss. Keep the plan usable when 3D fails. Check small portrait and landscape screens, safe areas, the Android Back gesture and reduced motion.

## Quick regression routes

Test the national network using public stops. On a new local install `HALTIGO_REFRESH=1 bun start` downloads all four feeds and spends provider quota. Reuse existing indexes in `.cache/gtfs/` when available. `bun test tests/transit.test.ts tests/encoding.test.ts` uses temporary fixtures without the network.

- Try a train from Charleroi-Central to Bruxelles-Midi, a bus to Charleroi Airport, a tram at Gent Sint-Pietersstation and a metro at Arts-Loi. Check French, Dutch, German and English, including alerts with missing translations.
- For a weekday arrival, try Waterloo in Charleroi to Arts-Loi via train. Check every transfer and the final walk. Star a departure stop, disconnect and verify that only published times are offered. Check a cancelled service and an outdated estimate.
- On first launch, try French, Dutch, German and English, choose a region, skip permissions, and verify that the map reopens in the selected city. Keep the introduction out of a resumed Android ride.
- In **Transports**, select **TEC → Métro → M2**. Verify that both endpoints and the arrival deadline survive the switch. Return with **Tout afficher** on the home screen.
- Keep the map and all on-board tracking on the same dwell and stop sequence in `shared/passage.ts`. Preserve the original operator timestamps. Check Sambre at the same scheduled minute as Gare Centrale, an underground STIB stop, De Lijn tram 8 in Antwerp and a Brussels train. Only matched portions of a route can trigger tunnel mode. Check a reversal and a cross-border trip with `bun test tests/railApproach.test.ts tests/serviceCab.test.ts tests/passage.test.ts`. Local and national favorites must agree.
- Run `bun test tests/fleet.test.ts` when changing the models. Check a curve, a stop and both termini. `shared/railSurvey.ts` supplies both Charleroi views. `client/map/fleetLayer.ts` uses one cropped renderer for the national map. Keep fleet geometry lazy. Preview time must stay distinct from live tracking and never start notifications.

1. Choose **Palais → Waterloo** and **Tout à pied**. Step through the first turn, switch to the plan and back, then seek to the entrance. Reverse the route and check the arrival at Palais. Use simulated positions for permission loss, rerouting and arrival.
2. Choose **Waterloo → Fontaine** on **M2**. Check boarding, intermediate stops, arrival and the transition out of the ride. Use a service day covered by the fixture in `tests/network.ts` for deterministic tests.
3. For an address-to-address journey, set **Arrivée** and check both walking legs. Verify that a missed tram updates the available options without erasing an active walk.

4. With **M2** selected, open **Stations 3D** at **Waterloo**, step toward **Palais** and open the schedule. On **Plan d’accès**, check the entrance pins and the same line’s departures. Test that departures remain available when the Google map is unavailable.

Use the built-in browser for Codex UI checks. Report which checks used a simulated location or viewport and which ran on a physical device.

## Data, privacy and releases

- Use `server/googleMaps.ts` for Routes and the isolated web map and Places UI Kit. Keep the web key restricted to the configured origins and the server key to Routes and the VPS. Do not mix Google routes with a third-party basemap. Preserve the rolling device and server budgets in `shared/mapBudget.ts`, the existing private SQLite ledger, the local map fallback, Google Cloud quotas and the zero paid-load settings on both mobile SDKs. Budget alerts do not cap charges.
- Keep radio and server assistance opt-in for one active ride. Allow only short-lived quantized progress and temporary identifiers. Never use peer progress to confirm boarding, leaving or the actual time a vehicle departs. Never relay an estimate back into the service. Test the same and a different service, stale data and shutdown.
- Match numbered station tracks using `server/transit/stationWays.ts` and the platform identifier. Do not infer platform side from train direction or snap an isolated GPS report to a parallel lane. Run `bun test tests/stationWays.test.ts tests/transit.test.ts` for track or timing changes.
- Use `server/encoding.ts` for text compression, preserve `Vary: Accept-Encoding` and test identity as well as gzip. Keep public assets and dynamic requests separate. Never cache national requests in the service worker. Explicitly starred stops can retain up to 32 scheduled departures for one day without live data.
- Keep the service worker allowlist in sync with Vite. Only the public app shell, anonymous timetable, public footpath graph and local scenery belong in the offline cache. Test a warm offline reload, reconnection, a failed install and a newer timetable. Keep requests for live data, user locations, provider tiles, credentials, searches and walking legs out of the cache.
- Confirm the stop sequence against the platform ID before using it as a tie-breaker in web and native train tracking.

- Keep `BMC_API_KEY` server-side in the ignored `.env.local` or private Dokploy environment. Keep keys, tokens, push subscriptions, personal addresses and GPS traces out of logs, fixtures, Git, browser bundles and container images. Use public stations for examples.
- Preserve `.cache/` and the `mytec-data` volume across restarts. They contain cached schedules, quota history and private push state. `bun run refresh` contacts LETEC and consumes quota. For intentional map regeneration, follow the ordered extraction steps and attribution notes in [README.md](./README.md).
- Use `gh` for GitHub operations and Git for local changes and pushes. The public repository uses `main`. For an authorized release, deploy the `haltigo-maps` application (Compose service `mytec`) manually in Dokploy under `perso` → `production`. Verify the deployed revision, build checks and container health.
- Traefik routes HTTPS to internal port `4173` on the VPS. The deployment uses a proxied DNS record without a tunnel. Haltigo Maps intentionally opens without sign-in on the web and in both apps. Preserve exact hostname checks, same-origin API checks, bounded POST budgets and the loopback-only health probe. Verify anonymous requests return the app and public JSON directly. The version announcement endpoint alone requires a version-bound GitHub Actions identity from the release workflow on `main`.
- Use the `cf` CLI for Cloudflare operations unless the project has a `wrangler.jsonc` or `wrangler.toml` configuration.
