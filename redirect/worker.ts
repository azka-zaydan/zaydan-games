// A second Worker, and no part of the site's build: it gives the game an address of its own that is short to say.
// It lives outside src/ because it shares no code with the site, so the rules of the layers do not reach it.
// It only forwards. Serving the game on a second origin would give every player an empty list of decks there.

const GAME = 'https://games.zaydan.tech/jidatan/';

/**
 * The path is dropped and the query is kept. A fragment such as `#d=…` never reaches a server, and a browser carries
 * it over a redirect to an address without one, so a shared link written with the short host still opens its deck.
 */
export function forward(url: URL): Response {
  return new Response(null, {
    // Not 301: a browser remembers that one, and where the short address leads may change.
    status: 302,
    headers: {
      Location: GAME + url.search,
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
    },
  });
}

export default {
  fetch(request: Request): Response {
    return forward(new URL(request.url));
  },
};
