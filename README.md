# Throttle

A web controller for LionChief Bluetooth trains: https://throttle-5t9.pages.dev

Plain HTML, CSS and JavaScript, with no build step. The site is everything in `app/`.

## Run locally

    python3 -m http.server -d app 8000

Open http://localhost:8000 in Chrome.

## Cloudflare Pages settings

- Build command: none
- Build output directory: `app`

When a file is added to or removed from `app/`, update the list in `app/sw.js` and raise its version number.

Independent hobby project, not affiliated with Lionel. Sound credits are in `app/sounds/CREDITS.txt`.
