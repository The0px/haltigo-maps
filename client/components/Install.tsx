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
      title={ready ? 'MyTEC installé' : 'Installer MyTEC'}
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
            Installer
          </button>
        ) : (
          <button type="button" className="primary" onClick={modal.cancel}>
            Compris
          </button>
        )
      }
    >
      <div className="install-guide">
        <img src="/icon-192.png" alt="" width="68" height="68" />
        <h3>{ready ? 'Retrouve MyTEC sur ton écran d’accueil' : 'Tes trams à portée de main'}</h3>
        {!ready &&
          (state === 'available' ? (
            <p>
              Ouvre MyTEC depuis l’écran d’accueil, dans sa propre fenêtre. Confirme l’installation dans
              ton navigateur.
            </p>
          ) : ios ? (
            <ol>
              <li>
                Dans Safari, touche <b>Partager</b>.
              </li>
              <li>
                Choisis <b>Sur l’écran d’accueil</b>.
              </li>
              <li>
                Active <b>Ouvrir comme app web</b>, puis touche <b>Ajouter</b>.
              </li>
            </ol>
          ) : (
            <ol>
              <li>
                Ouvre MyTEC dans <b>Chrome</b>, puis touche le menu <b>⋮</b>.
              </li>
              <li>
                Choisis <b>Installer et créer un raccourci</b> ou <b>Ajouter à l’écran d’accueil</b>.
              </li>
              <li>
                Confirme avec <b>Installer</b>. Si MyTEC est déjà installé, ouvre son icône.
              </li>
            </ol>
          ))}
        <p>
          Dans <b>Paramètres → À bord</b>, active les notifications et fais un essai écran verrouillé.
        </p>
        <p className="hint">Une connexion Internet est nécessaire pour le direct et les alertes.</p>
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
        {ready ? 'MyTEC installé' : 'Installer MyTEC'}
        {ready ? <CheckCircle2 size={18} /> : <ChevronRight size={18} />}
      </button>
      {open && <InstallGuide close={() => setOpen(false)} />}
    </>
  )
}
