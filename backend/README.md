# Sí Trip Backend

Laravel 12 API for the Sí Trip application.

The backend serves versioned endpoints under `/api/v1` and supports the Vue frontend in `../frontend`.

## Responsibilities

The backend is responsible for:

- exposing AI provider metadata to the frontend
- streaming AI chat responses as Server-Sent Events
- proxying Google Maps place details, nearby search, reverse geocoding, and place photos

Primary implementation lives in:

- `app/Http/Controllers/` for API endpoints
- `app/Services/Ai/` for provider selection, chat execution, and stream parsing
- `app/Services/Maps/` for Google Maps integrations
- `routes/api/v1/` for versioned route definitions

Related guides:

- [Project README](../README.md)
- [Frontend Guide](../frontend/README.md)
- [Deployment Guide](../how_to_deploy/README.md)

## Prerequisites

- PHP `^8.2`
- Composer `2.x`

## Environment Setup

Create the local environment file:

```bash
cd backend
cp .env.example .env
```

Minimum values for normal local use:

```env
CORS_ORIGIN=http://localhost:5173
GOOGLE_MAPS_SERVER_API_KEY=your_google_maps_server_api_key
OPENAI_API_KEY=your_openai_api_key
```

Optional AI provider key:

```env
GITHUB_API_KEY=your_github_models_api_key
```

Notes:

- `CORS_ORIGIN` is a comma-separated allowlist of frontend origins.
- Add `http://127.0.0.1:5173` if that is the frontend origin you use locally.
- `GOOGLE_MAPS_*` values control proxy timeouts, caching, and place-photo delivery.
- AI provider definitions live in `config/ai.php`.

## Local Development

Recommended startup:

```bash
cd backend
composer install --no-interaction --prefer-dist
bash start.sh
```

`start.sh` will:

- create `.env` from `.env.example` if needed
- set `PHP_CLI_SERVER_WORKERS=12` by default
- start Laravel on `http://localhost:8000`

It expects Composer dependencies to already be installed.

`--no-reload` is intentionally used by the script so the configured worker count takes effect during local development.

## Commands

- `composer install --no-interaction --prefer-dist`
- `composer test`

The committed lock file is intended to be installed with `composer install --no-interaction --prefer-dist`.
Composer is pinned to PHP `8.2.30` in `config.platform` so `composer.lock` stays installable in CI and deployment environments that remain on PHP 8.2.

`composer test` clears cached configuration and runs the Laravel test suite.

## API Surface

### Versioning

The API is mounted under `/api/v1`.

### AI endpoints

- `GET /api/v1/ai/providers`
- `POST /api/v1/ai/chat/stream`

`GET /api/v1/ai/providers` returns enabled providers and model metadata that the frontend uses to build the provider and model pickers.

`POST /api/v1/ai/chat/stream` returns Server-Sent Events with these current event types:

- `meta`
- `status`
- `reply-delta`
- `recommendation-item`
- `complete`
- `error`

The `status` event is used for streaming progress updates such as search or answer phases. The endpoint disables execution time limits for the stream and sends `text/event-stream` responses with buffering disabled.

Example request body:

```json
{
  "message": "Suggest historical attractions for a 1-day trip in Liverpool",
  "history": [
    { "role": "user", "text": "Plan a one-day Liverpool trip" }
  ],
  "provider": "openai",
  "model": "gpt-5.4",
  "webSearch": true
}
```

AI endpoints are rate-limited in the backend. Requests may return `429` when the configured threshold is exceeded.

### Maps endpoints

- `POST /api/v1/maps/place-details`
- `POST /api/v1/maps/nearby-search`
- `GET /api/v1/maps/reverse-geocode`
- `GET /api/v1/maps/place-photo`

Behavior notes:

- `place-details` sanitizes requested fields against an allowlist and falls back to `place_id`, `name`, `formatted_address`, and `geometry` when no valid fields are supplied.
- `nearby-search` proxies keyword, type, radius, and paging requests to Google Maps.
- `place-photo` returns a binary image stream with cache headers from the Google Maps proxy.

## AI Provider Configuration

Provider definitions live in `config/ai.php`.

Current checked-in providers:

- `openai` using the OpenAI API with `gpt-5.4` as the default model and `webSearch` support enabled
- `github` using the GitHub Models OpenAI-compatible endpoint with `openai/gpt-4o-mini` and `openai/gpt-4.1`

Behavior notes:

- `GET /api/v1/ai/providers` only exposes enabled providers and their supported models.
- `webSearch` is optional in chat requests and only works for models that explicitly allow it.
- Requests using `webSearch=true` with an unsupported model return `400`.

## Testing

Run the backend suite with:

```bash
cd backend
composer install --no-interaction --prefer-dist
composer test
```

Current automated coverage includes:

- feature tests for AI endpoints, maps access control, place data endpoints, place field aliases, and place-photo proxy behavior
- unit tests for AI config, AI payload normalization, provider registry behavior, provider transport behavior, stream parsers, and prompt building

The repository-level command `bash ../scripts/check.sh` runs frontend checks and backend tests together.

## Frontend Integration Notes

- The frontend default API base URL is `http://localhost:8000`.
- Ensure `CORS_ORIGIN` includes the frontend origin you actually use, such as `http://localhost:5173`.
- Browser autocomplete uses the Google Maps JavaScript API directly in the frontend.
- Place details, nearby search, reverse geocoding, and photo delivery are served through backend endpoints.
