import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource-variable/inter'
import './index.css'
import App from './App'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

// Offline support for the operator workspace (app shell + the operator's own jobs only; see public/sw.js).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker not registered', err))
    // Files loaded before the worker took control are not in its cache yet: fetch them once more so /operator opens offline on the very next visit.
    navigator.serviceWorker.ready.then(() => {
      setTimeout(() => {
        performance.getEntriesByType('resource')
          .map((r) => r.name).filter((u) => u.startsWith(location.origin) && !u.includes('/api/') && !u.includes('/media/'))
          .forEach((u) => fetch(u).catch(() => {}))
      }, 1500)
    })
  })
}

// Logout / account switch: wipe the operator's offline data and cached API responses on this device.
window.addEventListener('kf:logout', () => {
  import('./offline/db').then((m) => m.clearAllFieldData()).catch(() => {})
})
