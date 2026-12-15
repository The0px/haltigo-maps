#!/bin/bash
# Keep the unsigned download and the Xcode archive on exactly the same build.
set -euo pipefail
umask 077

out=${1:?Pass an empty output directory}
number=${GITHUB_RUN_NUMBER:?Missing workflow run number}
attempt=${GITHUB_RUN_ATTEMPT:?Missing workflow run attempt}
[[ $number =~ ^[1-9][0-9]{0,3}$ && $attempt =~ ^[1-9][0-9]?$ ]]
build="$number"
if ((attempt > 1)); then build="$number.$((attempt-1))"; fi
mkdir -p "$out"
out=$(cd "$out" && pwd)
archive="$out/Haltigo.xcarchive"
app="$archive/Products/Applications/Haltigo.app"
[[ ! -e "$archive" && ! -e "$out/Payload" ]]

xcodebuild -version
xcodebuild -project ios/Haltigo.xcodeproj -scheme Haltigo -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$out/DerivedData" \
  -archivePath "$archive" -disableAutomaticPackageResolution -jobs "${HALTIGO_XCODE_JOBS:-2}" \
  CODE_SIGNING_ALLOWED=NO DEVELOPMENT_TEAM= CURRENT_PROJECT_VERSION="$build" archive
bun ios/verify.ts "$app" --unsigned "$build"
version=$(plutil -extract CFBundleShortVersionString raw "$app/Info.plist")
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
base="Haltigo-Maps-iOS-$version-$build"

# A raw IPA is convenient for developers. The archive preserves the dSYMs
# and metadata used to sign that same binary and deliver it to TestFlight.
cd "$out"
mkdir Payload
ditto --noextattr --norsrc "$app" Payload/Haltigo.app
ditto -c -k --norsrc --noextattr --keepParent Payload "$base-unsigned.ipa"
ditto -c -k --norsrc --noextattr --keepParent Haltigo.xcarchive "$base.xcarchive.zip"
unzip -tq "$base-unsigned.ipa"
unzip -tq "$base.xcarchive.zip"
for binary in Haltigo PlugIns/JourneyLive.appex/JourneyLive; do
  unzip -p "$base-unsigned.ipa" "Payload/Haltigo.app/$binary" | cmp - "$app/$binary"
done
shasum -a 256 "$base-unsigned.ipa" "$base.xcarchive.zip"
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  {
    echo "version=$version"
    echo "build=$build"
    echo "ipa=$out/$base-unsigned.ipa"
    echo "archive=$out/$base.xcarchive.zip"
  } >> "$GITHUB_OUTPUT"
fi
