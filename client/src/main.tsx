import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { applyStoredTheme } from './theme'
import { appliquerCouleursEnCache } from './lib/couleursInterface'

applyStoredTheme()
// Couleurs de l'interface de la société, depuis le cache, seulement si une session est ouverte.
appliquerCouleursEnCache()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
