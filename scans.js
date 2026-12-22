/* « Add scans » : Scott ajoute lui-même ses pages scannées (demandé le 2026-12-22).
 * Ouvrir le site avec ?scans (ou « Add scans » dans le menu des albums, une fois admin).
 * Le navigateur trouve chaque polaroid sur la page (la fenêtre photo, plus sombre que le cadre et le fond blanc),
 * en déduit le cadre entier d'un Instax Mini, et découpe en 1250x1990 + miniature 540x860.
 * On peut déplacer un cadre, en ajouter un (clic sur la page), en retirer un (×), le tourner (↻).
 * Envoi vers /api/scans (_worker.js, R2), réservé à Scott (cookie admin, mot de passe ADMIN_PASSWORD). */
(() => {
  const FW = 1250, FH = 1990, MW = 540, MH = 860;            // tailles des fichiers, comme les scans existants
  // la fenêtre photo dans le cadre (mesurée sur nos découpes : photos/cadre.jpg)
  const WIN = { x: 83 / FW, y: 163 / FH, w: 1090 / FW, h: 1468 / FH };
  const RATIO = FW / FH;                                     // cadre debout, largeur / hauteur
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const surLeSite = () => document.documentElement.dataset.gate === 'server';
  let admin = false;

  async function verifierAdmin() {
    try { admin = !!(await (await fetch('/api/friends/admin', { cache: 'no-store' })).json()).admin; } catch (_) { admin = false; }
    return admin;
  }

  /* ---------- détection ---------- */
  // renvoie des cadres (en pixels du scan d'origine) : { x, y, w, h, rot } ; rot = 0 debout, 90 couché
  function detecter(bmp) {
    const L = 900, f = Math.min(1, L / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * f), h = Math.round(bmp.height * f);
    const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    // 1) pixels « photo » : assez sombres ou colorés (le fond du scanner et le cadre de l'Instax sont blancs)
    let m = new Uint8Array(w * h);
    for (let i = 0, k = 0; k < m.length; i += 4, k++) {
      const r = px[i], gg = px[i + 1], b = px[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      m[k] = (mx < 196 || mx - mn > 46) ? 1 : 0;
    }
    // 2) on bouche les petits trous (fermeture), puis on retire les poussières (ouverture), par boîtes de 2·R+1
    const boite = (src, R, seuil) => {
      const I = new Uint32Array((w + 1) * (h + 1));
      for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += src[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s; } }
      const out = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(w, x + R + 1), y1 = Math.min(h, y + R + 1);
        const n = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
        out[y * w + x] = seuil(n, (x1 - x0) * (y1 - y0)) ? 1 : 0;
      }
      return out;
    };
    m = boite(m, 3, n => n > 0);                 // dilatation
    m = boite(m, 3, (n, a) => n === a);          // érosion
    m = boite(m, 2, (n, a) => n === a);          // érosion
    m = boite(m, 2, n => n > 0);                 // dilatation
    // 3) composantes connexes
    const lab = new Int32Array(w * h), comps = [];
    const pile = new Int32Array(w * h);
    for (let k0 = 0; k0 < m.length; k0++) {
      if (!m[k0] || lab[k0]) continue;
      let sp = 0, n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; pile[sp++] = k0; lab[k0] = comps.length + 1;
      while (sp) {
        const k = pile[--sp], x = k % w, y = (k / w) | 0; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        const v = [k - 1, k + 1, k - w, k + w];
        if (x === 0) v[0] = -1; if (x === w - 1) v[1] = -1;
        for (const q of v) if (q >= 0 && q < m.length && m[q] && !lab[q]) { lab[q] = comps.length + 1; pile[sp++] = q; }
      }
      comps.push({ n, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
    const aire = w * h;
    let fen = comps.filter(o => {
      const a = o.w * o.h, r = Math.min(o.w, o.h) / Math.max(o.w, o.h);
      return a > aire * .006 && a < aire * .25 && o.n / a > .5 && r > .55 && r < .95;
    });
    if (!fen.length) return [];
    // 4) toutes les fenêtres d'une page ont la même taille : on prend la médiane (une photo à ciel blanc
    //    donne une boîte trop petite, on la recentre à la bonne taille)
    // taille type : d'après les boîtes les plus « pleines » (les photos sans grand ciel blanc)
    const pleines = fen.filter(o => Math.max(o.w, o.h) / Math.min(o.w, o.h) > 1.2);
    const debout = (pleines.length ? pleines : fen).map(o => o.h >= o.w ? [o.w, o.h] : [o.h, o.w]);
    const med = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
    const mw = med(debout.map(d => d[0])), mh = med(debout.map(d => d[1]));
    fen = fen.filter(o => { const a = Math.min(o.w, o.h), b = Math.max(o.w, o.h); return b > mw * .8 && a > mw * .4 && b < mh * 1.3 && a < mw * 1.3; });
    // une photo à grand ciel blanc donne une boîte trop petite : on la cale sur ses voisines de rangée / de colonne
    // (les polaroids d'une page sont rangés en grille), sinon on garde le bas de la boîte (le blanc est plus souvent en haut)
    const sure = o => Math.abs(o.w - mw) < mw * .07 && Math.abs(o.h - mh) < mh * .07;
    const med2 = a => a.length ? med(a) : null;
    for (const o of fen) {
      if (sure(o) || (o.w > o.h * 1.15 && o.w > mh * .85)) continue;   // couché : on n'y touche pas
      if (o.h < mh * .93) {
        const ys = fen.filter(q => q !== o && sure(q) && q.y < o.y + o.h && q.y + q.h > o.y).map(q => q.y);
        const y = med2(ys);
        o.y = y !== null ? y : o.y + o.h - mh; o.h = mh;
      }
      if (o.w < mw * .93) {
        const xs = fen.filter(q => q !== o && sure(q) && q.x < o.x + o.w && q.x + q.w > o.x).map(q => q.x);
        const x = med2(xs);
        o.x = x !== null ? x : o.x + o.w / 2 - mw / 2; o.w = mw;
      }
    }
    // cases de la grille restées vides : une photo presque toute blanche (draps, nappe…) n'a pas été vue ;
    // s'il y a quand même du contenu (pas le blanc uni du scanner) à l'emplacement d'une fenêtre, on l'ajoute
    const grouper = v => { const g = []; v.slice().sort((p, q) => p - q).forEach(x => { const d = g[g.length - 1]; if (d && x - d[d.length - 1] < mh * .4) d.push(x); else g.push([x]); }); return g.map(med); };
    const deb = fen.filter(o => !(o.w > o.h * 1.15 && o.w > mh * .85));
    const rangs = grouper(deb.map(o => o.y)), cols = grouper(deb.map(o => o.x));
    if (rangs.length > 1 || cols.length > 1) for (const y of rangs) for (const x of cols) {
      if (x < 0 || y < 0 || x + mw > w || y + mh > h) continue;
      if (fen.some(o => Math.abs(o.x - x) < mw * .5 && Math.abs(o.y - y) < mh * .5)) continue;
      let n = 0, t = 0;
      for (let yy = Math.round(y + mh * .08); yy < y + mh * .92; yy += 2) for (let xx = Math.round(x + mw * .08); xx < x + mw * .92; xx += 2) {
        const i = (yy * w + xx) * 4, mx = Math.max(px[i], px[i + 1], px[i + 2]), mn = Math.min(px[i], px[i + 1], px[i + 2]);
        t++; if (mx < 228 || mx - mn > 22) n++;
      }
      if (t && n / t > .06) fen.push({ x, y, w: mw, h: mh, n: 0 });
    }
    return fen.map(o => {
      // couché seulement si la boîte est vraiment aussi large que la fenêtre est haute (un ciel blanc raccourcit la boîte)
      const rot = o.w > o.h * 1.15 && o.w > mh * .85 ? 90 : 0;
      const ww = Math.max(rot ? o.h : o.w, mw), wh = Math.max(rot ? o.w : o.h, mh);
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      // cadre entier à partir de la fenêtre (en repère debout), puis replacé selon l'orientation
      const cw = ww / WIN.w, ch = wh / WIN.h;
      const dx = (WIN.x + WIN.w / 2 - .5) * cw, dy = (WIN.y + WIN.h / 2 - .5) * ch;   // décalage fenêtre / centre du cadre
      let ccx, ccy, bw, bh;
      if (!rot) { ccx = cx - dx; ccy = cy - dy; bw = cw; bh = ch; }
      else { ccx = cx + dy; ccy = cy - dx; bw = ch; bh = cw; }   // couché, bande blanche à gauche (on peut tourner ensuite)
      return { x: (ccx - bw / 2) / f, y: (ccy - bh / 2) / f, w: bw / f, h: bh / f, rot };
    }).sort((a, b) => (Math.abs(a.y - b.y) < a.h * .4 ? a.x - b.x : a.y - b.y));
  }

  // découpe un cadre dans le scan : canvas debout FW x FH
  function decouper(bmp, c, W, H) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.fillStyle = '#e9e7e1'; g.fillRect(0, 0, W, H);
    g.save(); g.translate(W / 2, H / 2); g.rotate(-c.rot * Math.PI / 180);
    const sw = c.rot % 180 ? H : W, sh = c.rot % 180 ? W : H;   // taille de destination dans le repère du scan
    g.drawImage(bmp, c.x, c.y, c.w, c.h, -sw / 2, -sh / 2, sw, sh);
    g.restore();
    return cv;
  }
  const enJpeg = (cv, q) => new Promise(r => cv.toBlob(r, 'image/jpeg', q));

  /* ---------- panneau ---------- */
  let panneau = null, pages = [];   // pages : { nom, bmp, cadres: [ { x, y, w, h, rot, legende } ], el }
  function ouvrir() {
    if (panneau) return;
    panneau = document.createElement('section');
    panneau.id = 'scans'; panneau.setAttribute('role', 'dialog'); panneau.setAttribute('aria-label', 'Add scans');
    panneau.innerHTML = `<header><h2>Add scans</h2><button type="button" class="sc-x" aria-label="Close">×</button></header>
      <div class="sc-corps"></div>`;
    document.body.appendChild(panneau);
    document.body.classList.add('scans-on');
    panneau.querySelector('.sc-x').addEventListener('click', fermer);
    ['click', 'pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(t => panneau.addEventListener(t, e => { if (!(t === 'keydown' && e.key === 'Escape')) e.stopPropagation(); }, { passive: t !== 'keydown' && t !== 'click' && t !== 'pointerdown' }));
    panneau.addEventListener('keydown', e => { if (e.key === 'Escape') fermer(); });
    if (!surLeSite()) return message('This works on the live site only (scottspolaroids.pages.dev).');
    verifierAdmin().then(ok => ok ? etapeAlbum() : etapeMotDePasse());
  }
  function fermer() {
    if (!panneau) return;
    panneau.remove(); panneau = null; pages.forEach(p => p.bmp.close && p.bmp.close()); pages = [];
    document.body.classList.remove('scans-on');
    const q = new URLSearchParams(location.search); if (q.has('scans')) { q.delete('scans'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); }
  }
  const corps = () => panneau.querySelector('.sc-corps');
  function message(t) { corps().innerHTML = `<p class="sc-msg">${esc(t)}</p>`; }

  function etapeMotDePasse() {
    corps().innerHTML = `<form class="sc-mdp"><p>Only Scott can add scans. Type your admin password.</p>
      <input type="password" autocomplete="current-password" placeholder="Admin password" aria-label="Admin password" required>
      <button type="submit">Unlock</button><p class="sc-err" role="alert"></p></form>`;
    const f = corps().querySelector('form');
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const r = await fetch('/api/friends/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: f.querySelector('input').value }) }).catch(() => null);
      f.querySelector('input').blur();
      if (r && r.ok) { admin = true; majMenu(); etapeAlbum(); }
      else f.querySelector('.sc-err').textContent = r && r.status === 503 ? 'The admin password isn’t set in Cloudflare yet (ADMIN_PASSWORD).' : 'Wrong password.';
    });
  }

  function etapeAlbum() {
    const albums = window.Album ? Album.albums() : [];
    const courant = window.Album && Album.album();
    corps().innerHTML = `<div class="sc-album">
        <label>Album <select class="sc-sel">${albums.map(a => `<option value="${esc(a.id)}"${a.id === courant ? ' selected' : ''}>${esc(a.titre)}</option>`).join('')}<option value="__nouveau">New album…</option></select></label>
        <div class="sc-nouveau" hidden>
          <input class="sc-titre" maxlength="40" placeholder="Album name, e.g. Paris 2024">
          <input class="sc-lieu" maxlength="40" placeholder="Place, e.g. Paris">
          <input class="sc-an" maxlength="4" inputmode="numeric" placeholder="Year">
        </div>
      </div>
      <label class="sc-depot"><input type="file" accept="image/png,image/jpeg,image/webp,image/tiff" multiple hidden>
        <b>Drop your scanned pages here</b><span>or click to choose them (PNG or JPG, as many pages as you like)</span></label>
      <div class="sc-pages"></div>
      <footer class="sc-pied" hidden><p class="sc-etat" role="status"></p><button type="button" class="sc-envoi">Add to the album</button></footer>`;
    const sel = corps().querySelector('.sc-sel');
    const nouv = () => { corps().querySelector('.sc-nouveau').hidden = sel.value !== '__nouveau'; };
    sel.addEventListener('change', nouv); nouv();
    const depot = corps().querySelector('.sc-depot'), fIn = depot.querySelector('input');
    fIn.addEventListener('change', () => { ajouterFichiers([...fIn.files]); fIn.value = ''; });
    depot.addEventListener('dragover', e => { e.preventDefault(); depot.classList.add('sur'); });
    depot.addEventListener('dragleave', () => depot.classList.remove('sur'));
    depot.addEventListener('drop', e => { e.preventDefault(); depot.classList.remove('sur'); ajouterFichiers([...e.dataTransfer.files]); });
    corps().querySelector('.sc-envoi').addEventListener('click', envoyer);
  }

  async function ajouterFichiers(fichiers) {
    const zone = corps().querySelector('.sc-pages');
    for (const fi of fichiers) {
      if (!/^image\//.test(fi.type) && !/\.(png|jpe?g|webp|tiff?)$/i.test(fi.name)) continue;
      const el = document.createElement('div'); el.className = 'sc-page'; el.innerHTML = `<p class="sc-msg">Reading ${esc(fi.name)}…</p>`;
      zone.appendChild(el);
      let bmp;
      try { bmp = await createImageBitmap(fi); } catch (_) { el.innerHTML = `<p class="sc-msg err">${esc(fi.name)}: this file can’t be read. Save the scan as PNG or JPG.</p>`; continue; }
      const page = { nom: fi.name, bmp, cadres: detecter(bmp).map(c => ({ ...c, legende: '' })), el };
      pages.push(page);
      dessinerPage(page);
    }
    majPied();
  }

  // aperçu de la page avec les cadres trouvés, que l'on peut déplacer, retirer, tourner ou ajouter
  function dessinerPage(page) {
    const { el, bmp } = page;
    const L = 700, f = Math.min(1, L / Math.max(bmp.width, bmp.height));
    const pw = Math.round(bmp.width * f), ph = Math.round(bmp.height * f);
    el.innerHTML = `<p class="sc-nom">${esc(page.nom)} · <span class="sc-n"></span> <button type="button" class="sc-retirer">Remove page</button></p>
      <div class="sc-vue"><canvas width="${pw}" height="${ph}"></canvas><div class="sc-boites"></div></div>
      <p class="sc-aide">Drag a frame to move it, click the page to add one, × to remove, ↻ to turn it.</p>
      <ol class="sc-decoupes"></ol>`;
    el.querySelector('canvas').getContext('2d').drawImage(bmp, 0, 0, pw, ph);
    el.querySelector('.sc-retirer').addEventListener('click', () => { pages = pages.filter(p => p !== page); el.remove(); bmp.close && bmp.close(); majPied(); });
    const vue = el.querySelector('.sc-vue'), boites = el.querySelector('.sc-boites');
    const echelle = () => vue.getBoundingClientRect().width / bmp.width;
    const tailleType = () => page.cadres.length ? page.cadres[0] : { w: bmp.width / 3.6, h: bmp.width / 3.6 / RATIO, rot: 0 };
    function boitesMaj() {
      boites.innerHTML = page.cadres.map((c, k) => `<div class="sc-b" data-k="${k}" style="left:${c.x / bmp.width * 100}%;top:${c.y / bmp.height * 100}%;width:${c.w / bmp.width * 100}%;height:${c.h / bmp.height * 100}%"><span>${k + 1}</span><button type="button" class="sc-bx" aria-label="Remove">×</button><button type="button" class="sc-br" aria-label="Turn">↻</button></div>`).join('');
      el.querySelector('.sc-n').textContent = `${page.cadres.length} polaroid${page.cadres.length > 1 ? 's' : ''} found`;
      decoupesMaj();
      majPied();
    }
    let glisse = null;
    boites.addEventListener('pointerdown', e => {
      const b = e.target.closest('.sc-b'); if (!b || e.target.closest('button')) return;
      e.preventDefault(); b.setPointerCapture(e.pointerId);
      const c = page.cadres[+b.dataset.k];
      glisse = { b, c, x0: e.clientX, y0: e.clientY, cx: c.x, cy: c.y, s: echelle(), bouge: false };
    });
    boites.addEventListener('pointermove', e => {
      if (!glisse) return;
      const { b, c, s } = glisse;
      c.x = glisse.cx + (e.clientX - glisse.x0) / s; c.y = glisse.cy + (e.clientY - glisse.y0) / s; glisse.bouge = true;
      b.style.left = c.x / bmp.width * 100 + '%'; b.style.top = c.y / bmp.height * 100 + '%';
    });
    const finGlisse = () => { if (glisse && glisse.bouge) decoupesMaj(); glisse = null; };
    boites.addEventListener('pointerup', finGlisse); boites.addEventListener('pointercancel', finGlisse);
    boites.addEventListener('click', e => {
      const b = e.target.closest('.sc-b');
      if (e.target.closest('.sc-bx')) { page.cadres.splice(+b.dataset.k, 1); boitesMaj(); return; }
      if (e.target.closest('.sc-br')) {   // ↻ : debout → couché → tête en bas → couché de l'autre côté
        const c = page.cadres[+b.dataset.k], cx = c.x + c.w / 2, cy = c.y + c.h / 2;
        c.rot = (c.rot + 90) % 360; [c.w, c.h] = [c.h, c.w]; c.x = cx - c.w / 2; c.y = cy - c.h / 2; boitesMaj(); return;
      }
      if (b) return;
      // clic sur la page : un nouveau cadre, de la taille des autres, centré là
      const r = vue.getBoundingClientRect(), s = r.width / bmp.width, t = tailleType();
      const debout = t.rot % 180 ? { w: t.h, h: t.w } : { w: t.w, h: t.h };
      const cx = (e.clientX - r.left) / s, cy = (e.clientY - r.top) / s;
      page.cadres.push({ x: cx - debout.w / 2, y: cy - debout.h / 2, w: debout.w, h: debout.h, rot: 0, legende: '' });
      boitesMaj();
    });
    function decoupesMaj() {
      const ol = el.querySelector('.sc-decoupes');
      ol.innerHTML = '';
      page.cadres.forEach((c, k) => {
        const li = document.createElement('li');
        const cv = decouper(bmp, c, 150, 239);
        li.appendChild(cv);
        const inp = document.createElement('input');
        inp.maxLength = 80; inp.placeholder = `Caption ${k + 1} (optional)`; inp.value = c.legende || '';
        inp.addEventListener('input', () => { c.legende = inp.value; });
        li.appendChild(inp);
        ol.appendChild(li);
      });
    }
    boitesMaj();
  }

  function majPied() {
    if (!panneau) return;
    const n = pages.reduce((t, p) => t + p.cadres.length, 0);
    const pied = corps().querySelector('.sc-pied'); if (!pied) return;
    pied.hidden = !n;
    pied.querySelector('.sc-envoi').textContent = `Add ${n} polaroid${n > 1 ? 's' : ''} to the album`;
  }

  async function envoyer() {
    const pied = corps().querySelector('.sc-pied'), etat = pied.querySelector('.sc-etat'), bouton = pied.querySelector('.sc-envoi');
    const sel = corps().querySelector('.sc-sel');
    let album = sel.value, lieu = '', date = '';
    const albums = Album.albums();
    bouton.disabled = true; etat.classList.remove('err');
    try {
      if (album === '__nouveau') {
        const titre = corps().querySelector('.sc-titre').value.trim();
        if (!titre) { etat.textContent = 'Give the new album a name.'; etat.classList.add('err'); bouton.disabled = false; return; }
        lieu = corps().querySelector('.sc-lieu').value.trim(); date = corps().querySelector('.sc-an').value.trim();
        const r = await fetch('/api/scans/album', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ titre, lieu, date, existants: albums.map(a => a.id).concat('friends') }) });
        if (!r.ok) throw r;
        album = (await r.json()).id;
      } else { const a = albums.find(x => x.id === album) || {}; lieu = a.lieu || ''; date = a.date || ''; }
      const tous = pages.flatMap(p => p.cadres.map(c => ({ p, c })));
      let k = 0;
      for (const { p, c } of tous) {
        etat.textContent = `Adding ${++k} / ${tous.length}…`;
        const grand = await enJpeg(decouper(p.bmp, c, FW, FH), .92);
        const petit = await enJpeg(decouper(p.bmp, c, MW, MH), .85);
        const q = new URLSearchParams({ album, lieu, date, legende: (c.legende || '').trim() });
        const r = await fetch('/api/scans/photo?' + q, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: grand });
        if (!r.ok) throw r;
        const ph = await r.json();
        const r2 = await fetch(`/api/scans/photo/${ph.id}/mini`, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: petit });
        if (!r2.ok) throw r2;
      }
      corps().innerHTML = `<div class="sc-fini"><p><b>${tous.length} polaroid${tous.length > 1 ? 's' : ''} added.</b></p><p>They’re in the album for everyone now.</p>
        <button type="button" class="sc-voir">See the album</button> <button type="button" class="sc-encore">Add more scans</button></div>`;
      corps().querySelector('.sc-voir').addEventListener('click', () => { location.href = location.pathname + '?album=' + encodeURIComponent(album); });
      corps().querySelector('.sc-encore').addEventListener('click', () => { pages = []; etapeAlbum(); });
      pages.forEach(p => p.bmp.close && p.bmp.close()); pages = [];
    } catch (e) {
      bouton.disabled = false; etat.classList.add('err');
      etat.textContent = e && e.status === 403 ? 'Your admin access expired. Close and open this page again.' : e && e.status === 503 ? 'Storage isn’t switched on (R2 bucket UPLOADS).' : 'It didn’t go through. Try again.';
    }
  }

  /* ---------- entrée : ?scans, ou « Add scans » dans le menu des albums pour Scott ---------- */
  function majMenu() {
    const menu = document.getElementById('albumMenu');
    if (!menu || !admin || menu.querySelector('.sep-scans')) return;
    const li = document.createElement('li'); li.className = 'sep-scans';
    li.innerHTML = '<button type="button" role="menuitem">Add scans<span>+</span></button>';
    li.querySelector('button').addEventListener('click', e => { e.stopPropagation(); menu.hidden = true; document.getElementById('albumBtn').setAttribute('aria-expanded', 'false'); ouvrir(); });
    menu.appendChild(li);
  }
  // le menu est reconstruit par app.js : on remet l'entrée à chaque fois
  const menu = document.getElementById('albumMenu');
  if (menu) new MutationObserver(() => majMenu()).observe(menu, { childList: true });
  (window.gateOuverte || Promise.resolve()).then(async () => {
    if (surLeSite()) await verifierAdmin();
    majMenu();
    if (new URLSearchParams(location.search).has('scans')) setTimeout(ouvrir, 300);
  });
  window.Scans = { ouvrir, _detecter: detecter, _decouper: decouper };
})();
