# Sí Trip Deployment Guide

Deployment guidance for running Sí Trip behind Nginx with a built frontend and a Laravel backend.

## Overview

The intended production shape is:

- one public domain for both the SPA and the API
- frontend static assets served from `frontend/dist`
- Laravel served from `backend/public`
- Nginx routing `/api/*` requests to PHP-FPM

This folder contains:

- `README.md` deployment instructions
- `nginx.conf.example` editable baseline for a fresh deployment
- `start.sh` helper that runs `nginx -c <this-folder>/nginx.conf -g "daemon off;"`

Use `nginx.conf.example` as the starting point for a new environment.

## Server Requirements

- Linux server, commonly Ubuntu 22.04+
- Nginx
- PHP `8.2+` with PHP-FPM
- Composer `2.x`
- Node.js `^20.19.0 || >=22.12.0`
- npm
- outbound access to Google Maps APIs and your configured AI provider APIs

Recommended PHP extensions:

- `mbstring`
- `xml`
- `curl`
- `zip`
- `sqlite3`
- `openssl`
- `tokenizer`
- `ctype`
- `fileinfo`

## Deploy the Project

Example target path:

```text
/www/wwwroot/comp_208/
├── frontend/
├── backend/
└── how_to_deploy/
```

Deploy with `git clone`, `git pull`, or your CI/CD pipeline.

## Configure Environment Variables

### Frontend

```bash
cd /www/wwwroot/comp_208/frontend
cp .env.example .env
```

Example production values:

```env
VITE_BACKEND_URL=https://sitrip.example.com
VITE_SITE_URL=https://sitrip.example.com
VITE_GOOGLE_MAPS_API_KEY=your_google_maps_js_api_key
```

### Backend

```bash
cd /www/wwwroot/comp_208/backend
cp .env.example .env
```

Example production values:

```env
APP_ENV=production
APP_DEBUG=false
APP_URL=https://sitrip.example.com

CORS_ORIGIN=https://sitrip.example.com

GOOGLE_MAPS_SERVER_API_KEY=your_google_maps_server_api_key
GOOGLE_MAPS_TIMEOUT_SECONDS=10
GOOGLE_MAPS_ENABLE_CACHE=true
GOOGLE_MAPS_CACHE_TTL_SECONDS=900
GOOGLE_MAPS_ENABLE_PHOTO_CACHE=true
GOOGLE_MAPS_PHOTO_CACHE_TTL_SECONDS=86400

OPENAI_API_KEY=your_openai_api_key
GITHUB_API_KEY=your_github_models_api_key
```

Notes:

- Replace `sitrip.example.com` with your real public domain.
- Restrict `VITE_GOOGLE_MAPS_API_KEY` by HTTP referrer.
- Restrict `GOOGLE_MAPS_SERVER_API_KEY` by server IP or another backend-safe restriction.
- `CORS_ORIGIN` must include the public frontend origin that will call the API.

## Pre-Deploy Verification

Before producing a release build, run the repository verification flow from the project root:

```bash
cd /www/wwwroot/comp_208
bash scripts/check.sh
```

This validates frontend checks and backend tests before you build deployment artifacts.

## Build the Frontend

```bash
cd /www/wwwroot/comp_208/frontend
npm install
npm run build
```

Build output: `/www/wwwroot/comp_208/frontend/dist`

## Prepare the Laravel Backend

```bash
cd /www/wwwroot/comp_208/backend
composer install --no-dev --optimize-autoloader
php artisan key:generate
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

Set writable permissions for Laravel runtime directories:

```bash
cd /www/wwwroot/comp_208/backend
chown -R www-data:www-data storage bootstrap/cache
chmod -R ug+rwx storage bootstrap/cache
```

Important notes:

- Install from the committed `composer.lock`; do not casually regenerate dependencies on a newer PHP runtime.
- The backend Composer config pins the platform to PHP `8.2.30` so PHP 8.2 deployment targets resolve the same dependency set as CI.
- Run `php artisan key:generate` once on first deployment.
- Do not rotate `APP_KEY` casually in an existing production environment.

## Configure Nginx

Start from the editable baseline:

```bash
cp /www/wwwroot/comp_208/how_to_deploy/nginx.conf.example /www/wwwroot/comp_208/how_to_deploy/nginx.conf
```

The template assumes:

- SPA fallback to `index.html`
- `/api/` requests routed to Laravel through FastCGI
- static asset cache headers
- blocking rules for sensitive files and directories

Before using any checked-in config in production, replace the example values for:

- `server_name`
- `root`
- `alias`
- `include` paths
- `fastcgi_pass`
- `SCRIPT_FILENAME`
- `DOCUMENT_ROOT`
- TLS certificate paths
- access and error log paths

Config file roles:

- `nginx.conf.example` is the editable baseline for a new environment.

## Start or Validate Nginx

For a real server deployment, validate and start Nginx with your final config:

```bash
nginx -t -c /www/wwwroot/comp_208/how_to_deploy/nginx.conf
nginx -c /www/wwwroot/comp_208/how_to_deploy/nginx.conf -g "daemon off;"
```

`start.sh` is only a convenience wrapper around the local `nginx.conf` in this folder. It is useful for validating the checked-in example config, but production deployments should invoke Nginx with the final server-specific configuration.

## Enable HTTPS

Example with Certbot:

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d sitrip.example.com
```

After HTTPS is active, make sure frontend and backend environment files use `https://` URLs.

## Post-Deployment Verification

Verify these pages and endpoints using your real domain:

- `https://sitrip.example.com/`
- `https://sitrip.example.com/explore`
- `https://sitrip.example.com/trips`
- `https://sitrip.example.com/chat`
- `https://sitrip.example.com/api/v1/ai/providers`

Also confirm:

- frontend assets load without 404 errors
- Vue route refreshes resolve correctly through Nginx
- backend API responses include the expected CORS headers
- map requests and AI chat requests succeed with production keys
