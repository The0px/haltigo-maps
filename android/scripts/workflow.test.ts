import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

type Job = {
  if: string
  permissions: Record<string, string>
  environment?: string
  steps: { uses?: string; run?: string }[]
}

const yaml = readFileSync(new URL('../../.github/workflows/android.yml', import.meta.url), 'utf8')
const workflow = Bun.YAML.parse(yaml) as {
  on: { push: { branches: string[] } }
  permissions: Record<string, string>
  jobs: Record<string, Job>
}

test('the public release workflow never runs on incoming pull requests or forks', () => {
  expect(Object.keys(workflow.on).sort()).toEqual(['push', 'workflow_dispatch'])
  expect(workflow.on.push.branches).toEqual(['main'])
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

test('only the isolated signer has access to the release environment', () => {
  const { build, release, announce } = workflow.jobs
  expect(build.permissions).toEqual({ contents: 'read' })
  expect(release.permissions).toEqual({ contents: 'write' })
  expect(announce.permissions).toEqual({ 'id-token': 'write' })
  expect(build.environment).toBeUndefined()
  expect(announce.environment).toBeUndefined()
  expect(release.environment).toBe('mytec-android')
  expect(JSON.stringify([build, announce])).not.toContain('secrets.')
  expect(JSON.stringify(release)).not.toMatch(/actions\/checkout|gradlew/)
  const commands = release.steps.map((s) => s.run ?? '').join('\n')
  expect(commands).toContain('android.permission.REQUEST_INSTALL_PACKAGES')
  expect(commands).toContain('sha256sum "$apk" > "$apk.sha256"')
  expect(commands).toContain('gh release create "$tag" "$apk" "$apk.sha256"')
})
