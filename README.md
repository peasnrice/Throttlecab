# Throttle

A web controller for LionChief Bluetooth trains: https://throttlecab.com

Plain HTML, CSS and JavaScript, with no build step. The site is everything in `app/`.

## Run locally

    python3 -m http.server -d app 8000

Open http://localhost:8000 in Chrome.

## Cloudflare Pages settings

- Build command: none
- Build output directory: `app`

When a file is added to or removed from `app/`, update the list in `app/sw.js` and raise its version number.

## French

`app/fr/` holds the French site. `app/fr/index.html` is made from `app/index.html`, so after changing that page run:

    node tools/make-french.mjs

It stops if a phrase needs a new translation. Text shown by the scripts is translated in `app/fr/strings.js`. The French About and help pages are edited by hand.

## Analytics

Home-made and anonymous. `app/app.js` sends events such as "demo started" to `functions/api/event.js`, which adds one to a daily total in a D1 database. There are no cookies, IDs or stored IP addresses. `/stats` shows the totals to anyone with the `STATS_KEY` secret.

To run it locally, put `STATS_KEY=anything` in `.dev.vars`, then:

    npx wrangler d1 migrations apply throttle-stats --local
    npx wrangler pages dev

The app doesn't count visits to localhost.

## License

The code is under the [MIT License](LICENSE). The sound recordings in `app/sounds/` are other people's work, released into the public domain (CC0) and credited in `app/sounds/CREDITS.txt`.

Throttle is an independent hobby project. It is not made, endorsed or supported by Lionel. Lionel and LionChief are trademarks of their owner.
