import { connectAndroid, isAndroid } from './android'
import { registerCache } from './offline'
import { bindGestures } from './gestures'
import { registerInstall } from './install'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import './motion.css'
import './mobile.css'
const unbind = bindGestures(isAndroid())
if (import.meta.hot) import.meta.hot.dispose(unbind)
if (isAndroid()) connectAndroid()
else registerInstall()
createRoot(document.getElementById('root')!).render(<App />)
if (!isAndroid()) registerCache()
