// Version Pokémon : site public, sans mot de passe (choix de Scott le 2026-12-29).
// _routes.json n'envoie ici que /api/* ; tout le reste est servi directement par Cloudflare Pages.
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    // pas d'album partagé, de commentaires ni de scans ici : les scripts masquent ces parties
    if (pathname.startsWith('/api/')) return json({ error: 'storage' }, 503);
    return env.ASSETS.fetch(req);
  },
};
