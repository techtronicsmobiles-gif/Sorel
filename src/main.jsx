import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { initAuthListener } from './services/auth'
import { hydrateCatalogueFromBackend } from './services/catalogue'
import { applyLocationsBootstrap, hydrateServiceAreasFromBackend } from './services/locations'

// Initialize Supabase Auth session listener & hydrate live catalogue/locations
// in a single combined /api/bootstrap request.
initAuthListener()
void hydrateCatalogueFromBackend().then((res) => {
  if (res?.locations) {
    applyLocationsBootstrap(res.locations)
  } else {
    void hydrateServiceAreasFromBackend()
  }
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
