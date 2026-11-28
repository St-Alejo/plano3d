import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'

// clave nueva desde el rediseño: todos arrancan en el tema claro (el oscuro azul ya no existe)
try {
  document.documentElement.dataset.theme = localStorage.getItem('plano3d-theme') ?? 'light'
} catch {
  document.documentElement.dataset.theme = 'light'
}

const start = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )

// demo sin servidor (Vercel): la API la contesta el navegador con la copia de `public/demo-api`
if (String(import.meta.env.VITE_DEMO ?? '').trim() === '1') void import('./demo/install').then(start)
else start()
