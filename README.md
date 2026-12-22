# Throttlecab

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

`app/fr/` holds the French site. After changing anything visitors can read, run:

    node tools/make-french.mjs

It rebuilds `app/fr/index.html` and lists anything that still needs translating. To run it before every commit, turn on the git hook once:

    git config core.hooksPath tools/git-hooks

## Analytics

Home-made and anonymous. `app/app.js` sends events such as "demo started" to `functions/api/event.js`, which adds one to a daily total in a D1 database. There are no cookies, IDs or stored IP addresses. `/stats` shows the totals to anyone with the `STATS_KEY` secret.

Cloudflare Web Analytics is also on for throttlecab.com. Cloudflare adds its script to the pages, and `app/_headers` allows it.

To run it locally, put `STATS_KEY=anything` in `.dev.vars`, then:

    npx wrangler d1 migrations apply throttle-stats --local
    npx wrangler pages dev

The app doesn't count visits to localhost.

## License

The code is under the [MIT License](LICENSE). The sound recordings in `app/sounds/` are other people's work, released into the public domain (CC0) and credited in `app/sounds/CREDITS.txt`.

Throttlecab is an independent hobby project. It is not made, endorsed or supported by Lionel. Lionel and LionChief are trademarks of their owner.
