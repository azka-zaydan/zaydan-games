# zaydan games

A small hub of browser party games for playing with friends in the same room. Open a page and play: no install and no account. The interface is in Indonesian. The site is static and lives at [games.zaydan.tech](https://games.zaydan.tech).

There is no server that keeps data of players, and no tracking. What stays on a player's device and what leaves it is on the [privacy page](https://games.zaydan.tech/privasi/).

## Stack

- [Astro](https://astro.build) with static output, and [Svelte](https://svelte.dev) for interactive parts
- [Tailwind CSS](https://tailwindcss.com)
- TypeScript
- [idb](https://github.com/jakearchibald/idb) for what is kept in the browser (IndexedDB)
- [Vitest](https://vitest.dev) for unit tests, and [Playwright](https://playwright.dev) for tests in a browser

## Commands

Requires Node 24 or newer and pnpm. Run `pnpm install` once first, and `pnpm exec playwright install chromium` before the browser tests or `pnpm og`.

| Command | What it does |
|---|---|
| `pnpm dev` | Start the dev server |
| `pnpm test` | Run the unit tests |
| `pnpm check` | Type-check the project |
| `pnpm build` | Build the site into `dist/` |
| `pnpm preview` | Serve the built `dist/` locally through `wrangler dev` on port 8788 |
| `pnpm test:e2e` | Run the browser tests against the built site (run `pnpm build` first) |
| `pnpm icons` | Draw the icons of the installed app |
| `pnpm og` | Draw the pictures that a chat app shows with a link to the site |
| `pnpm photos` | Fetch the pictures of the built-in decks from Wikimedia Commons and write their credits |

The GIF search needs a key of [KLIPY](https://klipy.com), of [GIPHY](https://giphy.com) or of both when the site is built: `PUBLIC_KLIPY_KEY` and `PUBLIC_GIPHY_KEY` in `.env`, see `.env.example`. A provider without a key is not offered, and without any key the site works but has no GIF search. The browser tests need both to be set, but any made-up value will do, because the tests answer every request themselves.

## Where things are

| Folder | What is in it |
|---|---|
| `src/core/` | The rules, as pure functions: decks, a session, tilt, sharing. No browser, clock or randomness of its own |
| `src/data/` | What is kept in IndexedDB. Nothing else touches it |
| `src/device/` | Everything that asks the browser or the phone for something: sensors, sound, files, the address |
| `src/pwa/` | Installing the site and updating it |
| `src/jidatan/` | The screens of Jidatan and the services behind them, which get the browser through their arguments |
| `src/presets/` | The built-in decks |
| `src/i18n/` | Every text a player can see or hear |
| `src/pages/`, `src/layouts/`, `src/components/`, `src/lib/`, `src/styles/` | The pages, what they share, the list of games and the styles |
| `integrations/` | Build steps: the service worker and the content security policy |
| `redirect/` | A second, small Worker: `jidatan.zaydan.tech` forwards to Jidatan at `games.zaydan.tech`. It is deployed after the site |
| `scripts/` | The drawing and fetching commands above |
| `tests/e2e/` | The browser tests |

`src/layers.test.ts` fails when a layer imports or uses what it should not.

A new game gets a folder of its own next to `src/jidatan/`, a page in `src/pages/<slug>/`, an entry in `src/lib/games.ts` and its texts in `src/i18n/id.ts`.

## License

The source code is licensed under the [MIT License](LICENSE). The card decks, the names of the site and its games, the logo and the icons are not covered by it: all rights reserved, see [CONTENT-NOTICE.md](CONTENT-NOTICE.md). The pictures under `public/preset-img/` belong to neither: each keeps its own license. Fonts and libraries keep their own licenses too, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
