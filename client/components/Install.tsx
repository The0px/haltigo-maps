import { tr } from '../../shared/i18n'
import { useState } from 'react'
import { CheckCircle2, ChevronRight, Download, Smartphone } from 'lucide-react'
import { useInstall, showInstallPrompt } from '../install'
import { Modal, useModal } from './Modal'

function InstallGuide({ close }: { close: () => void }) {
  const modal = useModal(close)
  const state = useInstall()
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  const [accepted, setAccepted] = useState(false)
  const ready = state === 'installed' || accepted
  return (
    <Modal
      title={ready ? tr('Haltigo Maps installé') : tr('Installer Haltigo Maps')}
      icon={Smartphone}
      control={modal}
      footer={
        state === 'available' && !ready ? (
          <button
            type="button"
            className="primary"
            onClick={async () => {
              if ((await showInstallPrompt()) === 'accepted') setAccepted(true)
            }}
          >
            <Download size={18} />
            {tr('Installer')}
          </button>
        ) : (
          <button type="button" className="primary" onClick={modal.cancel}>
            {tr('Compris')}
          </button>
        )
      }
    >
      <div className="install-guide">
        <img src="/icon-192.png" alt="" width="68" height="68" />
        <h3>
          {ready
            ? tr('Retrouve Haltigo Maps sur ton écran d’accueil')
            : tr('Tes trams à portée de main')}
        </h3>
        {!ready &&
          (state === 'available' ? (
            <p>
              {tr(
                'Ouvre Haltigo Maps depuis l’écran d’accueil, dans sa propre fenêtre. Confirme l’installation dans ton navigateur.',
              )}
            </p>
          ) : ios ? (
            <ol>
              <li>
                {tr('Dans Safari, touche')} <b>{tr('Partager')}</b>.
              </li>
              <li>
                {tr('Choisis')} <b>{tr('Sur l’écran d’accueil')}</b>.
              </li>
              <li>
                {tr('Active')} <b>{tr('Ouvrir comme app web')}</b>
                {tr(', puis touche')} <b>{tr('Ajouter')}</b>.
              </li>
            </ol>
          ) : (
            <ol>
              <li>
                {tr('Ouvre Haltigo Maps dans')} <b>Chrome</b>
                {tr(', puis touche le menu')} <b>⋮</b>.
              </li>
              <li>
                {tr('Choisis')} <b>{tr('Installer et créer un raccourci')}</b> {tr('ou')}{' '}
                <b>{tr('Ajouter à l’écran d’accueil')}</b>.
              </li>
              <li>
                {tr('Confirme avec')} <b>{tr('Installer')}</b>
                {tr('. Si Haltigo Maps est déjà installé, ouvre son icône.')}
              </li>
            </ol>
          ))}
        <p>
          {tr('Dans')} <b>{tr('Paramètres → À bord')}</b>
          {tr(', active les notifications et fais un essai écran verrouillé.')}
        </p>
        <p className="hint">
          {tr('Une connexion Internet est nécessaire pour le direct et les alertes.')}
        </p>
      </div>
    </Modal>
  )
}

export function InstallButton() {
  const state = useInstall()
  const [open, setOpen] = useState(false)
  const ready = state === 'installed'
  return (
    <>
      <button
        type="button"
        className="install-button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <img src="/icon-192.png" width="32" height="32" alt="" />
        {ready ? tr('Haltigo Maps installé') : tr('Installer Haltigo Maps')}
        {ready ? <CheckCircle2 size={18} /> : <ChevronRight size={18} />}
      </button>
      {open && <InstallGuide close={() => setOpen(false)} />}
    </>
  )
}
