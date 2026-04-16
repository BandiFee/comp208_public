# Sí Trip

Sí Trip is a travel planning web application with a Vue 3 + Vite frontend and a Laravel 12 backend. It combines landing, exploration, trip planning, map-driven place discovery, and AI-assisted recommendations in one repository.

## Repository Layout

```text
comp_208/
├── frontend/            Vue 3 + Vite client
├── backend/             Laravel 12 API
├── how_to_deploy/       Nginx and deployment guidance
├── scripts/             Repository-level verification helpers
└── README.md
```

Related guides:

- [Frontend Guide](frontend/README.md)
- [Backend Guide](backend/README.md)
- [Deployment Guide](how_to_deploy/README.md)

## Prerequisites

- Node.js `^20.19.0 || >=22.12.0`
- npm
- PHP `^8.2`
- Composer `2.x`
- A Google Maps JavaScript API key for the frontend
- A Google Maps server API key for the backend
- At least one AI provider API key for the backend, usually `OPENAI_API_KEY`

## Quick Start

### 1. Configure the frontend

Create `frontend/.env` from `frontend/.env.example` and set:

```env
VITE_BACKEND_URL=http://localhost:8000
VITE_SITE_URL=http://localhost:5173
VITE_GOOGLE_MAPS_API_KEY=your_google_maps_js_api_key
```

### 2. Configure the backend

Create `backend/.env` from `backend/.env.example` and set at least:

```env
CORS_ORIGIN=http://localhost:5173
GOOGLE_MAPS_SERVER_API_KEY=your_google_maps_server_api_key
OPENAI_API_KEY=your_openai_api_key
```

Optional:

```env
GITHUB_API_KEY=your_github_models_api_key
```

If you use `http://127.0.0.1:5173` instead of `http://localhost:5173`, add that origin to `CORS_ORIGIN` as a comma-separated value.

### 3. Start the backend

```bash
cd backend
composer install --no-interaction --prefer-dist
bash start.sh
```

`backend/start.sh` creates `.env` from `.env.example` when needed, sets `PHP_CLI_SERVER_WORKERS=12` by default, and starts Laravel on `http://localhost:8000`. It expects Composer dependencies to already be installed.

### 4. Start the frontend

Open a second terminal:

```bash
cd frontend
bash start.sh
```

`frontend/start.sh` creates `.env` from `.env.example` when needed, installs dependencies when `node_modules` is missing, and starts Vite on `http://localhost:5173`.

## Local URLs

- Home: `http://localhost:5173/`
- Explore: `http://localhost:5173/explore`
- Trips: `http://localhost:5173/trips`
- Trip detail: `http://localhost:5173/trip/<tripId>`
- Chat: `http://localhost:5173/chat`
- Privacy: `http://localhost:5173/privacy`
- API base: `http://localhost:8000/api/v1`

## Common Commands

### Frontend

- `cd frontend && bash start.sh`
- `cd frontend && npm run lint`
- `cd frontend && npm run test:inline-chat`
- `cd frontend && npm run test:smoke`
- `cd frontend && npm run check`
- `cd frontend && npm run dev`
- `cd frontend && npm run build`
- `cd frontend && npm run preview`

### Backend

- `cd backend && bash start.sh`
- `cd backend && composer test`

### Repository

- `bash scripts/check.sh`

`bash scripts/check.sh` is the repository-level validation entry point. It runs frontend `npm run check` and backend `composer test` in sequence. Frontend `npm run check` runs `lint`, `test:inline-chat`, `test:smoke`, and `build`.

## Frontend Surface

Routes currently exposed by the SPA:

- `/`
- `/explore`
- `/trips`
- `/trip/:tripId`
- `/chat`
- `/chat/:chatId`
- `/privacy`

Unknown routes redirect to `/`.

## Backend Surface

### AI endpoints

- `GET /api/v1/ai/providers`
- `POST /api/v1/ai/chat/stream`

`POST /api/v1/ai/chat/stream` returns Server-Sent Events. The current event types are:

- `meta`
- `status`
- `reply-delta`
- `recommendation-item`
- `complete`
- `error`

### Maps endpoints

- `POST /api/v1/maps/place-details`
- `POST /api/v1/maps/nearby-search`
- `GET /api/v1/maps/reverse-geocode`
- `GET /api/v1/maps/place-photo`

See [backend/README.md](backend/README.md) for request behavior, provider configuration, and validation notes.

## Verification Checklist

After both services are running:

- Run `bash scripts/check.sh`
- Confirm `http://localhost:5173/` loads
- Confirm `http://localhost:5173/explore` loads the map and place cards
- Confirm `http://localhost:5173/trips` can create and open a trip
- Confirm `http://localhost:5173/trip/<tripId>` loads planner data
- Confirm `http://localhost:5173/chat` loads AI providers and can stream a reply
- Confirm saving places into a trip still works from both `/explore` and `/chat`
- Confirm `http://localhost:5173/privacy` renders correctly

## Troubleshooting

- Frontend boot error: verify `frontend/.env` contains a valid absolute `VITE_SITE_URL`.
- Map does not load: verify `VITE_GOOGLE_MAPS_API_KEY` and its HTTP referrer restrictions.
- API calls fail: verify the backend is running and `VITE_BACKEND_URL` points to it.
- AI chat fails: verify at least one backend AI provider key is configured.
- CORS errors appear: verify `CORS_ORIGIN` includes the frontend origin you are actually using.

## Deployment

Use [how_to_deploy/README.md](how_to_deploy/README.md) as the source of truth for production build, Laravel preparation, Nginx configuration, and HTTPS setup.
