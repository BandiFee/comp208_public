# Sí Trip Frontend

Vue 3 + Vite client for the Sí Trip application.

## Responsibilities

The frontend owns the user-facing travel planning flows:

- landing page on `/`
- map-first exploration on `/explore`
- trip gallery and trip creation on `/trips`
- trip detail planning on `/trip/:tripId`
- AI chat sessions on `/chat` and `/chat/:chatId`
- privacy page on `/privacy`

Primary feature code lives in `src/features/route-planner/`, grouped into `components/`, `pages/`, `composables/`, and `services/`.

Related guides:

- [Project README](../README.md)
- [Backend Guide](../backend/README.md)
- [Deployment Guide](../how_to_deploy/README.md)

## Prerequisites

- Node.js `^20.19.0 || >=22.12.0`
- npm
- A Google Maps JavaScript API key with HTTP referrer restrictions
- A running backend reachable through `VITE_BACKEND_URL`

## Environment Setup

Create the local environment file:

```bash
cd frontend
cp .env.example .env
```

Required values:

```env
VITE_BACKEND_URL=http://localhost:8000
VITE_SITE_URL=http://localhost:5173
VITE_GOOGLE_MAPS_API_KEY=your_google_maps_js_api_key
```

Notes:

- `VITE_SITE_URL` is required. The app uses it for canonical URLs and SEO metadata.

## Local Development

Recommended startup:

```bash
cd frontend
bash start.sh
```

`start.sh` will:

- create `.env` from `.env.example` if needed
- install dependencies when `node_modules` is missing
- start the Vite development server

Manual alternative:

```bash
cd frontend
npm install
npm run dev
```

Default local URL: `http://localhost:5173`

## Commands

- `npm run lint`
- `npm run test:inline-chat`
- `npm run test:smoke`
- `npm run check`
- `npm run dev`
- `npm run build`
- `npm run preview`

Behavior of the main scripts:

- `npm run lint` runs the frontend release checks, including blocking committed `console.log` statements and direct `localStorage` access outside the shared storage helpers.
- `npm run test:inline-chat` verifies AI chat inline recommendation text, aliases, Markdown links, and citation segmentation.
- `npm run test:smoke` runs a lightweight route and file sanity pass over the critical entry points.
- `npm run check` runs `lint`, `test:inline-chat`, `test:smoke`, and `build` in sequence.

The repository-level command `bash ../scripts/check.sh` runs `npm run check` and the backend test suite together.

## Routes

- `/`
- `/explore`
- `/trips`
- `/trip/:tripId`
- `/chat`
- `/chat/:chatId`
- `/privacy`

Unknown routes redirect to `/`.

## Backend Integration

The frontend uses `VITE_BACKEND_URL` as its API base URL.

AI endpoints used by the client:

- `GET /api/v1/ai/providers`
- `POST /api/v1/ai/chat/stream`

Maps endpoints used by the client:

- `POST /api/v1/maps/place-details`
- `POST /api/v1/maps/nearby-search`
- `GET /api/v1/maps/reverse-geocode`
- `GET /api/v1/maps/place-photo`

Integration notes:

- Place autocomplete runs in the browser through the Google Maps JavaScript API.
- Place details, nearby search, reverse geocoding, and photo delivery go through the Laravel backend.
- Local fallback trip cover images are served from `public/trip-covers/` when external image resolution fails.

## Manual Verification

After frontend changes, verify:

- `npm run check` passes
- `/` loads without an environment error
- `/explore` loads the map, nearby place cards, and place detail interactions
- `/trips` can create a trip and open it
- `/trip/:tripId` can manage saved destinations and planner state
- `/chat` can load providers, stream a reply, and save a recommendation into a trip
- both `/chat` and `/explore` can save a place into an existing trip and create a new trip from the save flow
- `/privacy` renders correctly
- corrupted or missing browser storage does not blank the app and instead falls back to default state

## Troubleshooting

- App crashes on load: verify `VITE_SITE_URL` is present and is a valid absolute URL.
- Map does not load: verify `VITE_GOOGLE_MAPS_API_KEY` and its HTTP referrer restrictions.
- API calls fail: verify the backend is running and `VITE_BACKEND_URL` points to it.
- AI chat fails: verify at least one backend AI provider key is configured.
- CORS errors appear: verify `CORS_ORIGIN` in `backend/.env` includes the frontend origin you are using.
