// Version Pokémon : site public, sans mot de passe (choix de Scott le 2026-12-29).
// _routes.json n'envoie ici que /api/* ; tout le reste est servi directement par Cloudflare Pages.
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

// ---------- Playlist partagée : Apple Music (choix de Scott le 2026-12-22, à la place de Spotify) ----------
// La playlist collaborative de Scott est publique : on lit sa page music.apple.com (liste des morceaux),
// puis l'API publique iTunes donne pour chaque morceau un extrait de 30 s (previewUrl), sans compte ni clé.
// Le lien d'invitation n'est pas repris ici : cette version est publique.
const APPLE_MUSIC = {
  playlist: 'https://music.apple.com/fr/playlist/scotts-polaroids/pl.u-qxylKg6u8a2yjP',
};
const NAV = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', 'Accept-Language': 'fr,en;q=0.8' };

async function morceauxPlaylist() {
  const r = await fetch(APPLE_MUSIC.playlist, { headers: NAV, cf: { cacheTtl: 300, cacheEverything: true } });
  if (!r.ok) throw new Error('apple ' + r.status);
  const html = await r.text();
  const m = html.match(/<script type="application\/json" id="serialized-server-data">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('format');
  const d = JSON.parse(m[1]);
  const sections = (d.data && d.data[0] && d.data[0].data && d.data[0].data.sections) || [];
  const out = [];
  for (const sec of sections) {
    if (sec.itemKind !== 'trackLockup') continue;
    for (const it of sec.items || []) {
      const id = it.contentDescriptor && it.contentDescriptor.identifiers && it.contentDescriptor.identifiers.storeAdamID;
      if (!id || !/^\d+$/.test(id)) continue;
      const art = it.artwork && it.artwork.dictionary && it.artwork.dictionary.url;
      out.push({
        id, title: it.title || '',
        artist: (it.subtitleLinks || []).map(l => l.title).join(', '),
        image: art ? art.replace('{w}x{h}', '300x300').replace('{f}', 'jpg') : '',
        url: it.contentDescriptor.url || '',
      });
    }
  }
  return out;
}
async function extraits(ids) {
  const res = {}; let etat = 0;
  for (let i = 0; i < ids.length; i += 150) {
    try {
      const r = await fetch('https://itunes.apple.com/lookup?country=fr&id=' + ids.slice(i, i + 150).join(','), { headers: NAV, cf: { cacheTtl: 3600, cacheEverything: true } });
      etat = r.status;
      if (!r.ok) continue;
      const j = await r.json();
      for (const t of j.results || []) if (t.trackId && t.previewUrl) res[String(t.trackId)] = { preview: t.previewUrl, image: t.artworkUrl100 ? t.artworkUrl100.replace('100x100', '300x300') : '' };
    } catch (_) { etat = -1; }
  }
  return { res, etat };
}
async function musique() {
  const pistes = await morceauxPlaylist();
  const { res: ex, etat } = await extraits(pistes.map(p => p.id));
  // si iTunes ne répond pas au serveur, le navigateur ira chercher les extraits lui-même (musique.js)
  const tracks = pistes.map(p => ex[p.id] ? { ...p, preview: ex[p.id].preview, image: p.image || ex[p.id].image } : p);
  return new Response(JSON.stringify({ playlist: APPLE_MUSIC.playlist, tracks, debug: { lus: pistes.length, extraits: Object.keys(ex).length, itunes: etat } }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' },
  });
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/music') {
      try { return await musique(); } catch (_) { return json({ error: 'apple', playlist: APPLE_MUSIC.playlist, tracks: [] }, 502); }
    }
    // pas d'album partagé, de commentaires ni de scans ici : les scripts masquent ces parties
    if (pathname.startsWith('/api/')) return json({ error: 'storage' }, 503);
    return env.ASSETS.fetch(req);
  },
};
