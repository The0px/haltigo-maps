// This encoding leaves room for 1,000 patch and 1,000 minor versions per major.
export function androidVersion(version: string) {
  if (!/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(version))
    throw Error('Expected a numeric major.minor.patch version')
  const [major, minor, patch] = version.split('.').map(Number)
  const code = major * 1000000 + minor * 1000 + patch
  if (code <= 0 || code > 2100000000) throw Error('Android versionCode is outside the installable range')
  return { version, code }
}
