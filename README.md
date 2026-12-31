# zaydan games

A small hub of browser party games for playing with friends in the same room. Open a page and play: no install and no account. The interface is in Indonesian. The site is static and lives at [games.zaydan.tech](https://games.zaydan.tech).

## Stack

- [Astro](https://astro.build) with static output, and [Svelte](https://svelte.dev) for interactive parts
- [Tailwind CSS](https://tailwindcss.com)
- TypeScript
- [Vitest](https://vitest.dev) for unit tests

## Commands

Requires Node 24 or newer and pnpm. Run `pnpm install` once first.

| Command | What it does |
|---|---|
| `pnpm dev` | Start the dev server |
| `pnpm test` | Run the unit tests |
| `pnpm check` | Type-check the project |
| `pnpm build` | Build the site into `dist/` |
| `pnpm preview` | Serve the built `dist/` locally through `wrangler dev` on port 8788 |
| `pnpm og` | Draw the pictures that a chat app shows with a link to the site |
| `pnpm photos` | Fetch the pictures of the built-in decks from Wikimedia Commons and write their credits |
| `pnpm test:e2e` | Run the browser tests against the built site (run `pnpm build` first) |

The GIF search needs `PUBLIC_KLIPY_KEY` and `PUBLIC_GIPHY_KEY` in `.env` when the site is built. For running the tests any made-up value will do, because the tests answer every request themselves.

## License

The source code is licensed under the [MIT License](LICENSE). The card decks, the names of the site and its games, the logo and the icons are not covered by it: all rights reserved, see [CONTENT-NOTICE.md](CONTENT-NOTICE.md). The pictures under `public/preset-img/` belong to neither: each keeps its own license. Fonts and libraries keep their own licenses too, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
