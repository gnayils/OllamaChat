import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/globals.css'
import App from './App.tsx'
import { runRagSelfCheck } from './dev/selfCheck'

// Injected by Vite's define; false in production builds, which drops the module.
declare const __DEV__: boolean

if (__DEV__) {
  runRagSelfCheck()
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
