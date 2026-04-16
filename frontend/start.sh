#!/bin/bash
# Start Vue frontend dev server

set -euo pipefail

cd "$(dirname "$0")"

if ! command -v npm >/dev/null 2>&1; then
  echo "❌ npm is not installed. Please install Node.js (with npm) and try again."
  exit 1
fi

if [ ! -f ".env" ]; then
  if [ -f ".env.example" ]; then
    cp .env.example .env
    echo "📝 Created .env from .env.example"
  else
    echo "❌ Missing .env and .env.example. Create frontend/.env before starting."
    exit 1
  fi
fi

if [ ! -d "node_modules" ]; then
  echo "📦 Installing frontend dependencies..."
  npm install
fi

echo "🚀 Starting Vue frontend on http://localhost:5173"
echo "🗺️ App routes:"
echo "  - http://localhost:5173/          (SíTrip Home Page)"
echo "  - http://localhost:5173/explore   (Explore Page)"
echo "  - http://localhost:5173/trips     (Trips Page)"
echo "  - http://localhost:5173/chat      (AI Chat Page)"
echo ""
echo "Press Ctrl+C to stop the server"
echo ""

npm run dev
