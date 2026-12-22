/* Album partagé : la trajectoire est faite de polaroids vides que les amis remplissent.
 * Clic sur un polaroid vide → il s'ouvre en grand → « Add a photo » → la photo choisie devient
 * un polaroid (cadre d'un vrai scan Instax), se développe, puis s'enregistre à cette place.
 * Sur le site Cloudflare, tout est stocké dans le bucket R2 « UPLOADS » (routes /api/friends de _worker.js).
 * Dans l'aperçu Claude, il n'y a pas de serveur : ce qu'on ajoute reste dans ce navigateur (IndexedDB). */
(() => {
  const surLeSite = () => document.documentElement.dataset.gate === 'server';
  const jouer = (...a) => { try { Sons.jouer(...a); } catch (_) {} };
  const VIDES_MIN = 24, VIDES_EN_PLUS = 6;            // polaroids vides au départ, et toujours au moins 6 de libres
  // cadre : 1250 x 1990 px, fenêtre de la photo (mesurée sur les scans)
  const CW = 1250, CH = 1990, FX = 83, FY = 163, FW = 1090, FH = 1468;

  /* ---------- Stockage ---------- */
  const lireMiens = () => { try { return JSON.parse(localStorage.getItem('sp_mine') || '{}'); } catch (_) { return {}; } };
  const garderMien = (key, del) => { const m = lireMiens(); m[key] = del; try { localStorage.setItem('sp_mine', JSON.stringify(m)); } catch (_) {} };

  const serveur = {
    local: false,
    async liste() {
      const r = await fetch('/api/friends', { credentials: 'same-origin', cache: 'no-store' });
      if (r.status === 503) throw Object.assign(new Error('storage'), { code: 'storage' });
      if (!r.ok) throw new Error('list ' + r.status);
      return (await r.json()).items || [];
    },
    url: it => '/api/friends/f/' + it.key.slice(5),
    ajouter(blob, meta, progres) {
      return new Promise((ok, ko) => {
        const q = new URLSearchParams({ type: 'photo', name: meta.name || '', caption: meta.caption || '', slot: meta.slot, w: CW, h: CH });
        const x = new XMLHttpRequest();
        x.open('PUT', '/api/friends?' + q);
        x.setRequestHeader('Content-Type', blob.type);
        x.upload.onprogress = e => progres && progres(e.loaded / blob.size);
        x.onload = () => {
          if (x.status === 201) { try { ok(JSON.parse(x.responseText)); } catch (e) { ko(e); } }
          else ko(Object.assign(new Error('upload ' + x.status), { status: x.status }));
        };
        x.onerror = () => ko(new Error('network'));
        x.send(blob);
      });
    },
  };
  const local = (() => {
    let db = null; const urls = new Map();
    const ouvrir = () => db || (db = new Promise((ok, ko) => {
      const r = indexedDB.open('sp-amis', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'key' });
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    }));
    const tx = async (mode, f) => { const d = await ouvrir(); return new Promise((ok, ko) => { const t = d.transaction('items', mode); const r = f(t.objectStore('items')); t.oncomplete = () => ok(r && r.result); t.onerror = () => ko(t.error); }); };
    return {
      local: true,
      async liste() {
        // 2026-12-21 : Scott a demandé de vider l'album partagé (photos d'essai) : une seule fois
        try { if (!localStorage.getItem('sp_amis_vide1')) { await tx('readwrite', s => s.clear()); localStorage.setItem('sp_amis_vide1', '1'); } } catch (_) {}
        const tous = await tx('readonly', s => s.getAll());
        return (tous || []).map(o => {
          if (o.blob && !urls.has(o.key)) urls.set(o.key, URL.createObjectURL(o.blob));
          return { key: o.key, type: o.type, name: o.name, caption: o.caption || '', slot: o.slot ?? -1, date: o.date };
        });
      },
      url: it => urls.get(it.key) || '',
      async ajouter(blob, meta, progres) {
        const key = `amis/${Date.now().toString(36).padStart(9, '0')}-${Math.random().toString(16).slice(2, 10).padEnd(8, '0')}`;
        await tx('readwrite', s => s.put({ key, type: 'photo', name: meta.name || '', caption: meta.caption || '', slot: meta.slot, date: new Date().toISOString(), blob }));
        urls.set(key, URL.createObjectURL(blob));
        progres && progres(1);
        return { key, del: 'local' };
      },
      async supprimer(key) {
        await tx('readwrite', s => s.delete(key));
        const u = urls.get(key); if (u) { URL.revokeObjectURL(u); urls.delete(key); }
      },
    };
  })();
  serveur.supprimer = async (key, del) => {
    const r = await fetch('/api/friends/f/' + key.slice(5) + '?del=' + encodeURIComponent(del || ''), { method: 'DELETE', credentials: 'same-origin' });
    if (!r.ok) throw Object.assign(new Error('delete ' + r.status), { status: r.status });
  };
  const S = () => surLeSite() ? serveur : local;

  /* ---------- Les polaroids de l'album ---------- */
  let items = [], charge = null, avertissement = '';
  const enPolaroid = it => ({
    url: S().url(it), legende: it.caption || '',
    lieu: it.name ? `Added by ${it.name}` : 'Added by a friend',
    date: (it.date || '').slice(0, 10), cle: it.key,
  });
  // les photos se suivent, sans trou : dans l'ordre d'ajout, puis les polaroids vides
  function photos() {
    const ph = items.filter(it => it.type === 'photo').sort((a, b) => (a.date < b.date ? -1 : 1));
    const n = Math.max(VIDES_MIN, ph.length + VIDES_EN_PLUS);
    const out = new Array(n).fill(null);
    ph.forEach((it, k) => { out[k] = enPolaroid(it); });
    return out.map(p => p || { vide: true });
  }
  function charger() {
    if (charge) return charge;
    charge = S().liste().then(l => { items = l.filter(it => it && it.type); avertissement = S().local ? 'local' : ''; })
      .catch(e => { avertissement = e.code === 'storage' ? 'storage' : 'erreur'; })
      .finally(() => { charge = null; window.rafraichirAmis && window.rafraichirAmis(); });
    return charge;
  }

  /* ---------- Panneau « Add a photo » (sous le polaroid vide ouvert) ---------- */
  const panneau = document.createElement('div');
  panneau.className = 'ajout-pola';
  panneau.innerHTML = `
    <div class="ap-vide">
      <button type="button" class="ap-ajout"><span aria-hidden="true">+</span> Add a photo</button>
      <p class="ap-sous">This polaroid is waiting for one of yours.</p>
    </div>
    <form class="ap-form" novalidate>
      <input class="ap-legende" maxlength="80" placeholder="Write a caption (optional)" aria-label="Caption">
      <input class="ap-nom" maxlength="40" placeholder="Your name" aria-label="Your name" autocomplete="nickname">
      <div class="ap-boutons">
        <button type="button" class="ap-annuler">Cancel</button>
        <button type="submit" class="ap-ok">Add to the album</button>
      </div>
    </form>
    <p class="ap-etat" role="status"></p>
    <input type="file" accept="image/*,.heic,.heif,.heics" hidden>`;
  const $p = sel => panneau.querySelector(sel);
  const fIn = $p('input[type=file]'), etat = $p('.ap-etat'), form = $p('.ap-form');
  const legIn = $p('.ap-legende'), nomIn = $p('.ap-nom');
  try { nomIn.value = localStorage.getItem('sp_nom') || ''; } catch (_) {}
  let brouillon = null;            // { i, blob, url, envoi }
  let aRanger = false;             // une photo est à remettre à la suite (après un ajout plus loin ou une suppression)
  let place = -1;                  // index du polaroid vide affiché

  function etatPanneau() {
    const b = brouillon && brouillon.i === place ? brouillon : null;
    panneau.dataset.etat = b ? (b.envoi ? 'envoi' : 'brouillon') : 'vide';
    if (!b && !etat.classList.contains('err')) {
      etat.textContent = avertissement === 'local' ? 'Preview: photos you add stay in this browser only.'
        : avertissement === 'storage' ? 'Adding photos isn’t switched on yet.' : '';
    }
  }
  function monter(conteneur, i) {
    // on quitte un polaroid où une photo était choisie mais pas envoyée : on l'annule
    if (brouillon && !brouillon.envoi && (brouillon.i !== i || !conteneur)) annuler();
    place = conteneur ? i : -1;
    if (!conteneur) { panneau.remove(); return; }
    etat.classList.remove('err');
    if (panneau.parentNode !== conteneur) conteneur.appendChild(panneau);
    const nb = items.filter(it => it.type === 'photo').length;
    $p('.ap-sous').textContent = nb === 0 ? 'Nothing here yet. Be the first to fill one.'
      : `${nb} ${nb > 1 ? 'friends have' : 'friend has'} added a photo. This one’s waiting for yours.`;
    etatPanneau();
  }
  function choisir() {
    if (brouillon && brouillon.envoi) return;
    if (avertissement === 'storage') { etat.textContent = 'Adding photos isn’t switched on yet.'; return; }
    fIn.click();
  }
  $p('.ap-ajout').addEventListener('click', e => { e.stopPropagation(); choisir(); });
  panneau.addEventListener('click', e => e.stopPropagation());
  panneau.addEventListener('pointerdown', e => e.stopPropagation());

  let cadre = null;
  const chargerCadre = () => cadre || (cadre = new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ko; im.src = 'photos/cadre.jpg'; }));
  // la photo devient un polaroid : cadrée dans la fenêtre d'un vrai cadre Instax scanné
  // photos HEIC/HEIF d'iPhone : Safari sait les lire, Chrome et Firefox non → on les décode dans le navigateur
  // avec libheif (lib/libheif.js + libheif.wasm, LGPL, version 1.23), chargé seulement quand on en a besoin
  const estHeic = async f => /image\/hei[cf]/i.test(f.type) || /\.hei[cfs]$/i.test(f.name || '')
    || /^ftyp(heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|msf1|avif)/.test(await f.slice(4, 12).text().catch(() => ''));
  let heifLib = null;
  const chargerHeif = () => heifLib || (heifLib = new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = 'lib/libheif.js?v=1.23.7';
    s.onload = () => {
      if (!window.libheif) return ko(new Error('libheif'));
      fetch('lib/libheif.wasm?v=1.23.7').then(r => { if (!r.ok) throw new Error('wasm ' + r.status); return r.arrayBuffer(); })
        .then(wasmBinary => window.libheif({ wasmBinary })).then(ok, ko);
    };
    s.onerror = ko;
    document.head.appendChild(s);
  }).catch(e => { heifLib = null; throw e; }));
  async function decoderHeif(file) {
    const M = await chargerHeif();
    const images = new M.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
    if (!images || !images.length) throw new Error('heif vide');
    const im = images[0];
    const w = im.get_width(), h = im.get_height();
    const data = new ImageData(w, h);
    await new Promise((ok, ko) => im.display(data, d => d ? ok() : ko(new Error('heif display'))));
    images.forEach(x => x.free && x.free());
    return createImageBitmap(data);
  }
  async function lireImage(file) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) {
      if (!(await estHeic(file))) throw e;
      etat.textContent = 'Converting your photo…';
      return decoderHeif(file);
    }
  }
  async function composer(file) {
    const [bmp, fond] = await Promise.all([lireImage(file), chargerCadre()]);
    const c = document.createElement('canvas'); c.width = CW; c.height = CH;
    const x = c.getContext('2d');
    x.drawImage(fond, 0, 0, CW, CH);
    const k = Math.max(FW / bmp.width, FH / bmp.height);
    const sw = FW / k, sh = FH / k, sx = (bmp.width - sw) / 2, sy = (bmp.height - sh) / 2;
    x.save();
    x.beginPath(); if (x.roundRect) x.roundRect(FX, FY, FW, FH, 7); else x.rect(FX, FY, FW, FH); x.clip();
    x.drawImage(bmp, sx, sy, sw, sh, FX, FY, FW, FH);
    // ombre du cadre sur le haut de la photo, comme un vrai Instax
    const g = x.createLinearGradient(0, FY, 0, FY + 14); g.addColorStop(0, 'rgba(0,0,0,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(FX, FY, FW, 14);
    x.restore();
    if (bmp.close) bmp.close();
    return new Promise((ok, ko) => c.toBlob(b => b ? ok(b) : ko(new Error('toBlob')), 'image/jpeg', .88));
  }
  fIn.addEventListener('change', async () => {
    const f = fIn.files[0]; fIn.value = '';
    if (!f || place < 0) return;
    const i = place;
    etat.classList.remove('err'); etat.textContent = 'Developing…';
    try {
      const blob = await composer(f);
      if (brouillon) URL.revokeObjectURL(brouillon.url);
      brouillon = { i, blob, url: URL.createObjectURL(blob), envoi: false };
      window.Album.previsu(i, brouillon.url);
      jouer('ouvrir');
      etat.textContent = '';
      etatPanneau();
      setTimeout(() => legIn.focus({ preventScroll: true }), 50);
    } catch (_) {
      etat.classList.add('err');
      etat.textContent = 'This photo can’t be read here. Try a JPEG or PNG.';
    }
  });
  function annuler() {
    if (!brouillon || brouillon.envoi) return;
    const b = brouillon; brouillon = null;
    window.Album.annuler(b.i);
    URL.revokeObjectURL(b.url);
    legIn.value = '';
    etatPanneau();
  }
  $p('.ap-annuler').addEventListener('click', () => { annuler(); jouer('fermer'); });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!brouillon || brouillon.envoi) return;
    const b = brouillon; b.envoi = true;
    const nom = nomIn.value.trim().slice(0, 40), legende = legIn.value.trim().slice(0, 80);
    try { localStorage.setItem('sp_nom', nom); } catch (_) {}
    etatPanneau();
    etat.classList.remove('err'); etat.textContent = 'Adding…';
    try {
      const rang = items.filter(it => it.type === 'photo').length;   // la 1re place libre, à la suite
      const r = await S().ajouter(b.blob, { name: nom, caption: legende, slot: rang }, f => { if (place === b.i) etat.textContent = `Adding… ${Math.round(f * 100)}%`; });
      garderMien(r.key, r.del);
      const it = { key: r.key, type: 'photo', name: nom, caption: legende, slot: rang, date: new Date().toISOString() };
      if (b.i !== rang) aRanger = true;   // ajoutée plus loin : on la remet à la suite quand la photo se referme
      items.push(it);
      brouillon = null; legIn.value = '';
      const p = enPolaroid(it);
      if (S().local) URL.revokeObjectURL(b.url); else p.url = b.url;   // sur le site, on garde l'image déjà en mémoire
      p.mini = p.url;
      etat.textContent = '';
      if (place === b.i) panneau.remove();
      place = -1;
      window.Album.remplir(b.i, p);
      jouer('theme', true);
    } catch (err) {
      b.envoi = false;
      etatPanneau();
      etat.classList.add('err');
      etat.textContent = err.status === 503 ? 'Adding photos isn’t switched on yet.' : 'It didn’t go through. Try again.';
    }
  });
  // touches tapées dans les champs : ne pas piloter la trajectoire
  panneau.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });

  /* ---------- Supprimer une photo : la personne qui l'a ajoutée, ou Scott (administrateur) ---------- */
  let admin = false;
  const outils = document.createElement('div');
  outils.className = 'amis-outils';
  outils.innerHTML = `<button type="button" class="ao-suppr">Delete</button>
    <span class="ao-conf" hidden>Delete it for everyone? <button type="button" class="ao-oui">Delete</button><button type="button" class="ao-non">Keep</button></span>
    <span class="ao-etat" role="status"></span>`;
  const $o = sel => outils.querySelector(sel);
  ['click', 'pointerdown'].forEach(t => outils.addEventListener(t, e => e.stopPropagation()));
  outils.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); });
  let cible = -1;
  function montrerOutils(conteneur, i) {
    const p = conteneur && i >= 0 && window.Album && Album.photo(i);
    const ok = p && !p.vide && p.cle && (admin || S().local || lireMiens()[p.cle]);
    $o('.ao-conf').hidden = true; $o('.ao-suppr').hidden = false; $o('.ao-etat').textContent = '';
    if (!ok) { outils.remove(); cible = -1; return; }
    cible = i;
    const ligne = conteneur.querySelector('.meta') || conteneur;   // sur la ligne « Added by … · date »
    if (outils.parentNode !== ligne) ligne.appendChild(outils);
  }
  $o('.ao-suppr').addEventListener('click', () => { $o('.ao-suppr').hidden = true; $o('.ao-conf').hidden = false; jouer('souleve'); });
  $o('.ao-non').addEventListener('click', () => { $o('.ao-conf').hidden = true; $o('.ao-suppr').hidden = false; });
  $o('.ao-oui').addEventListener('click', async () => {
    const i = cible, p = i >= 0 && Album.photo(i);
    if (!p || !p.cle) return;
    $o('.ao-conf').hidden = true; $o('.ao-etat').textContent = 'Deleting…';
    try {
      await S().supprimer(p.cle, lireMiens()[p.cle]);
      items = items.filter(it => it.key !== p.cle);
      const m = lireMiens(); delete m[p.cle]; try { localStorage.setItem('sp_mine', JSON.stringify(m)); } catch (_) {}
      outils.remove(); cible = -1;
      Album.vider(i);
      aRanger = true;
      jouer('fermer');
    } catch (e) {
      $o('.ao-suppr').hidden = false;
      $o('.ao-etat').textContent = e.status === 403 ? 'Only the person who added it (or Scott) can delete it.' : 'It didn’t work. Try again.';
    }
  });
  // Scott se signale une fois : https://scottspolaroids.pages.dev/?album=friends&admin
  async function verifierAdmin() {
    if (!surLeSite()) return;
    try { admin = !!(await (await fetch('/api/friends/admin', { credentials: 'same-origin', cache: 'no-store' })).json()).admin; } catch (_) {}
    if (!admin && new URLSearchParams(location.search).has('admin')) demanderAdmin();
  }
  function demanderAdmin() {
    const d = document.createElement('form');
    d.className = 'amis-admin';
    d.innerHTML = `<p>Admin: type your admin password to delete any photo of the shared album.</p>
      <input type="password" autocomplete="current-password" aria-label="Admin password" placeholder="Admin password">
      <button type="submit">Unlock</button><button type="button" class="aa-non">Cancel</button><p class="aa-etat" role="status"></p>`;
    ['click', 'pointerdown', 'keydown'].forEach(t => d.addEventListener(t, e => e.stopPropagation()));
    d.querySelector('.aa-non').addEventListener('click', () => d.remove());
    d.addEventListener('submit', async e => {
      e.preventDefault();
      const r = await fetch('/api/friends/admin', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: d.querySelector('input').value }) }).catch(() => null);
      const st = d.querySelector('.aa-etat');
      if (r && r.ok) {
        admin = true; d.remove();
        const q = new URLSearchParams(location.search); q.delete('admin');
        history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
        window.rafraichirAmis && window.rafraichirAmis();
      } else st.textContent = r && r.status === 503 ? 'ADMIN_PASSWORD isn’t set in Cloudflare yet.' : 'Wrong password.';
    });
    document.body.appendChild(d);
    setTimeout(() => d.querySelector('input').focus(), 50);
  }

  window.Amis = {
    outils: montrerOutils,
    photos,
    charger,
    monter,
    choisir,
    enCours: () => brouillon ? brouillon.i : -1,
    n: () => items.filter(it => it.type === 'photo').length,
    // appelé quand la photo ouverte se referme : on recolle les photos à la suite
    ranger: () => { if (!aRanger || brouillon) return; aRanger = false; window.rafraichirAmis && window.rafraichirAmis(); },
  };
  (window.gateOuverte || Promise.resolve()).then(() => { charger(); verifierAdmin(); });
})();
