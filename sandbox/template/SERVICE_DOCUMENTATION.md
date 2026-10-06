# Sandbox Template

## Purpose

The template is a React/Vite starter application copied into every sandbox workspace. It is a frontend, not a backend API service.

## Runtime flow

1. The image uses `/workspace` as its working directory.
2. It installs dependencies and copies starter source files.
3. The sandbox init container copies those files into the shared `emptyDir` volume.
4. The template container mounts the volume at `/workspace`.
5. `npm run dev` starts Vite on `5173`.
6. Vite binds to `0.0.0.0`, allowing the dynamic Kubernetes Service to reach it.
7. Router preview traffic exposes it at `{sandboxID}.preview.localhost`.

## Files

| File/group | Role |
| --- | --- |
| `index.html` | Browser document and `#root` element |
| `src/main.jsx` | React root and `StrictMode` bootstrap |
| `src/App.jsx` | Starter UI, links, and local counter state |
| `src/App.css`, `src/index.css` | Component and global styling |
| `src/assets/*` | Imported image assets |
| `public/*` | Static SVG assets |
| `vite.config.js` | React plugin, host binding, port, allowed hosts |
| `eslint.config.js` | ESLint configuration |
| `package.json` | `dev`, `build`, `preview`, and `lint` scripts |
| `dockerfile` | Template image definition |

## UI flow

1. Browser loads `index.html`.
2. The module script loads `main.jsx`.
3. React renders `App` into `#root`.
4. The counter button updates local React state.
5. The UI rerenders; no data is sent to a backend or persisted.

There are no HTTP endpoint contracts, database entities, consumers, producers, schedulers, authentication, or backend exceptions in this component.
