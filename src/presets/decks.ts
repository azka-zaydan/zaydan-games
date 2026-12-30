import type { Deck } from '../core/deck/types';
import dramaBanget from './id/drama-banget';
import fypBanget from './id/fyp-banget';
import jajanMulu from './id/jajan-mulu';
import jalanan from './id/jalanan';
import kostKampusKantor from './id/kost-kampus-kantor';
import peragainAja from './id/peragain-aja';
import semestaPop from './id/semesta-pop';
import viral2026 from './id/viral-2026';
import warga62 from './id/warga-62';

/** The built-in decks without their pictures, in the order they are shown. */
export const PRESET_DECKS: readonly Deck[] = [
  fypBanget,
  viral2026,
  semestaPop,
  jajanMulu,
  warga62,
  jalanan,
  kostKampusKantor,
  peragainAja,
  dramaBanget,
];
