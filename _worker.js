// Accès protégé par mot de passe (Cloudflare Pages, mode « advanced » : ce fichier passe avant chaque requête).
// Le mot de passe n'est PAS dans le code : il se règle dans Cloudflare,
// projet > Settings > Variables and Secrets > SITE_PASSWORD (type « Secret »).
// Sans le bon mot de passe, aucune page ni aucune photo n'est servie.
// L'écran revient à CHAQUE chargement de la page (rafraîchir = retaper le mot de passe) :
// le mot de passe donne un laissez-passer à usage unique pour la page, plus un accès aux photos pour la visite en cours.

const COOKIE = 'sp_auth';                   // photos et fichiers : valable jusqu'à la fermeture du navigateur
const PASS = 'sp_pass';                     // page : valable pour un seul chargement
const PUBLIC = new Set(['/login', '/login.html', '/photos/dos-instax-hd.jpg']);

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
    r.headers.append('Set-Cookie', `sp_admin=${await hmac(env.ADMIN_PASSWORD, 'admin-amis')}; Path=/api/friends; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict`);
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


// ---------- Playlist Spotify partagée (album partagé) ----------
// Réglages Cloudflare (Settings > Variables and Secrets) : SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET (secret),
// ADMIN_PASSWORD (secret, différent du mot de passe du site : sert seulement à relier le compte Spotify de Scott).
// Scott relie son compte une fois sur /spotify-setup ; le site garde ses jetons et l'id de la playlist dans R2 (spotify/).
// Les amis cherchent et ajoutent des titres sans compte Spotify : le serveur les ajoute à la playlist de Scott.
const SP_AUTH = 'spotify/auth.json';
const SP_SCOPES = 'playlist-modify-public playlist-modify-private playlist-read-private';
const SP_NOM_PLAYLIST = "Scott's Polaroids · Shared album";
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (titre, corps) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titre)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0a;color:#e9e7e1;font:15px/1.5 system-ui,sans-serif}main{width:min(380px,90vw)}h1{font-size:20px;font-weight:500}input,button{font:inherit;padding:10px 14px;border-radius:8px;border:1px solid #333;background:#161614;color:inherit;width:100%;box-sizing:border-box;margin-top:8px}button{background:#1ed760;color:#000;border:0;font-weight:600;cursor:pointer}a{color:#1ed760}p{color:#8a8780}</style></head><body><main>${corps}</main></body></html>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

async function spLire(B) { const o = await B.get(SP_AUTH); return o ? o.json() : null; }
async function spEcrire(B, a) { await B.put(SP_AUTH, JSON.stringify(a), { httpMetadata: { contentType: 'application/json' } }); }
async function spJeton(env, corps) {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + btoa(env.SPOTIFY_CLIENT_ID + ':' + env.SPOTIFY_CLIENT_SECRET) },
    body: new URLSearchParams(corps),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('token ' + (j.error || r.status)), { code: j.error });
  return j;
}
// jeton d'accès valide (rafraîchi si besoin) ; null si le compte n'est pas (ou plus) relié
async function spAcces(env) {
  const B = env.UPLOADS, a = await spLire(B);
  if (!a || !a.refresh_token) return null;
  if (a.access_token && a.expires_at > Date.now() + 60000) return a;
  try {
    const j = await spJeton(env, { grant_type: 'refresh_token', refresh_token: a.refresh_token });
    a.access_token = j.access_token; a.expires_at = Date.now() + j.expires_in * 1000;
    if (j.refresh_token) a.refresh_token = j.refresh_token;
    await spEcrire(B, a);
    return a;
  } catch (e) {
    if (e.code === 'invalid_grant') { a.refresh_token = ''; a.expire = true; await spEcrire(B, a); return null; }   // à relier de nouveau (tous les 6 mois)
    throw e;
  }
}
const spApi = (a, chemin, init = {}) => fetch('https://api.spotify.com/v1' + chemin, { ...init, headers: { Authorization: 'Bearer ' + a.access_token, 'Content-Type': 'application/json', ...(init.headers || {}) } });

async function musique(req, env, url, pw) {
  const B = env.UPLOADS;
  const pret = !!(B && env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET);
  const chemin = url.pathname.replace(/^\/api\/music\/?/, '');
  if (!pret) return json({ configured: false, connected: false, tracks: [] });

  if (chemin === '' && req.method === 'GET') {
    const a = await spLire(B);
    const objets = []; let cursor;
    do { const r = await B.list({ prefix: 'spotify/t/', cursor, include: ['customMetadata'] }); objets.push(...r.objects); cursor = r.truncated ? r.cursor : undefined; } while (cursor);
    const d = v => { try { return decodeURIComponent(v || ''); } catch (_) { return ''; } };
    const tracks = objets.map(o => { const m = o.customMetadata || {}; return { uri: m.uri, title: d(m.title), artist: d(m.artist), image: m.image || '', name: d(m.name), date: m.date || '' }; })
      .sort((x, y) => (x.date < y.date ? -1 : 1));
    return json({ configured: true, connected: !!(a && a.refresh_token), playlist: a && a.playlist_id ? { id: a.playlist_id, url: 'https://open.spotify.com/playlist/' + a.playlist_id } : null, tracks });
  }
  if (chemin === 'search' && req.method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    if (!q) return json({ results: [] });
    const a = await spAcces(env);
    if (!a) return json({ error: 'not connected' }, 409);
    const r = await spApi(a, '/search?' + new URLSearchParams({ q, type: 'track', limit: '10' }));
    if (!r.ok) return json({ error: 'spotify ' + r.status }, 502);
    const j = await r.json();
    const results = (j.tracks?.items || []).filter(Boolean).map(t => ({
      uri: t.uri, title: t.name, artist: (t.artists || []).map(x => x.name).join(', '),
      image: (t.album?.images || []).slice(-1)[0]?.url || (t.album?.images || [])[0]?.url || '', ms: t.duration_ms,
    }));
    return json({ results });
  }
  if (chemin === 'add' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const uri = String(b.uri || '');
    if (!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri)) return json({ error: 'uri' }, 400);
    const a = await spAcces(env);
    if (!a || !a.playlist_id) return json({ error: 'not connected' }, 409);
    const id = uri.split(':')[2];
    const deja = await B.list({ prefix: 'spotify/t/', include: ['customMetadata'] });
    if (deja.objects.some(o => o.customMetadata?.uri === uri)) return json({ error: 'duplicate' }, 409);
    const r = await spApi(a, `/playlists/${a.playlist_id}/items`, { method: 'POST', body: JSON.stringify({ uris: [uri] }) });
    if (!r.ok) return json({ error: 'spotify ' + r.status }, 502);
    const image = /^https:\/\/i\.scdn\.co\/image\/[A-Za-z0-9]+$/.test(b.image || '') ? b.image : '';
    const meta = { uri, title: encodeURIComponent(String(b.title || '').slice(0, 120)), artist: encodeURIComponent(String(b.artist || '').slice(0, 120)), image, name: encodeURIComponent(String(b.name || '').trim().slice(0, 40)), date: new Date().toISOString() };
    await B.put(`spotify/t/${Date.now().toString(36).padStart(9, '0')}-${id}`, '', { customMetadata: meta });
    return json({ ok: true }, 201);
  }
  return json({ error: 'not found' }, 404);
}

// relier le compte Spotify de Scott (une fois, puis tous les 6 mois quand Spotify le redemande)
async function spotifySetup(req, env, url) {
  if (!env.UPLOADS || !env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET || !env.ADMIN_PASSWORD)
    return page('Spotify', '<h1>Spotify isn’t set up yet</h1><p>Add SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET and ADMIN_PASSWORD in Cloudflare, plus the R2 binding UPLOADS, then redeploy.</p>');
  const retour = url.origin + '/spotify-setup/callback';
  if (url.pathname === '/spotify-setup' && req.method === 'GET') {
    const a = await spLire(env.UPLOADS);
    const etat = a && a.refresh_token ? `<p>Connected. Playlist: <a href="https://open.spotify.com/playlist/${esc(a.playlist_id)}" target="_blank" rel="noopener">open in Spotify</a>. You can connect again to switch account.</p>` : a && a.expire ? '<p>Spotify asked to connect again (it does every 6 months).</p>' : '<p>Not connected yet.</p>';
    return page('Connect Spotify', `<h1>Shared playlist</h1>${etat}<form method="post"><input type="password" name="admin" placeholder="Admin password" autocomplete="current-password" required><button>Connect my Spotify</button></form>`);
  }
  if (url.pathname === '/spotify-setup' && req.method === 'POST') {
    const f = await req.formData();
    if (!(await egal(String(f.get('admin') || ''), env.ADMIN_PASSWORD))) { await new Promise(r => setTimeout(r, 600)); return page('Connect Spotify', '<h1>Wrong password</h1><p><a href="/spotify-setup">Try again</a></p>'); }
    const state = crypto.randomUUID();
    const q = new URLSearchParams({ response_type: 'code', client_id: env.SPOTIFY_CLIENT_ID, scope: SP_SCOPES, redirect_uri: retour, state, show_dialog: 'true' });
    return new Response(null, { status: 303, headers: { Location: 'https://accounts.spotify.com/authorize?' + q, 'Set-Cookie': `sp_state=${await hmac(env.ADMIN_PASSWORD, state)}.${state}; Path=/spotify-setup; Max-Age=600; HttpOnly; Secure; SameSite=Lax`, 'Cache-Control': 'no-store' } });
  }
  if (url.pathname === '/spotify-setup/callback') {
    const [sig, state] = (cookie(req, 'sp_state') || '.').split('.');
    if (!state || state !== url.searchParams.get('state') || sig !== await hmac(env.ADMIN_PASSWORD, state)) return page('Spotify', '<h1>That didn’t work</h1><p><a href="/spotify-setup">Start again</a></p>');
    if (url.searchParams.get('error')) return page('Spotify', '<h1>Cancelled</h1><p><a href="/spotify-setup">Start again</a></p>');
    const j = await spJeton(env, { grant_type: 'authorization_code', code: url.searchParams.get('code') || '', redirect_uri: retour });
    const B = env.UPLOADS, ancien = await spLire(B);
    const a = { refresh_token: j.refresh_token, access_token: j.access_token, expires_at: Date.now() + j.expires_in * 1000, playlist_id: ancien?.playlist_id || '' };
    const moi = await (await spApi(a, '/me')).json().catch(() => ({}));
    if (!a.playlist_id || (ancien?.owner && ancien.owner !== moi.id)) {
      const r = await spApi(a, '/me/playlists', { method: 'POST', body: JSON.stringify({ name: SP_NOM_PLAYLIST, public: true, description: 'Songs added by friends on Scott’s Polaroids.' }) });
      if (!r.ok) return page('Spotify', `<h1>Couldn’t create the playlist</h1><p>Spotify answered ${r.status}. A Spotify Premium account is required for the app owner.</p>`);
      a.playlist_id = (await r.json()).id;
    }
    a.owner = moi.id || '';
    await spEcrire(B, a);
    return page('Spotify', `<h1>Connected</h1><p>The shared playlist is ready: <a href="https://open.spotify.com/playlist/${esc(a.playlist_id)}" target="_blank" rel="noopener">open in Spotify</a>.</p><p><a href="/?album=friends">Back to the album</a></p>`);
  }
  return page('Spotify', '<h1>Not found</h1>');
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
    if (url.pathname === '/spotify-setup' || url.pathname === '/spotify-setup/callback') {
      if (!ok) return redirige(`/login?next=${encodeURIComponent('/spotify-setup')}`);
      return spotifySetup(req, env, url);
    }
    if (url.pathname.startsWith('/api/music')) {
      if (!ok) return json({ error: 'auth' }, 401);
      try { return await musique(req, env, url, pw); } catch (e) { return json({ error: 'spotify' }, 502); }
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
