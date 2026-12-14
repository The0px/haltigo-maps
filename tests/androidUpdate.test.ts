import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AndroidUpdatePanel } from '../client/components/AndroidControls'
import type { NativeUpdate } from '../client/android'

function display(update: Partial<NativeUpdate>, tracking = false) {
  const panel = renderToStaticMarkup(
    createElement(AndroidUpdatePanel, {
      installed: '0.1.6',
      update: { phase: 'IDLE', permitted: false, ...update },
      tracking,
    }),
  )
  expect(panel).not.toContain('GitHub')
  expect(panel).not.toContain('href=')
  return panel
}

describe('mise à jour depuis les paramètres Android', () => {
  const version = '0.1.7'

  test('aucun téléchargement sans version disponible', () => {
    expect(display({})).toContain('Vérifier les mises à jour')
    expect(display({})).not.toContain('Télécharger')
    expect(display({ version, phase: 'CHECKING' })).not.toContain('<button')
    expect(display({ version })).toContain('Télécharger la mise à jour')
  })

  test('progression, annulation et nouvel essai après une coupure', () => {
    const active = display({ version, phase: 'DOWNLOADING', percent: 42 })
    expect(active).toContain('42 %')
    expect(active).toContain('value="42"')
    expect(active).toContain('Annuler le téléchargement')
    expect(active).not.toContain('Installer la mise à jour')
    expect(display({ version, phase: 'DOWNLOADING' })).not.toContain('value=')
    expect(display({ version, phase: 'VERIFYING' })).not.toContain('<button')
    const retry = display({ version, message: 'Téléchargement interrompu.' })
    expect(retry).toContain('Téléchargement interrompu.')
    expect(retry).toContain('Télécharger la mise à jour')
  })

  test('l’installation demande une autorisation et attend la fin du suivi', () => {
    const ready = { phase: 'READY', version } as const
    expect(display(ready)).toContain('Autoriser Haltigo Maps')
    expect(display(ready)).not.toContain('Installer la mise à jour')
    const allowed = display({ ...ready, permitted: true })
    expect(allowed).toContain('Installer la mise à jour')
    expect(allowed).not.toContain('Autoriser Haltigo Maps')
    expect(allowed).not.toContain('Télécharger la mise à jour')
    for (const permitted of [true, false]) {
      const locked = display({ ...ready, permitted }, true)
      expect(locked).toContain('Termine ton suivi')
      expect(locked).toMatch(/<button[^>]+disabled/)
    }
  })
})
