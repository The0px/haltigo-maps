import { connectAndroid, isAndroid } from './android'
import { registerInstall } from './install'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import './motion.css'
import './mobile.css'
if (isAndroid()) connectAndroid()
else registerInstall()
createRoot(document.getElementById('root')!).render(<App />)
if (!isAndroid() && 'serviceWorker' in navigator && window.isSecureContext) {
  void navigator.serviceWorker.register('/alerts.js', { updateViaCache: 'none' }).catch(() => undefined)
}
