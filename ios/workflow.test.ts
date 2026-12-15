import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

type Step = { id?: string; uses?: string; run?: string; with?: Record<string, string | boolean> }
type Job = {
  needs?: string
  if: string
  permissions: Record<string, string>
  steps: Step[]
  environment?: string
}
const readFile = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const workflow = Bun.YAML.parse(readFile('../.github/workflows/ios.yml')) as {
  on: { push: { branches: string[]; paths: string[] } }
  permissions: Record<string, string>
  jobs: Record<string, Job>
}
const { build, testflight } = workflow.jobs

test('iOS device archives build automatically for trusted main changes and by request', () => {
  expect(Object.keys(workflow.on).sort()).toEqual(['push', 'workflow_dispatch'])
  expect(workflow.on.push.branches).toEqual(['main'])
  expect(workflow.on.push.paths).toEqual(
    expect.arrayContaining(['ios/**', 'mobile/**', 'shared/**', '!**.md']),
  )
  expect(workflow.permissions).toEqual({})
  for (const job of Object.values(workflow.jobs)) {
    const clauses = job.if.split(' && ')
    expect(clauses).toContain("github.repository == 'The0px/haltigo-maps'")
    expect(clauses).toContain("github.repository_id == '1494289446'")
    expect(clauses).toContain("github.ref == 'refs/heads/main'")
    expect(clauses).toContain('github.event.repository.private == false')
    for (const step of job.steps) if (step.uses) expect(step.uses).toMatch(/@[0-9a-f]{40}$/)
  }
})

test('the public build cannot sign and publishes only two checked files', () => {
  expect(build.permissions).toEqual({ contents: 'read' })
  expect(build.environment).toBeUndefined()
  const key = '${{ secrets.GOOGLE_MAPS_IOS_KEY }}'
  expect(JSON.stringify(build)).toContain(key)
  expect(JSON.stringify(build).replace(key, '')).not.toMatch(/\bsecrets\b/)
  const uploads = build.steps.filter((s) => s.uses?.startsWith('actions/upload-artifact@'))
  expect(uploads.map((s) => s.with?.path)).toEqual([
    '${{ steps.package.outputs.ipa }}',
    '${{ steps.package.outputs.archive }}',
  ])
  for (const s of uploads) {
    expect(s.with?.archive).toBe(false)
    expect(s.with?.['if-no-files-found']).toBe('error')
  }
  const commands = readFile('archive.sh')
  expect(commands).toContain('CODE_SIGNING_ALLOWED=NO')
  expect(commands.indexOf('bun ios/verify.ts')).toBeGreaterThan(0)
  expect(commands.indexOf('bun ios/verify.ts')).toBeLessThan(commands.indexOf('ditto -c'))
  expect(commands).toContain('CURRENT_PROJECT_VERSION="$build"')
  expect(commands).not.toContain('allowProvisioningUpdates')
})

test('internal TestFlight signs only the archive from the same trusted run', () => {
  expect(testflight.needs).toBe('build')
  expect(testflight.environment).toBe('haltigo-testflight')
  expect(testflight.permissions).toEqual({ actions: 'read' })
  const actions = testflight.steps.filter((step) => step.uses)
  expect(actions).toHaveLength(1)
  expect(actions[0].uses).toStartWith('actions/download-artifact@')
  expect(actions[0].with?.['artifact-ids']).toBe('${{ needs.build.outputs.archive-id }}')
  expect(actions[0].with?.['skip-decompress']).toBe(true)
  expect(actions[0].with?.['digest-mismatch']).toBe('error')
  const [, verify, sign, send] = testflight.steps
  expect(JSON.stringify(verify)).toContain('needs.build.outputs.archive-sha')
  expect(verify.run).toContain('shasum -a 256 -c -')
  expect(verify.run).toContain('app.haltigo.maps.JourneyLive')
  expect(JSON.stringify(sign)).not.toContain('secrets.ASC_')
  expect(JSON.stringify(send)).not.toContain('secrets.IOS_')
  expect(sign.run).toContain('testFlightInternalTestingOnly=True')
  expect(sign.run).toContain('manageAppVersionAndBuildNumber=False')
  expect(sign.run).toContain('codesign --verify --strict --deep')
  expect(sign.run).not.toContain('allowProvisioningUpdates')
  expect(send.run).toContain('altool --upload-package export/Haltigo.ipa --wait')
  for (const step of testflight.steps) {
    if (!step.run) continue
    const checked = Bun.spawnSync(['bash', '-n', '-c', step.run])
    expect(checked.stderr.toString()).toBe('')
    expect(checked.exitCode).toBe(0)
  }
})

test('both targets receive the workflow build number and the project stays reproducible', () => {
  const yaml = Bun.YAML.parse(readFile('project.yml')) as {
    targets: Record<string, { info: { properties: Record<string, unknown> } }>
  }
  for (const target of ['Haltigo', 'JourneyLive']) {
    expect(yaml.targets[target].info.properties.CFBundleVersion).toBe('$(CURRENT_PROJECT_VERSION)')
    expect(readFile(target + '/Info.plist')).toContain('$(CURRENT_PROJECT_VERSION)')
  }
  expect(yaml.targets.Haltigo.info.properties.ITSAppUsesNonExemptEncryption).toBe(false)
  expect(readFile('Haltigo/Info.plist')).toMatch(/ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/)
})
