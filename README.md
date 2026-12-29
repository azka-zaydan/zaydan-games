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
