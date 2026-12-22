// Accès protégé par mot de passe (Cloudflare Pages, mode « advanced » : ce fichier passe avant chaque requête).
// Le mot de passe n'est PAS dans le code : il se règle dans Cloudflare,
// projet > Settings > Variables and Secrets > SITE_PASSWORD (type « Secret »).
// Sans le bon mot de passe, aucune page ni aucune photo n'est servie.
// L'écran revient à CHAQUE chargement de la page (rafraîchir = retaper le mot de passe) :
// le mot de passe donne un laissez-passer à usage unique pour la page, plus un accès aux photos pour la visite en cours.

const COOKIE = 'sp_auth';                   // photos et fichiers : valable jusqu'à la fermeture du navigateur
const PASS = 'sp_pass';                     // page : valable pour un seul chargement
const PUBLIC = new Set(['/login', '/login.html', '/photos/dos-instax-hd.jpg', '/favicon.svg', '/favicon.png', '/favicon.ico', '/apple-touch-icon.png']);

const enc = s => new TextEncoder().encode(s);
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// comparaison sans fuite de temps : on compare les empreintes des deux chaînes
async function egal(a, b) {
  const [x, y] = await Promise.all([hmac('cmp', a), hmac('cmp', b)]);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}
const cookie = (req, name) => {
  const m = (req.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : null;
};
const surPlace = p => (p && p.startsWith('/') && !p.startsWith('//')) ? p : '/';
const redirige = (to, extra = {}) => new Response(null, { status: 303, headers: { Location: to, 'Cache-Control': 'no-store', ...extra } });


// ---------- Album partagé : les amis remplissent les polaroids vides de la trajectoire ----------
// Stockage : un bucket R2 relié au projet sous le nom UPLOADS
// (Cloudflare > projet > Settings > Bindings > Add > R2 bucket, Variable name = UPLOADS).
// Seuls les visiteurs qui ont tapé le mot de passe y accèdent.
const TYPES = {
  photo: /^image\/(jpeg|png|webp|gif|heic|heif|avif)$/,
  video: /^video\/(mp4|quicktime|webm|x-m4v|3gpp)$/,
  note: /^text\/plain(;.*)?$/,
  drawing: /^image\/png$/,
};
const MAX = 95 * 1024 * 1024;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const jetonSuppr = async (pw, key) => (await hmac(pw, 'del:' + key)).slice(0, 32);
const estAdmin = async (req, env) => {
  const c = cookie(req, 'sp_admin');
  return !!(c && env.ADMIN_PASSWORD && await egal(c, await hmac(env.ADMIN_PASSWORD, 'admin-amis')));
};

async function api(req, env, url, pw) {
  const B = env.UPLOADS;
  if (!B) return json({ error: 'storage' }, 503);
  const chemin = url.pathname.replace(/^\/api\/friends\/?/, '');

  // liste de tout ce qui a été ajouté (les mots tapés sont joints directement)
  if (chemin === '' && req.method === 'GET') {
    const objets = []; let cursor;
    do {
      const r = await B.list({ prefix: 'amis/', cursor, include: ['customMetadata', 'httpMetadata'] });
      objets.push(...r.objects); cursor = r.truncated ? r.cursor : undefined;
    } while (cursor);
    const items = await Promise.all(objets.map(async o => {
      const m = o.customMetadata || {};
      const it = { key: o.key, type: m.type, name: decodeURIComponent(m.name || ''), caption: decodeURIComponent(m.caption || ''), slot: m.slot === undefined || m.slot === '' ? -1 : +m.slot, date: m.date || o.uploaded.toISOString(), mime: o.httpMetadata?.contentType || '', size: o.size, w: +m.w || 0, h: +m.h || 0 };
      if (m.type === 'note') { const b = await B.get(o.key); it.text = b ? await b.text() : ''; }
      return it;
    }));
    return json({ items });
  }

  // envoi d'un fichier : PUT /api/friends?type=photo&name=…  (corps = le fichier brut)
  if (chemin === '' && (req.method === 'PUT' || req.method === 'POST')) {
    const type = url.searchParams.get('type') || '';
    const mime = (req.headers.get('Content-Type') || '').toLowerCase();
    if (!TYPES[type] || !TYPES[type].test(mime)) return json({ error: 'type' }, 415);
    const taille = +req.headers.get('Content-Length') || 0;
    if (!taille) return json({ error: 'length' }, 411);
    if (taille > MAX || (type === 'note' && taille > 8000)) return json({ error: 'size' }, 413);
    const name = (url.searchParams.get('name') || '').trim().slice(0, 40);
    const caption = (url.searchParams.get('caption') || '').trim().slice(0, 80);
    const slotIn = url.searchParams.get('slot');
    const slot = slotIn !== null && /^\d{1,4}$/.test(slotIn) ? slotIn : '';
    const key = `amis/${Date.now().toString(36).padStart(9, '0')}-${crypto.randomUUID().slice(0, 8)}`;
    const w = Math.min(99999, +url.searchParams.get('w') || 0) | 0, h = Math.min(99999, +url.searchParams.get('h') || 0) | 0;
    await B.put(key, req.body, {
      httpMetadata: { contentType: mime },
      customMetadata: { type, name: encodeURIComponent(name), caption: encodeURIComponent(caption), slot, date: new Date().toISOString(), w: String(w), h: String(h) },
    });
    return json({ key, del: await jetonSuppr(pw, key) }, 201);
  }

  // Scott (administrateur) : se signale une fois avec ADMIN_PASSWORD, puis peut supprimer n'importe quelle photo
  if (chemin === 'admin') {
    if (req.method === 'GET') return json({ admin: await estAdmin(req, env) });
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    if (!env.ADMIN_PASSWORD) return json({ error: 'admin-unset' }, 503);
    let mdp = '';
    try { mdp = String((await req.json()).password || ''); } catch (_) {}
    if (!(await egal(mdp, env.ADMIN_PASSWORD))) { await new Promise(r => setTimeout(r, 600)); return json({ error: 'forbidden' }, 403); }
    const r = json({ admin: true });
    r.headers.append('Set-Cookie', `sp_admin=${await hmac(env.ADMIN_PASSWORD, 'admin-amis')}; Path=/api; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict`);
    return r;
  }

  // lecture d'un fichier (avec prise en charge des plages, nécessaire aux vidéos sur iPhone)
  const key = 'amis/' + chemin.replace(/^f\//, '');
  if (!/^amis\/[0-9a-z]{9}-[0-9a-f]{8}$/.test(key)) return json({ error: 'not found' }, 404);
  if (req.method === 'GET' || req.method === 'HEAD') {
    const obj = await B.get(key, { range: req.headers, onlyIf: req.headers });
    if (!obj) return new Response('Not found', { status: 404 });
    const h = new Headers();
    obj.writeHttpMetadata(h);
    h.set('ETag', obj.httpEtag);
    h.set('Accept-Ranges', 'bytes');
    h.set('Cache-Control', 'private, max-age=31536000, immutable');
    h.set('X-Content-Type-Options', 'nosniff');
    if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers: h });
    let status = 200;
    if (obj.range && req.headers.has('Range')) {
      const r = obj.range;
      const debut = 'suffix' in r ? obj.size - r.suffix : (r.offset || 0);
      const long = 'suffix' in r ? r.suffix : (r.length ?? obj.size - debut);
      h.set('Content-Range', `bytes ${debut}-${debut + long - 1}/${obj.size}`);
      h.set('Content-Length', String(long));
      status = 206;
    }
    return new Response(req.method === 'HEAD' ? null : obj.body, { status, headers: h });
  }
  // suppression : par la personne qui l'a ajoutée (elle garde le jeton dans son navigateur) ou par Scott (administrateur)
  if (req.method === 'DELETE') {
    const tok = url.searchParams.get('del') || '';
    if (!(await egal(tok, await jetonSuppr(pw, key))) && !(await estAdmin(req, env))) return json({ error: 'forbidden' }, 403);
    await B.delete(key);
    return json({ ok: true });
  }
  return json({ error: 'method' }, 405);
}


// ---------- Réactions emoji et commentaires sous chaque photo (tous les albums) ----------
// Un fichier JSON par photo dans R2 : social/<id>.json = { r: { emoji: { uid: prénom } }, c: [ { id, uid, name, text, date } ] }
// uid = identifiant aléatoire gardé dans le navigateur (en-tête X-SP-Uid) ; on n'en garde que l'empreinte.
const idSocial = id => /^[A-Za-z0-9._\/-]{1,120}$/.test(id) ? 'social/' + id.replace(/\//g, '~') + '.json' : null;
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u200d\ufe0f\u20e3#*0-9]|\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}])+$/u;
async function lireSocial(B, cle) { const o = await B.get(cle); if (!o) return { r: {}, c: [] }; try { const d = await o.json(); return { r: d.r || {}, c: d.c || [] }; } catch (_) { return { r: {}, c: [] }; } }
function vueSocial(d, moi) {
  const reactions = Object.entries(d.r).map(([e, qui]) => ({ e, n: Object.keys(qui).length, mine: !!qui[moi], names: Object.values(qui).filter(Boolean).slice(0, 12) }))
    .filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  const comments = d.c.map(c => ({ id: c.id, name: c.name, text: c.text, date: c.date, mine: c.uid === moi }));
  return { reactions, comments };
}
async function social(req, env, url) {
  const B = env.UPLOADS;
  if (!B) return json({ error: 'storage' }, 503);
  const uidBrut = (req.headers.get('X-SP-Uid') || '').slice(0, 64);
  const moi = /^[A-Za-z0-9-]{8,64}$/.test(uidBrut) ? (await hmac('uid', uidBrut)).slice(0, 20) : '';
  const id = decodeURIComponent(url.pathname.replace(/^\/api\/social\/?/, ''));
  // compteurs de plusieurs photos à la fois : GET /api/social?ids=a,b,c
  if (!id && req.method === 'GET') {
    const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean).slice(0, 200);
    const out = {};
    await Promise.all(ids.map(async i => { const cle = idSocial(i); if (!cle) return; const d = await lireSocial(B, cle); const n = Object.values(d.r).reduce((t, q) => t + Object.keys(q).length, 0); if (n || d.c.length) out[i] = { r: n, c: d.c.length }; }));
    return json(out);
  }
  const cle = idSocial(id);
  if (!cle) return json({ error: 'id' }, 400);
  if (req.method === 'GET') return json(vueSocial(await lireSocial(B, cle), moi));
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!moi) return json({ error: 'uid' }, 400);
  let b = {}; try { b = await req.json(); } catch (_) {}
  const nom = String(b.name || '').trim().slice(0, 40);
  const d = await lireSocial(B, cle);
  if (b.action === 'react') {
    const e = String(b.e || '').slice(0, 32);
    if (!EMOJI.test(e)) return json({ error: 'emoji' }, 400);
    const qui = d.r[e] || (d.r[e] = {});
    if (qui[moi] !== undefined) delete qui[moi]; else qui[moi] = nom;
    if (!Object.keys(qui).length) delete d.r[e];
    if (Object.keys(d.r).length > 60) return json({ error: 'full' }, 400);
  } else if (b.action === 'comment') {
    const text = String(b.text || '').trim().slice(0, 500);
    if (!text) return json({ error: 'text' }, 400);
    if (d.c.length >= 300) return json({ error: 'full' }, 400);
    d.c.push({ id: crypto.randomUUID().slice(0, 8), uid: moi, name: nom, text, date: new Date().toISOString() });
  } else if (b.action === 'delete') {
    const k = d.c.findIndex(c => c.id === b.cid);
    if (k < 0) return json({ error: 'not found' }, 404);
    if (d.c[k].uid !== moi && !(await estAdmin(req, env))) return json({ error: 'forbidden' }, 403);
    d.c.splice(k, 1);
  } else return json({ error: 'action' }, 400);
  await B.put(cle, JSON.stringify(d), { httpMetadata: { contentType: 'application/json' } });
  return json(vueSocial(d, moi));
}


// ---------- Scans ajoutés par Scott lui-même (page « Add scans », ?scans) ----------
// Le navigateur découpe les polaroids d'une page scannée ; chaque polaroid arrive ici en deux tailles
// (pleine 1250x1990 et miniature 540x860). Index : scans/index.json = { albums: [...], photos: [...] }.
// Lecture : tout visiteur qui a le mot de passe ; écriture : seulement Scott (cookie admin).
const lireIndex = async B => { const o = await B.get('scans/index.json'); if (!o) return { albums: [], photos: [] }; try { const d = await o.json(); return { albums: d.albums || [], photos: d.photos || [] }; } catch (_) { return { albums: [], photos: [] }; } };
const ecrireIndex = (B, d) => B.put('scans/index.json', JSON.stringify(d), { httpMetadata: { contentType: 'application/json' } });
const court = (v, n) => String(v || '').trim().slice(0, n);
async function scans(req, env, url) {
  const B = env.UPLOADS;
  if (!B) return json({ error: 'storage' }, 503);
  const chemin = url.pathname.replace(/^\/api\/scans\/?/, '');
  if (chemin === '' && req.method === 'GET') return json(await lireIndex(B));
  // fichiers : GET /api/scans/f/<id>.jpg ou /api/scans/f/<id>-mini.jpg
  const f = chemin.match(/^f\/([0-9a-z]{9}-[0-9a-f]{8}(?:-mini)?\.jpg)$/);
  if (f && (req.method === 'GET' || req.method === 'HEAD')) {
    const obj = await B.get('scans/f/' + f[1]);
    if (!obj) return new Response('Not found', { status: 404 });
    const h = new Headers(); obj.writeHttpMetadata(h);
    h.set('Cache-Control', 'private, max-age=31536000, immutable'); h.set('X-Content-Type-Options', 'nosniff');
    return new Response(req.method === 'HEAD' ? null : obj.body, { headers: h });
  }
  if (!(await estAdmin(req, env))) return json({ error: 'forbidden' }, 403);
  // nouvel album : POST /api/scans/album { titre, lieu, date }
  if (chemin === 'album' && req.method === 'POST') {
    let b = {}; try { b = await req.json(); } catch (_) {}
    const titre = court(b.titre, 40); if (!titre) return json({ error: 'titre' }, 400);
    const d = await lireIndex(B);
    let id = titre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'album';
    const pris = new Set([...d.albums.map(a => a.id), ...(b.existants || []).map(String)]);
    for (let k = 2; pris.has(id); k++) id = id.replace(/-\d+$/, '') + '-' + k;
    const a = { id, titre, lieu: court(b.lieu, 40), date: court(b.date, 10), trajectoire: ['ruban', 'vague', 'canal', 'spirale'].includes(b.trajectoire) ? b.trajectoire : 'ruban' };
    d.albums.push(a); await ecrireIndex(B, d);
    return json(a, 201);
  }
  // un polaroid : PUT /api/scans/photo?album=…&lieu=…&date=…&legende=…  corps = JPEG pleine taille
  //               puis PUT /api/scans/photo/<id>/mini  corps = JPEG miniature
  if (chemin === 'photo' && req.method === 'PUT') {
    if ((req.headers.get('Content-Type') || '') !== 'image/jpeg') return json({ error: 'type' }, 415);
    const taille = +req.headers.get('Content-Length') || 0;
    if (!taille || taille > 15 * 1024 * 1024) return json({ error: 'size' }, 413);
    const album = court(url.searchParams.get('album'), 40);
    if (!/^[a-z0-9-]{1,40}$/.test(album)) return json({ error: 'album' }, 400);
    const id = `${Date.now().toString(36).padStart(9, '0')}-${crypto.randomUUID().slice(0, 8)}`;
    await B.put(`scans/f/${id}.jpg`, req.body, { httpMetadata: { contentType: 'image/jpeg' } });
    const d = await lireIndex(B);
    const ph = { id, album, fichier: `scans/${id}.jpg`, url: `/api/scans/f/${id}.jpg`, mini: `/api/scans/f/${id}-mini.jpg`,
      lieu: court(url.searchParams.get('lieu'), 40), date: court(url.searchParams.get('date'), 10), legende: court(url.searchParams.get('legende'), 80), ajout: new Date().toISOString() };
    d.photos.push(ph); await ecrireIndex(B, d);
    return json(ph, 201);
  }
  const mini = chemin.match(/^photo\/([0-9a-z]{9}-[0-9a-f]{8})\/mini$/);
  if (mini && req.method === 'PUT') {
    if ((req.headers.get('Content-Type') || '') !== 'image/jpeg') return json({ error: 'type' }, 415);
    const taille = +req.headers.get('Content-Length') || 0;
    if (!taille || taille > 4 * 1024 * 1024) return json({ error: 'size' }, 413);
    await B.put(`scans/f/${mini[1]}-mini.jpg`, req.body, { httpMetadata: { contentType: 'image/jpeg' } });
    return json({ ok: true });
  }
  // modifier la légende / supprimer : PATCH ou DELETE /api/scans/photo/<id>
  const une = chemin.match(/^photo\/([0-9a-z]{9}-[0-9a-f]{8})$/);
  if (une && (req.method === 'DELETE' || req.method === 'PATCH')) {
    const d = await lireIndex(B);
    const k = d.photos.findIndex(p => p.id === une[1]);
    if (k < 0) return json({ error: 'not found' }, 404);
    if (req.method === 'PATCH') {
      let b = {}; try { b = await req.json(); } catch (_) {}
      for (const [c, n] of [['legende', 80], ['lieu', 40], ['date', 10]]) if (b[c] !== undefined) d.photos[k][c] = court(b[c], n);
    } else {
      d.photos.splice(k, 1);
      await B.delete([`scans/f/${une[1]}.jpg`, `scans/f/${une[1]}-mini.jpg`]);
    }
    await ecrireIndex(B, d);
    return json({ ok: true });
  }
  return json({ error: 'method' }, 405);
}


// ---------- Playlist partagée : Apple Music (choix de Scott le 2026-12-22, à la place de Spotify) ----------
// La playlist collaborative de Scott est publique : on lit sa page music.apple.com (liste des morceaux),
// puis l'API publique iTunes donne pour chaque morceau un extrait de 30 s (previewUrl), sans compte ni clé.
// Les amis ajoutent des morceaux dans l'app Apple Music avec le lien d'invitation.
const APPLE_MUSIC = {
  playlist: 'https://music.apple.com/fr/playlist/scotts-polaroids/pl.u-qxylKg6u8a2yjP',
  invite: 'https://music.apple.com/fr/playlist/pl.u-qxylKg6u8a2yjP?a=join&it=qK8wQv7cxGmoKAhnXbAl',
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
  return new Response(JSON.stringify({ playlist: APPLE_MUSIC.playlist, invite: APPLE_MUSIC.invite, tracks, debug: { lus: pistes.length, extraits: Object.keys(ex).length, itunes: etat } }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=60' },
  });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const pw = env.SITE_PASSWORD;
    if (!pw) return new Response('Le mot de passe du site n\u2019est pas encore r\u00e9gl\u00e9 (SITE_PASSWORD).', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    const jeton = await hmac(pw, 'scottspolaroids-v2');
    const jetonPage = await hmac(pw, 'scottspolaroids-page-v2');

    // envoi du formulaire
    if (url.pathname === '/login' && req.method === 'POST') {
      const form = await req.formData();
      const suite = surPlace(String(form.get('next') || '/'));
      if (await egal(String(form.get('password') || ''), pw)) {
        const h = new Headers({ Location: suite, 'Cache-Control': 'no-store' });
        h.append('Set-Cookie', `${COOKIE}=${jeton}; Path=/; HttpOnly; Secure; SameSite=Lax`);
        h.append('Set-Cookie', `${PASS}=${jetonPage}; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Lax`);
        return new Response(null, { status: 303, headers: h });
      }
      await new Promise(r => setTimeout(r, 600));   // freine les essais en rafale
      return redirige(`/login?e=1&next=${encodeURIComponent(suite)}`);
    }

    const ok = cookie(req, COOKIE) === jeton;
    if (url.pathname === '/api/music') {
      if (!ok) return json({ error: 'auth' }, 401);
      try { return await musique(); } catch (e) { return json({ error: 'apple', playlist: APPLE_MUSIC.playlist, invite: APPLE_MUSIC.invite, tracks: [] }, 502); }
    }
    if (url.pathname.startsWith('/api/scans')) {
      if (!ok) return json({ error: 'auth' }, 401);
      return scans(req, env, url);
    }
    if (url.pathname.startsWith('/api/social')) {
      if (!ok) return json({ error: 'auth' }, 401);
      return social(req, env, url);
    }
    if (url.pathname.startsWith('/api/friends')) {
      if (!ok) return json({ error: 'auth' }, 401);
      return api(req, env, url, pw);
    }
    if (url.pathname === '/login' || url.pathname === '/login.html') {
      const res = await env.ASSETS.fetch(new Request(new URL('/login', url), req));
      const out = new Response(res.body, res); out.headers.set('Cache-Control', 'no-store');
      return out;
    }
    // la page elle-même : il faut le laissez-passer, qui est aussitôt effacé
    const estPage = req.method === 'GET' && (req.headers.get('Accept') || '').includes('text/html')
      && (url.pathname === '/' || url.pathname.endsWith('.html') || !url.pathname.split('/').pop().includes('.'));
    if (estPage) {
      if (cookie(req, PASS) !== jetonPage) return redirige(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
      const res = await env.ASSETS.fetch(req);
      // le serveur a déjà vérifié : on le signale à la page pour qu'elle n'affiche pas son propre écran
      const marquee = new HTMLRewriter().on('html', { element(el) { el.setAttribute('data-gate', 'server'); } }).transform(res);
      const out = new Response(marquee.body, marquee);
      out.headers.set('Cache-Control', 'no-store');
      out.headers.append('Set-Cookie', `${PASS}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
      return out;
    }
    if (ok || PUBLIC.has(url.pathname)) {
      const res = await env.ASSETS.fetch(req);
      if (!ok) return res;
      const out = new Response(res.body, res);
      out.headers.set('Cache-Control', 'private, max-age=300');   // pas de copie dans un cache partagé
      return out;
    }
    const accepteHtml = (req.headers.get('Accept') || '').includes('text/html');
    if (req.method === 'GET' && accepteHtml) return redirige(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
    return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  },
};
