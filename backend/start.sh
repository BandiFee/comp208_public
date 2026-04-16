#!/bin/bash
# Start Laravel backend server

set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f ".env" ]; then
  cp .env.example .env
fi

echo "🚀 Starting Laravel backend on localhost:8000"
echo "📝 Backend API endpoints:"
echo "  - GET  http://localhost:8000/api/v1/ai/providers"
echo "  - POST http://localhost:8000/api/v1/ai/chat/stream"
echo "  - POST http://localhost:8000/api/v1/maps/place-details"
echo "  - POST http://localhost:8000/api/v1/maps/nearby-search"
echo "  - GET  http://localhost:8000/api/v1/maps/reverse-geocode"
echo "  - GET  http://localhost:8000/api/v1/maps/place-photo"
echo ""
if [ -z "${PHP_CLI_SERVER_WORKERS:-}" ]; then
  # Local image-heavy endpoints (e.g. place-photo proxy) need higher worker count
  # to avoid request queueing when many cards render at once.
  export PHP_CLI_SERVER_WORKERS=12
fi
echo "⚙️  PHP_CLI_SERVER_WORKERS=${PHP_CLI_SERVER_WORKERS}"
echo ""
echo "Press Ctrl+C to stop the server"
echo ""

# --no-reload is required for PHP_CLI_SERVER_WORKERS to take effect.
php artisan serve --host=localhost --port=8000 --no-reload
