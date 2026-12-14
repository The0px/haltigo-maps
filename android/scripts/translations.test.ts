import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { nativeMessages } from './translations'

test('Android guidance and system messages are translated offline in both languages', () => {
  const sources = new URL('../app/src/main/java/com/nxtaigen/mytec/', import.meta.url)
  const used = new Set<string>()
  for (const file of readdirSync(sources).filter((f) => f.endsWith('.kt'))) {
    const src = readFileSync(new URL(file, sources), 'utf8')
    for (const [, phrase] of src.matchAll(/\b(?:tr|localized)\("([^"]+)"/g)) used.add(phrase)
  }
  expect(used.size).toBeGreaterThan(90)
  const tokens = (s: string) => s.match(/\{\d+\}/g)?.sort() ?? []
  for (const key of used) {
    expect(nativeMessages[key], key).toHaveLength(2)
    for (const text of nativeMessages[key]) expect(tokens(text)).toEqual(tokens(key))
  }
})
