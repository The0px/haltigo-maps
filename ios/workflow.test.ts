import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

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

// Exercise the exact isolated runner program. The child has no credentials, no network and an ephemeral key.
function simulateDistribution(scenario: string) {
  const script = testflight.steps[3].run
    ?.split("node --input-type=module <<'JS'\n")[1]
    ?.split('\nJS\n')[0]
  if (!script) throw Error('Missing private TestFlight assignment')
  const fixture = `
    import {generateKeyPairSync} from 'node:crypto'
    const scenario = process.env.SCENARIO
    let lookups = 0, polls = 0, posts = 0
    const readFileSync = () => generateKeyPairSync('ec', {namedCurve:'prime256v1'})
      .privateKey.export({format: 'pem', type: 'pkcs8'})
    const pause = async () => { if (++polls > 6) throw Error('No delivery confirmation') }
    const group = {
      id: 'group', attributes: {
        name: 'Haltigo privé · GitHub', isInternalGroup: true,
        publicLinkEnabled: scenario === 'public', hasAccessToAllBuilds: false,
      }
    }
    const item = {type:'builds', id:'expected'}
    const json = (data) => Response.json({data})
    const fetch = async (url, opts) => {
      if (url.origin !== 'https://api.appstoreconnect.apple.com') throw Error('Invalid origin')
      if (opts.method === 'POST') {
        console.log('assign')
        if (++posts > 1 || url.pathname !== '/v1/betaGroups/group/relationships/builds' ||
            opts.body !== JSON.stringify({data: [item]})) throw Error('Wrong assignment')
        return new Response(null, {status:204})
      }
      switch (url.pathname) {
        case '/v1/builds':
          if (url.searchParams.get('filter[app]') !== '6847640369' ||
              url.searchParams.get('filter[version]') !== '6' ||
              url.searchParams.get('filter[preReleaseVersion.version]') !== '1.0.0') throw Error('Wrong build')
          if (scenario === 'delay' && !lookups++) return json([])
          return json([{...item, attributes: {
            version:'6', expired:false, processingState:'VALID',
            buildAudienceType: scenario === 'external' ? 'APP_STORE_ELIGIBLE' : 'INTERNAL_ONLY'
          }}])
        case '/v1/betaGroups': return json([group])
        case '/v1/betaGroups/group/relationships/betaTesters':
          return json(scenario === 'second' ? [{id:'me'},{id:'other'}] : [{id: scenario === 'different' ? 'other' : 'me'}])
        case '/v1/betaGroups/group/relationships/builds':
          if (scenario === 'already' && !url.searchParams.has('cursor')) {
            return Response.json({data:[], links:{next:url.href + '&cursor=2'}})
          }
          return json(scenario === 'already' || (posts && polls >= 3) ? [item] : [])
        case '/v1/builds/expected/buildBetaDetail':
          console.log('confirm')
          return json({attributes:{internalBuildState: 'IN_BETA_TESTING'}})
        default: throw Error('Unexpected request')
      }
    }
  `
  return Bun.spawnSync(
    [
      process.execPath,
      '--eval',
      fixture +
        script
          .replace("import { readFileSync } from 'node:fs'", '')
          .replace("import { setTimeout as pause } from 'node:timers/promises'", ''),
    ],
    {
      env: {
        KEY_ID: 'fixture',
        ISSUER: 'fixture',
        BUILD: '6',
        VERSION: '1.0.0',
        SCENARIO: scenario,
        AUDIENCE_PIN: createHash('sha256').update('group:me').digest('hex'),
      },
      timeout: 5000,
    },
  )
}

test('TestFlight waits for Apple, assigns once and verifies the internal group even on retries', () => {
  for (const scenario of ['delay', 'already']) {
    const result = simulateDistribution(scenario)
    expect(result.stderr.toString()).toBe('')
    expect(result.exitCode).toBe(0)
    expect(result.stdout.toString().trim()).toBe(scenario === 'delay' ? 'assign\nconfirm' : 'confirm')
  }
})

test('TestFlight refuses public groups, external builds and changes to the sole tester', () => {
  for (const scenario of ['public', 'external', 'second', 'different']) {
    const result = simulateDistribution(scenario)
    expect(result.exitCode).not.toBe(0)
    expect(result.stdout.toString()).toBe('')
    expect(result.stderr.toString()).toMatch(
      /audience has changed|internal manual group|Refusing to distribute/,
    )
  }
})
