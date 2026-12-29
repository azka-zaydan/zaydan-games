import type { PileCard } from '../deck/types';

// `player` is null when the session has no named players.
export function canReceive(card: PileCard, player: string | null): boolean {
  return player === null || !card.authors.includes(player);
}

export function drawFor(pile: readonly PileCard[], player: string | null): { card: PileCard; rest: PileCard[] } | null {
  const index = pile.findIndex((card) => canReceive(card, player));
  const card = pile[index];
  if (!card) return null;
  return { card, rest: pile.filter((_, i) => i !== index) };
}

// The first player from `from` onwards, wrapping, who can receive a card. Without players it is always 0.
export function nextTurn(pile: readonly PileCard[], players: readonly string[], from: number): number | null {
  if (players.length === 0) return pile.length > 0 ? 0 : null;
  for (let step = 0; step < players.length; step++) {
    const index = (from + step) % players.length;
    const player = players[index];
    if (player !== undefined && pile.some((card) => canReceive(card, player))) return index;
  }
  return null;
}
