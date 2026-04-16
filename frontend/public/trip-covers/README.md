# Trip Cover Images

This folder contains local fallback cover images used by the frontend when trip cover resolution cannot find a usable external image.

## Files

Current fallback assets:

- `cover-01.jpg`
- `cover-02.jpg`
- `cover-03.jpg`
- `cover-04.jpg`
- `cover-05.jpg`
- `cover-06.jpg`

## How They Are Used

- The frontend selects from these files when Google Place photos cannot be resolved.
- Files are served from `/trip-covers/...` through the Vite public assets path.
- Selection is randomized by the frontend fallback logic.

## Naming Notes

- Keep files in this folder web-safe and directly usable as static assets.
- Follow the existing `cover-XX.jpg` naming pattern when adding new fallback images.
- Prefer landscape-oriented travel imagery that still looks acceptable when cropped into card layouts.
