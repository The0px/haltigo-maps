import { test, expect } from 'bun:test'
import { androidVersion, nextRelease } from './version'
import baseline from '../version.json'

test('first build and retry are deterministic', () => {
  expect(nextRelease([], 'abc')).toEqual(baseline)
  const previous = [{ tag: 'android-v' + baseline.version, sha: 'abc' }]
  expect(nextRelease(previous, 'abc')).toBeUndefined()
  expect(nextRelease(previous, 'def')?.code).toBe(baseline.code + 1)
})
test('published Android betas and stable builds share one version sequence', () => {
  const releases = [
    { tag: 'android-v1.2.998', sha: 'a' },
    { tag: 'website-v10', sha: 'b' },
    { tag: 'android-v1.2.999', sha: 'c', preview: true },
  ]
  expect(nextRelease(releases, 'c')).toBeUndefined()
  expect(nextRelease(releases, 'd')).toEqual({ version: '1.3.0', code: 1003000 })
  expect(nextRelease(releases, 'd', '1.4.0')?.code).toBe(1004000)
  expect(() => nextRelease(releases, 'd', '1.2.998')).toThrow()
  expect(() =>
    nextRelease([...releases, { tag: 'android-v1.3.0', sha: 'd', draft: true }], 'e'),
  ).toThrow()
})
test('reject invalid Android numbers and workflow input', () => {
  for (const raw of [
    '1',
    '01.1.0',
    '1.0.0-beta',
    '0.0.0',
    '1.2.1000',
    '9999.1.1',
    '1.0.0\ncode=1',
    'a/b',
  ])
    expect(() => androidVersion(raw)).toThrow()
})
