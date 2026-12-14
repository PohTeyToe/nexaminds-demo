import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import '@fontsource-variable/outfit/index.css'
import '@fontsource-variable/martian-mono/index.css'
import './styles.css'
import './hero.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
