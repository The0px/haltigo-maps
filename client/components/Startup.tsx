import { useEffect, useState } from 'react'

type Props = {
  network: boolean
  ready: boolean
  error: string
  retry: () => void
  skip: () => void
}

export function Startup({ network, ready, error, retry, skip }: Props) {
  const [delayed, setDelayed] = useState(false)
  const [closed, setClosed] = useState(false)
  useEffect(() => {
    if (ready) {
      const id = window.setTimeout(() => setClosed(true), 230)
      return () => window.clearTimeout(id)
    }
    if (!network) return
    const id = window.setTimeout(() => setDelayed(true), 7500)
    return () => window.clearTimeout(id)
  }, [network, ready])
  if (closed) return null
  return (
    <div
      className="splash"
      data-ready={ready ? '' : undefined}
      aria-hidden={ready || undefined}
      inert={ready}
    >
      <img width={64} height={64} src="/metro.svg" alt="" />
      <h1>MyTEC</h1>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <button className="primary" onClick={retry}>
            Réessayer
          </button>
        </>
      ) : (
        <>
          <div className="splash-rail" aria-hidden="true">
            <i />
          </div>
          <span role="status">
            {!network
              ? 'Chargement du réseau…'
              : delayed
                ? 'La carte met du temps à s’afficher.'
                : 'Chargement de la carte…'}
          </span>
          {network && delayed && (
            <button className="primary" onClick={skip}>
              Continuer sans attendre
            </button>
          )}
        </>
      )}
    </div>
  )
}
