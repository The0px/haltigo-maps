# Haltigo Maps for iPhone and iPad · Private TestFlight beta

Haltigo uses SwiftUI and Liquid Glass on iOS 26 and later. The standard Google Maps SDK displays the base map. `HaltigoMap.swift` controls the camera, route geometry and labels. `Fleet.swift` uses Metal to draw the same articulated vehicles as Android. There is no embedded website. The main bundle identifier is `app.haltigo.maps`. Its Live Activity extension is `app.haltigo.maps.JourneyLive`.

The map header and controls use grouped glass. Timetables and forms use opaque system surfaces. Check both forced appearances, the system default, Reduce Transparency and larger type. `ReadingPanes` uses the reserved division and its margins on iOS 27.1 or later. In a Duo simulator, turn the screen at 90° and open the hinge fully during a practice exercise and on the M2 itinerary. The chosen time and route should survive. On a mini, check the collapsed and expanded vehicle sheet with a two-line destination.

## Local setup

Use Bun, the iOS 26 SDK or newer and Xcode with Swift 6. The project was tested with Xcode 27.3. Xcode resolves the pinned [Maps SDK for iOS](https://github.com/googlemaps/ios-maps-sdk) through Swift Package Manager. Keep the resolved package file and the project in version control.

1. Provide the public `GOOGLE_MAPS_IOS_KEY` through the build environment or as one line in the ignored `.cache/google-native.properties` file with mode 600. Restrict it to the Maps SDK for iOS and the exact application bundle ID. Do not put an Android, website, Routes or transit service key in the iOS app.
2. Run the following from the root of the repository.

```sh
bun install --frozen-lockfile
bun run typecheck:mobile
bun ios/prepare.ts --assets-only
```

3. Open `ios/Haltigo.xcodeproj`, select **Haltigo** and choose an iOS 26+ simulator. No Apple account is needed for a simulator. For a device, put the team selection in the ignored `ios/Development.xcconfig` file using `DEVELOPMENT_TEAM = <your-team-id>`. Xcode uses it for the main app and its extension. Verify both provisioning profiles, then let Xcode sign the targets. Run on a device you control. The unsigned product from a CI check cannot be installed on a physical iPhone.

The preparation script generates the asset catalogue, maps, meshes, city list and language catalogue under `ios/Generated/`, plus the private build setting in `ios/Secrets.xcconfig`. Only the main application reads it. To change file membership, capabilities or target settings, edit `project.yml` and run `bun ios/prepare.ts` with XcodeGen installed. Commit the regenerated project and any changed property lists. Never commit generated keys, provisioning profiles or personal team settings.

## Verification

Run the web and API suite with `bun run check`. To build the complete unsigned device product and verify the app and extension use the following commands.

```sh
xcodebuild -project ios/Haltigo.xcodeproj -scheme Haltigo -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath .cache/haltigo-ios \
  -jobs 1 CODE_SIGNING_ALLOWED=NO build
bun ios/verify.ts .cache/haltigo-ios/Build/Products/Release-iphoneos/Haltigo.app
```

The [iOS build workflow](https://github.com/The0px/haltigo-maps/actions/workflows/ios.yml) runs on relevant changes to `main` and also supports **Run workflow**. Open a successful run and use its summary or **Artifacts** to download the unsigned IPA or the corresponding Xcode archive with symbols. GitHub retains both for 30 days. Check the SHA-256 printed in the summary against the download with `shasum -a 256`. To install on an iPhone, accept the internal invitation in TestFlight using the invited Apple Account. Open Haltigo Maps in TestFlight and enable automatic updates.

On a separate runner, the internal TestFlight job verifies the archive digest, bundle identifiers and version before signing. It receives credentials only from the `haltigo-testflight` environment restricted to the `main` branch. Each of the two distribution profiles must name its exact target and match the same signing certificate. Store the encrypted PKCS#12, main profile and extension profile as base64 in `IOS_DISTRIBUTION_P12`, `IOS_MAIN_PROFILE` and `IOS_ACTIVITY_PROFILE`, with the password in `IOS_DISTRIBUTION_PASSWORD`. Provide `ASC_ISSUER_ID`, `ASC_KEY_ID` and the base64-encoded App Store Connect key `ASC_UPLOAD_KEY` only to the upload step. Rotate the certificate and both profiles together before expiry. The export only allows internal testing. Never publish the signed file or private credentials as a download.

The GitHub runner explicitly assigns each processed build to **Haltigo privé · GitHub**. Keep this group internal with automatic distribution off. The automatic Xcode group does not accept manual assignments for these uploads. The runner checks the build number, release version, internal audience and sole tester. It confirms the group assignment and Apple’s `IN_BETA_TESTING` status before reporting success. On a timeout, check the group in TestFlight before starting a new build.

Keep `ASC_INTERNAL_AUDIENCE_SHA256` in the same restricted GitHub environment. It is the lowercase SHA-256 digest of the internal group ID, a colon and the sole beta tester’s ID, encoded as UTF-8 without a trailing newline. Do not use an email address. A membership change stops distribution. Verify the intended account before changing the digest.

The build job has read-only access and receives only the app-restricted Maps SDK key. It uses the workflow run number for both targets and increments a subversion on retries. `ios/archive.sh` checks the archive for private signing material before packaging the app. Do not upload a development IPA or a provisioning profile to a public artifact. The app uses system networking and CryptoKit. Reassess the encryption declaration if networking, cryptographic code or third-party SDKs change.

`HaltigoTests` checks platform identity, perspective, progress, walking deadlines, peer messages and offline handling. `HaltigoUITests` uses its own simulator profile and the local API. Start `bun start` with existing Belgian timetable indexes in `.cache/gtfs/` first. Choose a dedicated iPhone simulator with a matching installed runtime and pass its identifier as `HALTIGO_SIMULATOR`. UI tests run with `-FreshProfile` and `-LocalAPI`. These switches are for debug simulator builds only.

```sh
xcodebuild -project ios/Haltigo.xcodeproj -scheme Haltigo -configuration Debug \
  -destination "platform=iOS Simulator,id=$HALTIGO_SIMULATOR" \
  -derivedDataPath .cache/haltigo-ios -parallel-testing-enabled NO \
  -jobs 1 CODE_SIGNING_ALLOWED=NO test
```

Check the first launch, declining optional permissions, French, Dutch, German and English, Charleroi-Central to Bruxelles-Midi with an arrival deadline and M2 in Charleroi. Inspect the portrait and landscape attachments. Test the screen lock, background location, Live Activity, speech and notifications on a real device separately. A stopped service, a missed train, a tunnel and an unavailable GPS fix all need distinct visual states.

## Passenger data

- `Network.swift` sends HTTPS requests to the Haltigo API using an ephemeral session. No operator credentials are present. An area request uses the map centre. Planning and walking require endpoints. The map provider receives the displayed area.
- An explicit favorite can keep one day of planned times on the phone without live updates. Live map data, detailed walking links and motion samples stay out of that cache. The device budget stores only timestamps.
- `LocationFeed.swift` requests When In Use location. Background updates apply during guidance started by the rider. The system can suspend updates. `LiveGuide.swift` manages notifications, speech and the Live Activity. End guidance to stop the session. Keep preview separate.
- `Assistance` in `RideProgress.swift` shares a coarse progress value only after opting in for a current trip. An assisted estimate cannot confirm an arrival. After the first successful online exchange, `PassengerRelay.swift` can exchange short-lived information with nearby iPhones or a compatible Android GATT server. `RideRadio.swift` and Android's `RideTag` share a 13-byte test vector. A count may include participants on other services. An estimate from another rider never becomes a new observation.
- `LocationFeed` distinguishes a current position from an approximate or last-known map fix. The last-known marker expires after three minutes and cannot start navigation or select a departure. Verify permission denial and recovery, loss of a fix, and a return from Settings. The location UI tests use public stops on a simulator.

- The standard native basemap has no map ID or Street View. Leave paid loads disabled. Do not persist Google route endpoints, polylines or search results in the app bundle, diagnostic output or offline storage.

## Two-phone relay check

1. Use a physical iPhone and an Android phone that supports connectable BLE advertising. Join the same run with data available. Turn on **Aide entre voyageurs** separately on each. Check the permission prompts occur only for a participating ride.
2. Keep Bluetooth enabled, turn off both Wi-Fi and cellular data on the receiving phone and enter an area with weak GPS. Check for assistance from the other phone while it still has a reliable observation. Repeat with the phones swapped, then with both screens locked. iOS can delay background discovery. Compare with a connection established before locking.
3. Join different runs and try an expired sample. Neither should change the progress of the receiving rider. Switch Bluetooth off and on and check that participation can recover. Deny permission and check HTTPS still works.
4. End the ride, change vehicles and relaunch. Check that the relay stops and that sharing needs a new opt-in. The simulator tests cover the protocol and the UI, not physical BLE performance.
