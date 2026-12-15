import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

type Step = { id?: string; uses?: string; run?: string; with?: Record<string, string | boolean> }
type Job = { if: string; permissions: Record<string, string>; steps: Step[]; environment?: string }
const readFile = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const workflow = Bun.YAML.parse(readFile('../.github/workflows/ios.yml')) as {
  on: { push: { branches: string[]; paths: string[] } }
  permissions: Record<string, string>
  jobs: Record<string, Job>
}
const { build } = workflow.jobs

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
