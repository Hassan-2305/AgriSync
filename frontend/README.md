# KrishiFlow frontend

React 18 + Vite + Tailwind 3.4 (JavaScript/JSX). See `KIT.md` for the shared components, hooks and services.

- `npm install`, `npm run dev -- --port 5180` (dev server), `npm run build` (production build in `dist/`).
- With Docker: `docker compose up -d` from the repo root, then open http://localhost:5180.
- Proxy: the browser only talks to Vite. `vite.config.js` forwards `/api/*` to Django (`VITE_API_PROXY_TARGET`, default `http://localhost:8010`; `http://backend:8000` inside compose). Axios uses the relative base URL `/api/v1`, so there is no CORS.
- Structure: `src/pages` (one file per route, routes in `App.jsx`), `src/layouts` (shell), `src/components/ui` (kit), `src/services` (one module per API resource + auth), `src/hooks`, `src/utils`.
- Design tokens live in `tailwind.config.js` and `src/index.css`.
