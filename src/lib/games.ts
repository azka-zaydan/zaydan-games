import type { MessageKey } from '../i18n';

export type GameStatus = 'ready' | 'wip';

export interface GameEntry {
  slug: string;
  titleKey: MessageKey;
  blurbKey: MessageKey;
  status: GameStatus;
}

export const GAMES: readonly GameEntry[] = [
  {
    slug: 'jidatan',
    titleKey: 'game.jidatan.title',
    blurbKey: 'game.jidatan.blurb',
    status: 'ready',
  },
];

export function gamePath(g: GameEntry): string {
  return `/${g.slug}/`;
}
