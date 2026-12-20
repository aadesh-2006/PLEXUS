# PLEXUS

Real-time crowd intelligence and navigation platform for large-scale events.

PLEXUS pairs one shared crowd intelligence engine with two focused experiences:

- **Organizer Experience**: Crowd monitoring, density heatmaps, congestion alerts, incident simulation, and event analytics.
- **Attendee Experience**: Interactive venue map, crowd-aware navigation, Crowd Connect (friend location sharing), and facility discovery.

---

## Architecture

PLEXUS is structured as an npm workspaces TypeScript monorepo:

```text
PLEXUS/
├── packages/
│   └── engine/          # @plexus/engine — shared domain contracts, venue fixtures,
│                        # and core crowd intelligence engine (UI/framework-agnostic)
├── apps/
│   ├── server/          # @plexus/server — Fastify HTTP API + ws WebSocket server
│   └── web/             # @plexus/web — React + Vite + TypeScript frontend
├── package.json
├── tsconfig.base.json
├── .env.example
└── .gitignore
```

- **`@plexus/engine`**: Pure TypeScript package independent of React, Fastify, and browser APIs.
- **`@plexus/client-core`**: Shared React/TS map, WebSocket stream, and location-sharing controller.
- **`@plexus/server`**: Fastify API server (`GET /health`) and WebSocket endpoint (`ws://.../ws`) for real-time updates and scenario persistence.
- **`@plexus/web`**: Desktop Organizer Command Centre (`http://127.0.0.1:5173`).
- **`@plexus/mobile`**: Mobile-first Attendee web experience (`http://127.0.0.1:5174`, also Capacitor-ready).

---

## Prerequisites

- **Node.js**: `>= 22.0.0` (verified on `v24.24.0`)
- **npm**: `>= 10.0.0` (verified on `11.21.3`)
- **Git**

> **Windows PowerShell Note**: If PowerShell script execution is restricted (`npm.ps1 cannot be loaded`), run npm commands using `npm.cmd` (for example, `npm.cmd run dev`).

---

## Local Setup & Run

1. **Install dependencies**:
   ```bash
   npm.cmd install
   ```

2. **Configure environment variables** (optional for Phase 0 defaults):
   ```bash
   copy .env.example .env
   ```

3. **Build all workspaces** (compiles `@plexus/engine` first, then `server` and `web`):
   ```bash
   npm.cmd run build
   ```

4. **Typecheck & run tests**:
   ```bash
   npm.cmd run typecheck
   npm.cmd run test
   ```

5. **Start development servers** (engine watcher + Fastify server on `:3001` + Vite web app on `:5173`):
   ```bash
   npm.cmd run dev
   ```

---

## Endpoints (Local Demo)

- **Organizer Command Centre**: `http://127.0.0.1:5173`
- **Attendee Web Experience**: `http://127.0.0.1:5174`
- **Server Health**: `GET http://127.0.0.1:3001/health`
- **WebSocket**: `ws://127.0.0.1:3001/ws`
