import { tr, localizedMessage } from '../shared/i18n'
export async function api<T>(
  name: string,
  body?: unknown,
  signal?: AbortSignal,
  keepalive = false,
): Promise<T> {
  const response = await fetch('/api/' + name, {
    redirect: 'manual',
    keepalive,
    ...(body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
    signal: signal ?? AbortSignal.timeout(22000),
  }).catch((err) => {
    if (err.name === 'AbortError') throw err
    throw new Error(tr('Connexion indisponible. Réessaie dans un instant.'))
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error(tr('Le service est momentanément indisponible.'))
  const value = await response.json()
  if (!response.ok)
    throw new Error(
      (typeof value.message === 'string' && localizedMessage(value.message)) ||
        tr('Service momentanément indisponible.'),
    )
  return value as T
}
