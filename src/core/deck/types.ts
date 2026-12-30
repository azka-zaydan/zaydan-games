export type PlayStyle = 'jelasin' | 'peragain';

export type GifProvider = 'klipy' | 'giphy';

export type CardMedia =
  | { kind: 'photo'; mediaId: string }
  | { kind: 'wiki'; mediaId: string }
  | { kind: 'preset'; file: string } // a path under /preset-img/, e.g. "jajan-mulu/rendang.webp"
  | { kind: 'gif'; provider: GifProvider; id: string };

export interface Card {
  id: string;
  text: string;
  media?: CardMedia;
  author?: string;
}

export interface Deck {
  id: string;
  name: string;
  style: PlayStyle;
  createdAt: number;
  updatedAt: number;
  cards: readonly Card[];
}

/** One card as it sits in a session's pile. `key` is unique within the pile. */
export interface PileCard {
  key: string;
  text: string;
  media?: CardMedia;
  style: PlayStyle;
  authors: readonly string[];
}
