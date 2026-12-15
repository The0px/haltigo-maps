import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { guideFor, releaseText, riderGuide } from '../../mobile/riderGuide'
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

test('tutorials and rider release notes use the same offline catalogue', () => {
  const keys = [
    ...riderGuide.steps.flatMap((s) => [s.title, s.body]),
    ...guideFor('android').notes.flatMap((n) => [n.title, ...n.lines]),
  ]
  expect(new Set(riderGuide.notes.map((n) => n.id)).size).toBe(riderGuide.notes.length)
  for (const key of keys) {
    expect(nativeMessages[key], key).toHaveLength(2)
    for (const text of nativeMessages[key]) expect(text.trim().length).toBeGreaterThan(1)
  }
  const doc = releaseText(nativeMessages)
  expect(doc.match(/^### /gm)).toHaveLength(3)
  expect(guideFor('ios').notes[0].lines).toEqual(riderGuide.notes[0].lines)
  expect(guideFor('android').notes[0].lines).toHaveLength(riderGuide.notes[0].lines.length + 1)
  for (const key of guideFor('android').notes[0].lines) {
    for (const note of [key, ...nativeMessages[key]]) expect(doc).toContain('- ' + note + '\n')
  }
  expect(doc).not.toMatch(/(commit|release|GitHub|\.apk\b|GTFS|API|SDK|\bbuild\b)/i)
})
