/* Album polaroid : flux 3D, grille et visionneuse.
 * Les photos (scans complets du polaroid, cadre compris) et leurs infos viennent de photos.json. */
(() => {
  const body = document.body;
  const stage = document.getElementById('stage');
  const world = document.getElementById('world');
  const gridEl = document.getElementById('grid');
  const viewer = document.getElementById('viewer');
  const track = document.getElementById('track');
  const pickCap = document.getElementById('pickCap');
  const pickClose = document.getElementById('pickClose');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tactile = matchMedia('(pointer: coarse)').matches;
  const estMobile = () => innerWidth < 700 || (tactile && Math.min(innerWidth, innerHeight) < 560);
  // téléphone : galerie seulement, pas de trajectoire (Scott le 2026-12-22)
  const galerieSeule = () => tactile && Math.min(innerWidth, innerHeight) < 700;
  if (galerieSeule()) document.body.classList.add('galerie-seule');
  if (tactile) document.querySelectorAll('.astuce').forEach(p => { p.textContent = p.textContent.replace(/^Click/, 'Tap'); });

  const MOIS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const pad3 = n => String(n + 1).padStart(3, '0');
  const mod = (a, n) => ((a % n) + n) % n;
  const lerp = (a, b, f) => a + (b - a) * f;
  const easeOut = x => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  const formatDate = iso => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    if (!m) return String(y);
    return d ? `${MOIS[m - 1]} ${d}, ${y}` : `${MOIS[m - 1]} ${y}`;
  };
  // album partagé : photos venues du serveur (url) ou polaroids vides (vide)
  const src = i => { const p = photos[i]; return p.url || (p.vide ? 'photos/vide.jpg' : 'photos/' + p.fichier); };   // pleine taille
  const mini = i => { const p = photos[i]; return p.mini || p.url || (p.vide ? 'photos/mini/vide.jpg' : 'photos/mini/' + p.fichier); };   // miniature (flux, grille)
  const idPhoto = i => { const p = photos[i]; return !p || p.vide ? null : (p.cle || p.fichier || null); };   // pour les réactions / commentaires
  const estVide = i => !!(photos[i] && photos[i].vide);
  // affiche la miniature tout de suite, puis la pleine taille une fois chargée
  function pleine(img, i) {
    const url = src(i);
    if (img.dataset.want === url) return;
    img.dataset.want = url;
    const pre = new Image(); pre.decoding = 'async';
    pre.onload = () => { if (img.dataset.ph == i) img.src = url; };
    pre.src = url;
  }

  /* ---------- Le chemin du flux ----------
   * Coordonnées pour un écran de 768 px de haut (mises à l'échelle ensuite).
   * [x, y, z, rotationY, rotationX] ; la caméra regarde vers -z.
   * Branche A : les photos arrivent de loin à droite, plongent vers le bas
   * et passent devant la caméra. Branche B : elles repartent à gauche, de dos,
   * et s'éloignent vers le haut. */
  const A = [
    [1930,-545,-1444,-1.35,-.10],[1616,-511,-1372,-1.34,-.13],[1309,-450,-1296,-1.31,-.32],
    [1030,-308,-1217,-1.26,-.49],[841,-230,-1151,-1.20,-.20],[641,-220,-1074,-1.19,.06],
    [445,-235,-985,-1.07,.04],[274,-213,-859,-.79,-.22],[148,-150,-697,-.53,-.36],
    [78,-59,-516,-.15,-.51],[85,53,-333,.22,-.57],[166,165,-171,.75,-.50],
    [327,255,-61,1.15,-.36],[528,312,-13,1.51,-.17],[741,342,-3,1.48,-.14],[900,362,14,1.45,-.13],
  ];
  const B = [
    [-1237,-74,-682,2.45,.20],[-1137,-96,-802,2.46,.07],[-1040,-98,-927,2.53,-.01],
    [-964,-112,-1064,2.75,.24],[-927,-163,-1209,3.02,.40],[-920,-233,-1350,3.15,.52],
    [-922,-324,-1479,3.21,.74],[-945,-443,-1580,3.40,.94],[-964,-575,-1664,3.12,1.01],
    [-932,-706,-1746,2.53,.95],[-860,-828,-1814,2.15,.80],[-747,-924,-1866,1.88,.50],
    [-606,-987,-1900,1.75,.34],[-458,-1038,-1920,1.66,.32],[-304,-1075,-1926,1.57,.19],
    [-6,-1172,-1920,1.57,.61],[212,-1400,-1920,1.57,.86],
  ];
  const lengths = pts => { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i-1] + Math.hypot(pts[i][0]-pts[i-1][0], pts[i][1]-pts[i-1][1], pts[i][2]-pts[i-1][2])); return c; };

  /* Orientation calculée d'après la courbe : chaque photo regarde dans le sens de la marche
   * (comme sur le ruban, où les angles ont été relevés à la main). */
  function orienter(pts) {
    let prev = null;
    return pts.map((p, i) => {
      const q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      const dx = q[0] - o[0], dy = q[1] - o[1], dz = q[2] - o[2];
      let ry = Math.atan2(dx, dz);
      if (prev !== null) while (ry - prev > Math.PI) ry -= 2 * Math.PI;
      if (prev !== null) while (prev - ry > Math.PI) ry += 2 * Math.PI;
      prev = ry;
      const rx = -Math.atan2(dy, Math.hypot(dx, dz)) * .95;
      return [p[0], p[1], p[2], ry, rx];
    });
  }
  /* Spirale (Lisboa) : les photos descendent en tournant autour d'un axe, comme dans
   * l'escalier de l'Elevador de Santa Justa, puis repartent de dos dans une 2e boucle à gauche. */
  const spirale = () => Object.assign(spiraleLarge(), { portrait: spiraleEtroite() });
  /* variante pour écran en hauteur (téléphone) : tourbillon plus serré et plus proche, photos plus grandes à toucher */
  function spiraleEtroite() {
    const A = [], B = [], n = 40;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const th = Math.PI * .3 - (1 - u) * 2.2 * Math.PI;
      const R = 200 + 110 * u;
      A.push([140 + R * Math.sin(th), -40 + R * Math.cos(th) * 1.35, -2600 + 2420 * Math.pow(u, .85)]);
    }
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const th = -Math.PI / 2 - u * 1.8 * Math.PI;
      const R = 450 - 170 * u;
      B.push([-150 + R * Math.sin(th), -60 + R * Math.cos(th) * 1.3, -700 - 2000 * Math.pow(u, .8)]);
    }
    return { A: orienter(A), B: orienter(B), coude: .82 };
  }
  function spiraleLarge() {
    const A = [], B = [], n = 40;
    for (let i = 0; i <= n; i++) {             // branche A : tourbillon qui avance vers nous, photos de face
      const u = i / n;
      const th = Math.PI * .3 - (1 - u) * 2.2 * Math.PI;
      const R = 340 + 170 * u;
      A.push([270 + R * Math.sin(th), -20 + R * Math.cos(th) * .9, -3900 + 3640 * Math.pow(u, .85)]);
    }
    for (let i = 0; i <= n; i++) {             // branche B : grande boucle qui repart au fond, de dos
      const u = i / n;
      const th = -Math.PI / 2 - u * 1.8 * Math.PI;
      const R = 760 - 280 * u;
      B.push([-260 + R * Math.sin(th), -40 + R * Math.cos(th) * .85, -900 - 3000 * Math.pow(u, .8)]);
    }
    return { A: orienter(A), B: orienter(B), coude: .82 };
  }
  /* Vague (Lisboa) : une seule ligne douce qui arrive du fond en ondulant, passe devant à droite,
   * puis repart de dos en ligne droite vers le fond à gauche. */
  function vague() {
    const A = [], B = [], n = 30;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      A.push([-40 + 560 * u, -260 + 560 * u - 170 * Math.sin(u * 2 * Math.PI), -3400 + 3250 * Math.pow(u, .9)]);
    }
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      B.push([-1050 + 500 * u, 40 - 700 * u + 60 * Math.sin(u * 2 * Math.PI), -800 - 2700 * u]);
    }
    return { A: orienter(A), B: orienter(B), coude: .8 };
  }
  /* Canal (Amsterdam) : les photos font le tour d'un grand anneau à plat, comme la ceinture
   * des canaux : elles arrivent du fond à droite, passent devant, et repartent de dos à gauche. */
  function canal(R = 1150, cz = -1350, portrait) {
    const A = [], B = [], n = 36, deg = Math.PI / 180;
    const pt = f => [R * Math.sin(f), -60 + 260 * Math.cos(f), cz + R * Math.cos(f)];
    for (let i = 0; i <= n; i++) A.push(pt((165 - 155 * i / n) * deg));
    for (let i = 0; i <= n; i++) B.push(pt((-40 - 135 * i / n) * deg));
    return { A: orienter(A), B: orienter(B), coude: .8, portrait: portrait ? null : canal(560, -1500, true) };
  }
  const CHEMINS = { ruban: { A, B, coude: null }, spirale: spirale(), vague: vague(), canal: canal() };
  let cA, cB, LA, LB, L, PA = A, PB = B, coude = 9;
  let cheminNom = 'ruban';
  function useChemin(nom) {
    cheminNom = nom;
    const c0 = (estMobile() ? null : CHEMINS[nom]) || CHEMINS.ruban;   // sur téléphone, tous les albums suivent la même trajectoire (celle de London 2022)
    const c = (innerHeight > innerWidth && c0.portrait) || c0;   // variante plus étroite pour un écran en hauteur
    PA = c.A; PB = c.B; cA = lengths(PA); cB = lengths(PB);
    LA = cA[cA.length - 1]; LB = cB[cB.length - 1]; L = LA + LB;
    coude = c.coude === null ? cA[9] : LA * c.coude;
  }
  useChemin('ruban');
  const GAP = 104;                        // écart entre deux photos le long du chemin
  const M = Math.max(...Object.values(CHEMINS).map(c => lengths(c.A).at(-1) + lengths(c.B).at(-1))) / GAP + 3 | 0;   // nombre de polaroids (le plus long chemin)

  // Catmull-Rom sur la position, interpolation linéaire des angles
  function sampleOn(P, C, s) {
    let i = 1; while (i < C.length - 1 && C[i] < s) i++;
    const f = Math.min(1, Math.max(0, (s - C[i-1]) / (C[i] - C[i-1] || 1)));
    const p0 = P[Math.max(0, i-2)], p1 = P[i-1], p2 = P[i], p3 = P[Math.min(P.length-1, i+1)];
    const out = [];
    for (let k = 0; k < 3; k++) {
      const a = p1[k], b = p2[k], m1 = (p2[k] - p0[k]) / 2, m2 = (p3[k] - p1[k]) / 2;
      const f2 = f * f, f3 = f2 * f;
      out.push((2*f3 - 3*f2 + 1) * a + (f3 - 2*f2 + f) * m1 + (-2*f3 + 3*f2) * b + (f3 - f2) * m2);
    }
    out.push(lerp(p1[3], p2[3], f), lerp(p1[4], p2[4], f));
    return out;
  }
  const sample = s => s < LA ? sampleOn(PA, cA, s) : sampleOn(PB, cB, s - LA);

  /* ---------- État ---------- */
  let photos = [], N = 0, toutes = [], albums = [], album = null;   // album = id de l'album affiché (null = toutes les photos)
  function filtrer(id) {
    album = id;
    amisOn = id === AMIS;
    body.classList.toggle('album-amis', amisOn);
    photos = amisOn ? (window.Amis ? Amis.photos() : []) : id ? toutes.filter(p => p.album === id) : toutes.slice();
    N = photos.length;
    const a = amisOn ? ALBUM_AMIS : albums.find(x => x.id === id);
    useChemin(a && a.trajectoire);
    majVlog(a);
    const years = photos.map(p => +(p.date || '').slice(0, 4)).filter(Boolean);
    const span = years.length ? (Math.min(...years) === Math.max(...years) ? Math.min(...years) : `${Math.min(...years)} – ${Math.max(...years)}`) : '';
    document.getElementById('albumNom').textContent = a ? a.titre : 'All albums';
    document.getElementById('years').textContent = a && String(a.titre).includes(String(span)) ? '' : span;
    document.title = titreBase();
  }
  let mode = 'flux';
  const AMIS = 'friends';
  const ALBUM_AMIS = { id: AMIS, titre: 'Shared album', trajectoire: 'spirale' };
  let amisOn = false;
  let t = 0, tTarget = 0;                 // position du flux, en nombre de photos
  let lastInput = -1e9, dernierCran = null;
  let vw = innerWidth, vh = innerHeight, k = 1, CH = 245;
  let hover = null;                       // polaroid survolé
  // une souris immobile laissée là (ex. sur le bouton du mot de passe) ne doit pas « survoler » le flux et l'arrêter
  let sourisBougee = false;
  let souris = null;   // dernière position de la souris (pour retrouver le polaroid survolé pendant que le flux défile)
  addEventListener('pointermove', e => { if (e.movementX || e.movementY) sourisBougee = true; if (e.pointerType === 'mouse') souris = { x: e.clientX, y: e.clientY }; }, true);
  document.addEventListener('pointerleave', () => { souris = null; hover = null; });
  let reveal = null, leaving = null;      // le flux se dessine / s'envole (changement de vue)
  const tilt = { x: 0, y: 0, tx: 0, ty: 0, on: false, lift: 0 };  // inclinaison de la photo ouverte
  // retournement de la photo ouverte : 0 = face, 1 = dos
  const flip = { v: 0, from: 0, to: 0, t0: 0, dur: 760 };
  function retourner(to, instant) {
    if (to === undefined) to = flip.to ? 0 : 1;
    if (to === flip.to && !instant) return;
    flip.from = flip.v; flip.to = to; flip.t0 = performance.now();
    if (instant) flip.v = flip.from = to;
    pickCap.classList.toggle('dos', to === 1);
  }
  let pick = null;                        // photo sortie du flux : { g, b, dir, t0, dur }
  let current = -1;                       // photo ouverte dans la visionneuse (vue grille)
  const pool = [];
  const fadeBack = new Map();             // photos qui reviennent dans le flux en fondu

  /* ---------- Chargement ---------- */
  // scans ajoutés par Scott depuis le site (R2, /api/scans) : seulement en ligne
  const chargerScans = () => document.documentElement.dataset.gate === 'server'
    ? fetch('/api/scans', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null);
  (window.gateOuverte || Promise.resolve()).then(() => Promise.all([fetch('photos.json').then(r => r.json()), chargerScans()])).then(([data, sc]) => {
    // photos.json : { albums: [{ id, titre, date }], photos: [{ fichier, album, date, lieu, legende }] }
    toutes = Array.isArray(data) ? data : data.photos;
    let listeAlbums = Array.isArray(data) ? [] : data.albums || [];
    if (sc && Array.isArray(sc.photos)) {
      listeAlbums = listeAlbums.concat((sc.albums || []).filter(a => a && a.id && !listeAlbums.some(b => b.id === a.id)));
      toutes = toutes.concat(sc.photos.filter(p => p && p.album && p.url));
    }
    albums = listeAlbums.map(a => ({ ...a, n: toutes.filter(p => p.album === a.id).length }));
    const demande = new URLSearchParams(location.search).get('album');
    filtrer(demande === AMIS || albums.some(a => a.id === demande) ? demande : (albums.length === 1 ? albums[0].id : null));
    build();
    construireMenu();
    measure();
    t = -3; tTarget = 0;                  // entrée : le flux se dessine depuis le fond
    reveal = { t0: performance.now() + 300 };
    requestAnimationFrame(frame);
    if (galerieSeule() || new URLSearchParams(location.search).get('vue') === 'grille') setMode('grille', true);
    route();
    if (!location.search && !location.hash) montrerAccueil(true);
  });

  // texte écrit « au feutre » sur la bande blanche : lieu + année ('22), ou pour l'album partagé la légende / le prénom
  function feutre(i) {
    const p = photos[i];
    if (!p) return '';
    if (p.vide) {   // polaroids vides de l'album partagé : un petit mot écrit à la main
      const premier = photos.findIndex(x => x.vide);
      if (i === premier) return premier === 0 ? 'be the first ♡' : 'you’re next ♡';
      return ['add yours', 'a memory goes here', 'your turn', 'save this one', 'still blank', 'for your best shot'][i % 6];
    }
    if (p.cle) return p.legende || (p.lieu || '').replace(/^Added by (a friend)?/, '');
    const an = String(p.date || '').match(/\d{4}/);
    return [p.lieu, an ? '\u2019' + an[0].slice(2) : ''].filter(Boolean).join(' ');
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function build() {
    for (let i = 0; i < M; i++) {
      const el = document.createElement('button');
      el.className = 'pol';
      el.type = 'button';
      el.innerHTML = '<span class="front"><img alt="" draggable="false" decoding="async"><span class="feutre"></span></span><span class="rear"></span><span class="ex"></span><span class="ey"></span>';
      el.img = el.querySelector('img'); el.fe = el.querySelector('.feutre');
      el.g = null; el.photo = -1; el.pull = 0;
      el.addEventListener('pointerenter', () => { if (mode === 'flux' && !tactile && !drag && !pick && sourisBougee) { hover = el; Sons.jouer('souleve'); } });
      el.addEventListener('pointerleave', () => { if (hover === el) hover = null; });
      el.addEventListener('click', e => { e.stopPropagation(); if (!dragMoved && el.g !== null) clickFlux(el.g); });
      world.appendChild(el);
      pool.push(el);
    }
    construireGrille();
  }
  /* Galerie : au survol, exactement le même mouvement que la photo ouverte du ruban
     (inclinaison 0,16 rad / 0,13 rad vers la souris, léger grossissement de 2,5 %, ombre qui suit, lissage 0,12 par image) */
  const ressorts = new Map();
  function etat(b) { let st = ressorts.get(b); if (!st) { st = { x: 0, y: 0, tx: 0, ty: 0, lift: 0, on: false, f: 0, ft: 0 }; ressorts.set(b, st); } return st; }
  function suivre(b, e) {
    const st = etat(b), r = b.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1;
    st.on = true;
    st.tx = Math.max(-1, Math.min(1, x)); st.ty = Math.max(-1, Math.min(1, y));
    lancer(b, st);
  }
  function lacher(b) { const st = etat(b); st.on = false; st.tx = st.ty = 0; lancer(b, st); }
  function lancer(b, st) { if (!st.run) { st.run = true; st.last = 0; requestAnimationFrame(t => anime(b, st, t)); } }
  function anime(b, st, now) {
    const f = 1 - Math.pow(1 - 0.12, Math.min(3, (now - (st.last || now - 16.7)) / 16.7)); st.last = now;
    st.x += (st.tx - st.x) * f; st.y += (st.ty - st.y) * f;
    st.lift += ((st.on ? 1 : 0) - st.lift) * f;
    st.f += (st.ft - st.f) * Math.min(1, f * 1.1);   // retournement (dos de la photo)
    if (Math.abs(st.ft - st.f) < 0.002) st.f = st.ft;
    b.classList.toggle('retournee', st.f > 0.5);
    const h = b.offsetHeight, k = h / 650;          // le ruban est réglé pour une photo de ~650 px de haut
    const ry = st.x * 0.16 + st.f * Math.PI, rx = -st.y * 0.13, sc = 1 + 0.025 * st.lift + 0.06 * Math.sin(st.f * Math.PI);
    b.style.transform = st.lift < 0.001 && Math.abs(st.x) + Math.abs(st.y) < 0.001 && st.f === 0 ? '' :
      `perspective(${(h * 1.36).toFixed(0)}px) rotateY(${ry}rad) rotateX(${rx}rad) scale(${sc})`;
    b.style.setProperty('--sx', `${(-st.x * 6 * k).toFixed(1)}px`);
    b.style.setProperty('--sy', `${((8 + (6 + st.y * 4) * st.lift) * k).toFixed(1)}px`);
    b.style.setProperty('--sb', `${(24 + 16 * st.lift) * k}px`);
    b.style.setProperty('--sh', (0.12 + 0.06 * st.lift).toFixed(3));
    b.style.zIndex = st.lift > 0.02 ? 2 : '';
    const calme = Math.abs(st.x - st.tx) + Math.abs(st.y - st.ty) + Math.abs((st.on ? 1 : 0) - st.lift) + Math.abs(st.ft - st.f) < 0.002;
    if (calme) { st.run = false; return; }
    requestAnimationFrame(t => anime(b, st, t));
  }
  function construireGrille() {
    gridEl.innerHTML = photos.map((p, i) =>
      `<button class="gcard" type="button" data-i="${i}" aria-label="${escapeHtml(p.legende || pad3(i))}"><span class="gimg"><img alt="" loading="lazy" decoding="async"><span class="feutre">${escapeHtml(feutre(i))}</span></span><span class="gdos" aria-hidden="true"></span><span class="glabel">${escapeHtml(p.legende || '')}<small>${escapeHtml([p.lieu, formatDate(p.date)].filter(Boolean).join(' · '))}</small></span></button>`).join('');
    gridEl.querySelectorAll('.gcard').forEach(b => {
      const i = +b.dataset.i;
      b.querySelector('img').src = mini(i);
      b.querySelector('img').dataset.ph = i;
      b.addEventListener('click', e => { e.stopPropagation(); if (current < 0) openViewer(i); else if (i !== current) showBig(i); else if (!estVide(i)) retournerCarte(b); });
      b.addEventListener('pointermove', e => { if (!tactile) suivre(b, e); });
      b.addEventListener('pointerenter', () => { if (!tactile) Sons.jouer('souleve'); });
      b.addEventListener('pointerleave', () => lacher(b));
    });
    // liste pour les lecteurs d'écran
    const list = document.getElementById('list');
    list.textContent = '';
    photos.forEach((p, i) => {
      const a = document.createElement('a');
      a.href = '#/' + pad3(i);
      a.textContent = `${pad3(i)} ${p.legende || ''}`;
      list.appendChild(a);
    });
  }

  /* ---------- Mesures ---------- */
  function measure() {
    vw = innerWidth; vh = innerHeight;
    const portrait = vh > vw;
    useChemin(cheminNom);
    k = portrait ? Math.min(vh / 768, vw / 430) : vh / 768;
    CH = 245.76 * k;
    stage.style.perspective = `${1075 * k}px`;
    world.style.setProperty('--ch', `${CH}px`);
    world.style.left = portrait ? '38%' : '50%';
  }
  addEventListener('resize', () => { measure(); if (pick) showCaption(mod(pick.g, N), true); });

  /* ---------- Sortie d'une photo du flux ---------- */
  function outPose() {
    const small = vw < 700 && vh > vw;   // téléphone tenu à la verticale
    const paysage = tactile && vh < 560 && vw > vh;   // téléphone à l'horizontale
    // téléphone vertical : la photo prend toute la largeur, la légende reste en dessous (jamais sur la photo)
    const H = small ? Math.min((vw - 8) / .628, vh - 214) : paysage ? vh * .56 : vh * .72;
    const worldX = vh > vw ? vw * .12 : 0;      // le monde est décalé en mode portrait (left: 38 %)
    // la photo sortie passe devant tout le flux (z positif) ; on compense la perspective
    const p = 1075 * k, z = 320 * k, f = (p - z) / p;
    const cx = small ? 0 : -vw / 4, y = small ? Math.min(0, 64 + H / 2 - vh / 2) : paysage ? -vh * .07 : -vh * .02;   // juste sous la barre du haut
    return { x: cx * f + worldX, y: y * f, z, s: H / CH * f, H, cx, yScreen: y };
  }

  function clickFlux(g) {
    if (pick && pick.dir > 0 && pick.g === g) {
      if (pick.b >= 1 && estVide(mod(g, N))) { if (window.Amis) Amis.choisir(); return; }   // polaroid vide : on choisit une photo
      if (pick.b >= 1) { autoStop(true); retourner(); Sons.jouer('souleve'); }
      return;
    }
    if (pick && pick.dir > 0) { switchPick(g - pick.g); return; }
    openPick(g);
  }
  function openPick(g) {
    tilt.tx = tilt.ty = 0; tilt.on = false;
    pick = { g, b: 0, dir: 1, t0: performance.now(), dur: 950 };
    retourner(0, true);
    hover = null;
    body.classList.add('picking');
    Sons.jouer('ouvrir');
    showCaption(mod(g, N));
    history.replaceState(null, '', '#/' + pad3(mod(g, N)));
    autoStop(true);
    setTimeout(() => { if (pick && pick.g === g && pick.dir > 0 && !auto) autoStart(true); }, 600);   // lecture auto dès l'ouverture
  }
  function closePick() {
    if (!pick || pick.dir < 0) return;
    fondPhoto(-1);
    autoStop(true);
    if (window.Amis) { Amis.monter(null, -1); Amis.outils(null, -1); }
    pick = { g: pick.g, b: pick.b, from: pick.b, dir: -1, t0: performance.now(), dur: 800 };
    retourner(0);
    body.classList.remove('picking');
    pickCap.classList.remove('on'); if (window.Social) Social.monter(null, null);
    Sons.jouer('fermer');
    document.title = titreBase();
    history.replaceState(null, '', location.pathname + location.search);
    lastInput = performance.now();
  }
  // ordinateur : passer à la photo suivante fait glisser les photos ouvertes comme un carrousel
  // (l'ancienne part sur le côté en s'effaçant, la nouvelle arrive de l'autre côté)
  const GLISSE = 560;
  let sortie = null;
  function switchPick(step, continu) {
    if (!pick || !step) return;
    const now = performance.now();
    const glisse = !(vw < 700 && vh > vw) && !reduceMotion && pick.b >= 1;
    if (glisse) {
      sortie = { g: pick.g, t0: now, sens: Math.sign(step), flip: flip.v };
      fadeBack.set(pick.g, now + GLISSE);   // elle ne revient dans le flux qu'une fois sortie
    } else fadeBack.set(pick.g, now);
    const g = pick.g + step;
    pick = glisse ? { g, b: 1, dir: 1, t0: now, dur: 1, glisse: { t0: now, sens: Math.sign(step) } }
                  : { g, b: 1, dir: 1, t0: now, dur: 1, fadeIn: now };
    retourner(0, true);
    if (!continu) tTarget += step;        // le flux avance d'une photo (en lecture auto, il avance déjà en continu)
    Sons.jouer('pas');
    showCaption(mod(g, N), true);
    history.replaceState(null, '', '#/' + pad3(mod(g, N)));
  }
  /* Essai : quand une photo est ouverte dans la trajectoire, le fond devient cette photo, très floue, avec du grain */
  const ambiance = document.getElementById('ambiance'), ambCouches = ambiance.querySelectorAll('i');
  let ambTour = 0, ambUrl = '';
  function fondPhoto(i) {
    const url = i < 0 || estVide(i) ? '' : mini(i);
    if (url === ambUrl) return;
    ambUrl = url;
    if (!url) { ambiance.classList.remove('on'); return; }
    const img = new Image();
    img.onload = () => {
      if (ambUrl !== url) return;
      ambTour ^= 1;
      ambCouches[ambTour].style.backgroundImage = `url("${url}")`;
      ambCouches[ambTour].classList.add('vue'); ambCouches[ambTour ^ 1].classList.remove('vue');
      ambiance.classList.add('on');
    };
    img.src = url;
  }
  function showCaption(i, quick) {
    fondPhoto(i);
    const p = photos[i];
    pickCap.classList.toggle('vide', estVide(i));
    if (window.Amis) Amis.monter(estVide(i) || Amis.enCours() === i ? pickCap : null, i);
    if (window.Amis) Amis.outils(amisOn && !estVide(i) ? pickCap : null, i);
    if (window.Social) Social.monter(estVide(i) ? null : pickCap, idPhoto(i));
    pickCap.querySelector('.legende').textContent = p.legende || '';
    pickCap.querySelector('.lieu').textContent = p.lieu || '';
    pickCap.querySelector('.date').textContent = formatDate(p.date);
    pickCap.querySelector('.sep').style.display = p.lieu && p.date ? '' : 'none';
    document.title = `${p.legende || pad3(i)} · Polaroids`;
    const o = outPose(), w = o.H * .628;
    pickCap.style.width = `${w}px`;
    pickCap.style.left = `calc(50% + ${o.cx - w / 2}px)`;
    pickCap.style.top = `calc(50% + ${o.yScreen + o.H / 2}px)`;
    pickCap.style.setProperty('--h', `${o.H}px`);
    pickClose.style.left = `calc(50% + ${Math.min(o.cx + w / 2 - 26, innerWidth / 2 - 44)}px)`;
    pickClose.style.top = `calc(50% + ${o.yScreen - o.H / 2 - 12}px)`;
    pickCap.classList.remove('on'); if (window.Social) Social.monter(null, null);
    void pickCap.offsetWidth;
    setTimeout(() => { if (pick && pick.dir > 0) pickCap.classList.add('on'); }, quick ? 60 : 700);
  }

  /* ---------- Lecture auto dans la trajectoire : la photo ouverte laisse place à la suivante toutes les 3 s ---------- */
  const capPlay = document.getElementById('capPlay');
  let auto = null;                        // { timer }
  function autoPlanifier() {
    clearTimeout(auto.timer);
    capPlay.classList.remove('tourne'); void capPlay.offsetWidth; capPlay.classList.add('tourne');
    auto.timer = setTimeout(() => {
      if (!auto) return;
      if (!pick || pick.dir < 0 || mode !== 'flux') return autoStop();
      let k = 1;
      while (k < N && estVide(mod(pick.g + k, N))) k++;
      if (k >= N) return autoStop();
      if (k > 1) tTarget += k - 1;        // saute les polaroids vides
      switchPick(k, true);
      autoPlanifier();
    }, 3000);
  }
  // annonce le début / la fin d'une lecture (la playlist de l'album partagé suit)
  const lecture = on => document.dispatchEvent(new CustomEvent('sp:lecture', { detail: { on } }));
  function autoStart(silencieux) {
    if (!pick || pick.dir < 0 || mode !== 'flux' || estVide(mod(pick.g, N))) return;
    auto = { timer: 0 };
    pickCap.classList.add('auto');
    lecture(true);
    capPlay.setAttribute('aria-label', 'Pause slideshow');
    if (!silencieux) Sons.jouer('declic');
    autoPlanifier();
  }
  function autoStop(silencieux) {
    if (!auto) return;
    clearTimeout(auto.timer); auto = null;
    pickCap.classList.remove('auto');
    capPlay.classList.remove('tourne');
    lecture(false);
    capPlay.setAttribute('aria-label', 'Play slideshow');
    if (!silencieux) Sons.jouer('declic');
  }
  pickClose.addEventListener('click', e => { e.stopPropagation(); closePick(); });
  capPlay.addEventListener('click', e => { e.stopPropagation(); auto ? autoStop() : autoStart(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoStop(true); });

  /* ---------- Boucle d'animation ---------- */
  let lastT = performance.now();
  function frame(now) {
    const dt = Math.min(50, now - lastT); lastT = now;
    if (flip.v !== flip.to) {
      const u = reduceMotion ? 1 : Math.min(1, (now - flip.t0) / flip.dur);
      const e = u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      flip.v = u >= 1 ? flip.to : flip.from + (flip.to - flip.from) * e;
    }
    if (mode === 'flux') {
      // défilement lent ; il continue sous la souris (Scott le 2026-12-22), juste ralenti sur un polaroid survolé
      if (!reduceMotion && !pick && !drag && now - lastInput > 2200) tTarget += dt * 0.0006 * (hover ? .35 : 1);
      // le polaroid sous une souris immobile change pendant que le flux défile : on le recalcule
      if (souris && sourisBougee && !tactile && !pick && !drag && now - (frame.verif || 0) > 120) {
        frame.verif = now;
        const sous = document.elementFromPoint(souris.x, souris.y);
        const el = sous && sous.closest && sous.closest('.pol');
        const nouveau = el && pool.includes(el) ? el : null;
        if (nouveau !== hover) { hover = nouveau; if (hover) Sons.jouer('souleve'); }
      }
      if (auto && pick && pick.dir > 0) tTarget += dt / 3000;   // lecture auto : la trajectoire avance sans s'arrêter, une photo toutes les 3 s
      t += (tTarget - t) * (1 - Math.pow(0.9, dt / 16.7));
      const cran = Math.floor(t);
      if (cran !== dernierCran) { if (dernierCran !== null && now > 1800 && !pick) Sons.jouer('pas'); dernierCran = cran; }
      tilt.x += (tilt.tx - tilt.x) * 0.12; tilt.y += (tilt.ty - tilt.y) * 0.12;
      tilt.lift = (tilt.lift || 0) + ((tilt.on ? 1 : 0) - (tilt.lift || 0)) * 0.12;
      if (reveal && now - reveal.t0 > 2000) reveal = null;
      if (pick) {
        const f = Math.min(1, (now - pick.t0) / pick.dur);
        pick.b = pick.dir > 0 ? f : pick.from * (1 - f);
        if (pick.dir < 0 && f >= 1) { pick = null; if (window.Amis) setTimeout(() => Amis.ranger(), 0); }
      }
      renderFlux(now);
    }
    requestAnimationFrame(frame);
  }

  function renderFlux(now) {
    const gMax = Math.floor(t), gMin = Math.ceil(t - L / GAP);
    const used = new Set();
    const out = outPose();
    for (let g = gMin; g <= gMax; g++) {
      const el = pool[mod(g, M)];
      used.add(el);
      if (el.g !== g) {
        el.g = g;
        const ph = mod(g, N);
        if (el.photo !== ph) { el.photo = ph; el.img.dataset.ph = ph; el.img.dataset.want = ''; el.img.src = mini(ph); el.img.alt = photos[ph].legende || ''; el.fe.textContent = feutre(ph); }
      }
      if (pick && pick.g === g && pick.dir > 0) pleine(el.img, el.photo);
      const s = (t - g) * GAP;
      let [x, y, z, ry, rx] = sample(s);
      let o = 1;
      if (s < GAP * 1.5) o = s / (GAP * 1.5);
      if (s > L - GAP * 1.5) o = Math.max(0, (L - s) / (GAP * 1.5));
      if (s > LA - GAP * .3 && s < LA + GAP * .3) o = 0;   // saut invisible entre les deux branches
      if (fadeBack.has(g)) {
        const f = (now - fadeBack.get(g)) / 450;
        if (f >= 1) fadeBack.delete(g); else o *= Math.max(0, f);
      }
      // apparition : la ligne se dessine depuis le fond, photo après photo
      if (reveal) {
        const front = L * Math.min(1, Math.max(0, (now - reveal.t0) / 1600)) * 1.1;
        o *= Math.min(1, Math.max(0, (front - s) / (GAP * 2)));
      }
      if (pick && pick.g !== g && vw < 700) o *= 1 - .8 * ease(Math.min(1, pick.b));   // téléphone : le flux s'efface derrière la photo ouverte
      x *= k; y *= k; z *= k;
      let sc = 0.9;
      let away = 0;
      // envol : chaque photo se soulève et disparaît, en vague le long du chemin
      if (leaving) {
        const f = Math.min(1, Math.max(0, (now - leaving.t0 - (1 - s / L) * 320) / 260));
        away = ease(f);
        o *= 1 - away;
      }
      // survol : la photo se soulève hors du paquet
      el.pull = lerp(el.pull, hover === el && !pick ? 1 : 0, 0.18);
      let lift = -14 * el.pull - 70 * away;
      rx = lerp(rx, 0, el.pull * .35);           // et se redresse un peu vers nous
      ry = lerp(ry, ry > 1.6 ? ry : ry * .8, el.pull);
      let zi = Math.round(10000 + z);
      const picked = pick && pick.g === g;
      if (picked) {
        const e = ease(pick.b);
        const up = Math.sin(Math.min(1, pick.b * 1.7) * Math.PI) * 28 * (1 - e);  // on tire la photo vers le haut avant de la sortir
        const ryT = Math.abs(ry - 2 * Math.PI) < Math.abs(ry) ? 2 * Math.PI : 0;
        x = lerp(x, out.x, e); y = lerp(y, out.y, e); z = lerp(z, out.z, e);
        ry = lerp(ry, ryT, e); rx = lerp(rx, 0, e); sc = lerp(sc, out.s, e);
        lift = -12 * (1 - e) - up;
        o = Math.max(o, e);
        if (pick.fadeIn) o = Math.min(1, (now - pick.fadeIn) / 280);
        if (pick.glisse) {                      // arrive de côté en apparaissant
          const f = Math.min(1, (now - pick.glisse.t0) / GLISSE), eg = easeOut(f);
          x += pick.glisse.sens * (1 - eg) * out.H * .628 * 1.12 * (out.s / (out.H / CH));
          o = Math.min(1, f * 1.6);
          if (f >= 1) pick.glisse = null;
        }
        zi = 2000000;
        if (flip.v) {                           // retournement : demi-tour sur l'axe vertical, la carte avance un peu pendant le geste
          ry += Math.PI * flip.v;
          sc *= 1 + 0.07 * Math.sin(Math.PI * Math.min(1, Math.abs(flip.v)));
        }
        if (pick.b >= 1 && pick.dir > 0) {      // la photo ouverte s'incline vers la souris
          ry += tilt.x * 0.16; rx += -tilt.y * 0.13 * Math.cos(Math.PI * flip.v);
          sc *= 1 + 0.025 * tilt.lift;
          el.style.setProperty('--sx', `${-tilt.x * 6}px`);
          el.style.setProperty('--sy', `${8 + (6 + tilt.y * 4) * tilt.lift}px`);
          el.style.setProperty('--sh', (0.12 + 0.06 * tilt.lift).toFixed(3));
        }
      }
      const sortant = !picked && sortie && sortie.g === g && now < sortie.t0 + GLISSE;
      if (sortant) {                            // l'ancienne photo ouverte glisse sur le côté en s'effaçant
        const f = (now - sortie.t0) / GLISSE, eg = easeOut(f);
        x = out.x - sortie.sens * eg * out.H * .628 * 1.12 * (out.s / (out.H / CH)); y = out.y; z = out.z;
        ry = sortie.flip ? Math.PI * sortie.flip : 0; rx = 0; sc = out.s; lift = 0;
        o = Math.max(0, 1 - f * 1.5); zi = 1999999;
      } else if (sortie && sortie.g === g && now >= sortie.t0 + GLISSE) sortie = null;
      // la photo ouverte est dessinée en grand puis réduite : le navigateur la rastérise à sa vraie taille (sinon elle est floue, surtout sur Safari / écrans Retina)
      const HD = picked || sortant ? 2.6 : 1;
      if (el.hd !== HD) { el.hd = HD; if (HD > 1) el.style.setProperty('--ch', `${CH * HD}px`); else el.style.removeProperty('--ch'); }
      sc /= HD;
      el.classList.toggle('picked', !!picked || sortant);
      el.classList.toggle('lifted', el.pull > .05 && !picked);
      el.style.transform = `translate3d(${x}px,${y}px,${z}px) rotateY(${ry}rad) rotateX(${rx}rad) scale(${sc}) translateY(${lift}%)`;
      // l'opacité va sur les faces : sur le polaroid lui-même, elle aplatirait la 3D (le dos ne se verrait plus)
      el.style.setProperty('--o', o.toFixed(3));
      el.classList.toggle('faint', o < .98);
      el.style.visibility = o <= 0.01 ? 'hidden' : 'visible';
      el.style.zIndex = zi;
    }
    for (const el of pool) if (!used.has(el)) { el.style.visibility = 'hidden'; el.g = null; }
  }

  /* ---------- Entrées : molette, glisser, clavier ---------- */
  let dragMoved = false, drag = null;
  addEventListener('wheel', e => {
    if (mode !== 'flux' || current >= 0) return;
    e.preventDefault();
    lastInput = performance.now();
    tTarget += (e.deltaY + e.deltaX) * 0.006;
  }, { passive: false });
  stage.addEventListener('pointerdown', e => {
    dragMoved = false;
    if (mode !== 'flux') return;
    drag = { x: e.clientX, y: e.clientY, t: tTarget };
  });
  addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) { dragMoved = true; hover = null; }
    lastInput = performance.now();
    tTarget = drag.t + (dy - dx) * 0.02;
  });
  addEventListener('pointerup', () => { drag = null; setTimeout(() => { dragMoved = false; }, 0); });
  addEventListener('pointercancel', () => { drag = null; });
  // au doigt, un toucher à côté d'un polaroid l'ouvre quand même (le plus proche, à moins de ~45 px de son bord)
  function procheDuDoigt(cx, cy) {
    let best = null, bd = 45;
    for (const el of pool) {
      if (el.g === null || el.style.visibility === 'hidden' || +el.style.getPropertyValue('--o') < .5) continue;
      const r = el.getBoundingClientRect();
      const dx = Math.max(r.left - cx, 0, cx - r.right), dy = Math.max(r.top - cy, 0, cy - r.bottom);
      const d = Math.hypot(dx, dy) - (+el.style.zIndex || 0) * 1e-6;
      if (d < bd) { bd = d; best = el; }
    }
    return best;
  }
  stage.addEventListener('click', e => {
    if (dragMoved) return;
    if (pick) { closePick(); return; }
    if (mode === 'flux' && tactile) { const el = procheDuDoigt(e.clientX, e.clientY); if (el) clickFlux(el.g); }
  });
  addEventListener('pointermove', e => {
    if (!pick || pick.dir < 0 || pick.b < 1 || tactile) return;
    const el = pool[mod(pick.g, M)], r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1;
    const inside = Math.abs(x) <= 1.08 && Math.abs(y) <= 1.08;
    if (inside && !tilt.on) Sons.jouer('souleve');
    tilt.on = inside;
    tilt.tx = inside ? Math.max(-1, Math.min(1, x)) : 0;
    tilt.ty = inside ? Math.max(-1, Math.min(1, y)) : 0;
  });
  document.getElementById('capPrev').addEventListener('click', () => { switchPick(-1); if (auto) autoPlanifier(); });
  document.getElementById('capNext').addEventListener('click', () => { switchPick(1); if (auto) autoPlanifier(); });

  addEventListener('keydown', e => {
    if (current >= 0) {
      if (e.key === 'Escape') closeViewer();
      else if (e.key === 'ArrowRight') { e.preventDefault(); naviguer('droite'); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); naviguer('gauche'); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); naviguer('bas'); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); naviguer('haut'); }
    } else if (mode === 'flux') {
      if (pick && pick.dir > 0) {
        if (e.key === 'Escape') closePick();
        else if ((e.key === ' ' || e.key === 'Enter' || e.key === 'f' || e.key === 'F') && pick.b >= 1) { e.preventDefault(); autoStop(true); retourner(); Sons.jouer('souleve'); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); switchPick(1); if (auto) autoPlanifier(); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); switchPick(-1); if (auto) autoPlanifier(); }
        else if (e.key === 'p' || e.key === 'P') { auto ? autoStop() : autoStart(); }
      } else {
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { lastInput = performance.now(); tTarget += 1; }
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { lastInput = performance.now(); tTarget -= 1; }
      }
    }
  });

  /* ---------- Changement de vue ---------- */
  let switching = false;
  function setMode(next, instant) {
    arreterVlog();
    if (next === mode || switching) return;
    if (pick) { pick = null; body.classList.remove('picking'); pickCap.classList.remove('on'); if (window.Social) Social.monter(null, null); }
    if (instant || reduceMotion) { applyMode(next); if (next === 'grille') arriveGrid(instant); else reveal = { t0: performance.now() }; return; }
    Sons.jouer('declic');
    switching = true;
    if (next === 'grille') {
      // les photos du flux s'envolent en vague, puis la grille se développe
      leaving = { t0: performance.now() };
      setTimeout(() => { leaving = null; applyMode('grille'); arriveGrid(); switching = false; }, 640);
    } else {
      // les photos de la grille se soulèvent et s'effacent, puis la ligne se redessine
      const tiles = visibleTiles();
      tiles.forEach(({ b, d }) => b.animate(
        [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-28px) scale(.94)', opacity: 0 }],
        { duration: 240, delay: d * 26, easing: 'cubic-bezier(.5,0,.9,.5)', fill: 'forwards' }));
      const longest = tiles.reduce((m, x) => Math.max(m, x.d), 0) * 26 + 240;
      setTimeout(() => {
        gridEl.getAnimations({ subtree: true }).forEach(a => a.cancel());
        applyMode('flux');
        lastInput = performance.now();
        reveal = { t0: performance.now() };
        switching = false;
      }, longest);
    }
  }
  function applyMode(next) {
    mode = next;
    setTimeout(() => signalerVue(), 0);
    body.classList.toggle('mode-grille', mode === 'grille');
    body.classList.toggle('mode-flux', mode === 'flux');
    if (mode === 'grille') scrollTo(0, 0);
  }
  // cartes visibles de la grille, avec leur distance (en cases) au centre de l'écran
  function visibleTiles() {
    const out = [], cx = vw / 2, cy = vh / 2;
    gridEl.querySelectorAll('.gcard').forEach(b => {
      const r = b.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) return;
      out.push({ b, d: Math.round(Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy) / (r.width * 1.1)) });
    });
    return out;
  }
  // arrivée de la grille : les cadres apparaissent en vague depuis le centre, puis chaque photo se développe
  function arriveGrid(instant) {
    if (instant || reduceMotion) return;
    gridEl.querySelectorAll('.gcard').forEach(b => b.classList.remove('dev'));
    visibleTiles().forEach(({ b, d }) => {
      const delay = d * 40;
      b.animate([{ opacity: 0, transform: 'translateY(18px) scale(.96)' }, { opacity: 1, transform: 'none' }],
        { duration: 520, delay, easing: 'cubic-bezier(.2,.6,.2,1)', fill: 'backwards' });
      b.classList.add('dev');
      b.style.setProperty('--dev-delay', `${delay + 220}ms`);
    });
    setTimeout(() => gridEl.querySelectorAll('.gcard.dev').forEach(b => b.classList.remove('dev')), 2600);
  }
  /* ---------- Albums ---------- */
  function titreBase() { const a = album === AMIS ? ALBUM_AMIS : albums.find(x => x.id === album); return a ? `${a.titre} · Polaroids` : 'Polaroids'; }
  const albumBtn = document.getElementById('albumBtn'), albumMenu = document.getElementById('albumMenu');
  function construireMenu() {
    const items = [{ id: null, titre: 'All albums', n: toutes.length }, ...albums];
    const sel = id => id === album;
    albumMenu.innerHTML = `<li class="sep-accueil"><button type="button" role="menuitem" data-accueil="1">Home<span>←</span></button></li>` + items.map(a =>
      `<li><button type="button" role="menuitemradio" data-id="${a.id ? escapeHtml(a.id) : ''}" aria-checked="${sel(a.id)}">${escapeHtml(a.titre)}<span>${a.n}</span></button></li>`).join('')
      + `<li class="sep-amis"><button type="button" role="menuitemradio" data-id="${AMIS}" aria-checked="${sel(AMIS)}">Shared album<span>${window.Amis && Amis.n() != null ? Amis.n() : ''}</span></button></li>`;
    albumMenu.querySelectorAll('button').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation(); ouvrirMenu(false);
      if (b.dataset.accueil) { montrerAccueil(true); return; }
      changerAlbum(b.dataset.id || null);
    }));
  }
  function ouvrirMenu(on) {
    albumMenu.hidden = !on; albumBtn.setAttribute('aria-expanded', on);
    if (on) Sons.jouer('souleve');
  }
  albumBtn.addEventListener('click', e => { e.stopPropagation(); ouvrirMenu(albumMenu.hidden); });
  addEventListener('click', () => { if (!albumMenu.hidden) ouvrirMenu(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !albumMenu.hidden) { e.stopImmediatePropagation(); ouvrirMenu(false); } }, true);
  /* ---------- Vlog YouTube de l'album (champ "youtube" de l'album dans photos.json) ----------
   * Seulement dans la galerie, en tête. Miniature YouTube enregistrée dans photos/vlog/<id>.jpg.
   * Clic = la vidéo se lit sur place et tout le reste s'assombrit (cinéma) tant qu'elle joue.
   * L'aperçu Claude refuse les vidéos d'autres sites : là, le clic ouvre la vidéo sur YouTube. */
  const vlogEl = document.getElementById('vlog'), vlogBox = document.getElementById('vlogBox');
  const vlogPoster = document.getElementById('vlogPoster');
  let vlogId = '', vlogFrame = null;
  const surLeSite = () => document.documentElement.dataset.gate === 'server';
  function cinema(on) { body.classList.toggle('cinema', on); }
  function commandeVlog(func) {
    if (vlogFrame) vlogFrame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
  }
  function arreterVlog() {
    cinema(false);
    if (vlogFrame) { vlogFrame.remove(); vlogFrame = null; }
    vlogEl.classList.remove('joue');
  }
  function majVlog(a) {
    arreterVlog();
    vlogId = a && a.youtube ? a.youtube : '';
    body.classList.toggle('has-vlog', !!vlogId);
    vlogEl.hidden = !vlogId;
    if (!vlogId) return;
    const yt = `https://www.youtube.com/watch?v=${encodeURIComponent(vlogId)}`;
    document.getElementById('vlogLink').href = yt;
    vlogPoster.href = yt;
    document.getElementById('vlogTxt').textContent = (a.titre || '') + ' — vlog';
    const img = document.getElementById('vlogImg');
    img.onerror = () => { img.onerror = null; if (a.affiche) img.src = 'photos/mini/' + a.affiche; };
    img.src = `photos/vlog/${encodeURIComponent(vlogId)}.jpg`;
  }
  vlogPoster.addEventListener('click', e => {
    if (!surLeSite()) return;               // aperçu : le lien ouvre YouTube
    e.preventDefault();
    const f = document.createElement('iframe');
    f.title = 'Vlog';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vlogId)}?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
    f.addEventListener('load', () => f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'vlog', channel: 'widget' }), '*'));
    vlogBox.appendChild(f); vlogFrame = f;
    vlogEl.classList.add('joue');
    cinema(true);                           // la vidéo démarre : on éteint la salle
  });
  // état du lecteur YouTube : 1 = lecture, 2 = pause, 0 = fin
  addEventListener('message', e => {
    if (!vlogFrame || e.source !== vlogFrame.contentWindow) return;
    let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (_) { return; }
    const st = d && d.info && d.info.playerState;
    if (st === 1) cinema(true);
    else if (st === 2 || st === 0) cinema(false);
  });
  document.getElementById('cinema').addEventListener('click', () => { commandeVlog('pauseVideo'); cinema(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && body.classList.contains('cinema')) { e.stopImmediatePropagation(); commandeVlog('pauseVideo'); cinema(false); } }, true);
  /* ---------- Album partagé (amis.js) : les amis remplissent les polaroids vides ---------- */
  window.majMenuAlbums = () => construireMenu();
  // la liste des amis vient d'arriver ou a changé : on reconstruit l'album s'il est affiché (sauf photo ouverte)
  window.rafraichirAmis = () => {
    construireMenu();
    if (album !== AMIS || pick || current >= 0) return;
    filtrer(AMIS); construireGrille();
    fadeBack.clear(); hover = null;
    for (const el of pool) { el.g = null; el.photo = -1; el.pull = 0; }
    signalerVue();
  };
  // montre une image à la place du polaroid vide i (aperçu, puis photo enregistrée)
  function majImages(i, developper) {
    for (const el of pool) if (el.photo === i) {
      el.img.dataset.want = ''; el.img.src = mini(i); el.fe.textContent = feutre(i);
      if (pick && mod(pick.g, N) === i) pleine(el.img, i);
      if (developper) { el.img.classList.remove('dev'); void el.img.offsetWidth; el.img.classList.add('dev'); }
    }
    const g = gridEl.querySelector(`.gcard[data-i="${i}"]`);
    if (g) {
      const img = g.querySelector('img'); img.src = mini(i); img.dataset.want = '';
      const fe = g.querySelector('.feutre'); if (fe) fe.textContent = feutre(i);
      if (current === i) pleine(img, i);
      if (developper) { g.classList.remove('dev'); void g.offsetWidth; g.classList.add('dev'); g.style.setProperty('--dev-delay', '0ms'); }
    }
  }
  // liste des photos de l'album affiché, pour la vue « caisse » (crate.js : téléphone à l'horizontale)
  const signalerVue = () => dispatchEvent(new CustomEvent('sp:vue', { detail: { mode, album } }));
  window.Album = {
    albums: () => albums.map(a => ({ id: a.id, titre: a.titre, lieu: a.lieu || '', date: a.date || '', n: a.n })),
    album: () => album,
    liste: () => photos.map((p, i) => ({ i, vide: estVide(i), src: src(i), mini: mini(i), legende: p.legende || '', lieu: p.lieu || '', date: formatDate(p.date), num: pad3(i) })).filter(x => !x.vide),
    mode: () => mode,
    estVide,
    previsu(i, url) { photos[i] = { ...photos[i], url, mini: url }; majImages(i, true); },
    annuler(i) { photos[i] = { vide: true }; majImages(i); },
    photo: i => photos[i],
    // une photo de l'album partagé vient d'être supprimée : le polaroid redevient vide
    vider(i) {
      photos[i] = { vide: true }; majImages(i);
      if (pick && mod(pick.g, N) === i) { autoStop(true); showCaption(i, true); }
      if (current === i) fillCaption();
      construireMenu();
    },
    remplir(i, p) {
      photos[i] = p; majImages(i);
      if (pick && mod(pick.g, N) === i) showCaption(i, true);
      if (current === i) fillCaption();
      construireMenu();
    },
  };
  // changement d'album : les polaroids s'en vont (fondu vers le bas), puis le nouvel album arrive
  let enTransition = 0;
  function changerAlbum(id, direct) {
    if (id === AMIS && window.Amis) Amis.charger();
    if (id === album) return;
    if (!direct) {
      if (enTransition) return;
      body.classList.add('sortie');
      enTransition = setTimeout(() => { enTransition = 0; changerAlbum(id, true); requestAnimationFrame(() => body.classList.remove('sortie')); }, 300);
      return;
    }
    if (pick) { pick = null; body.classList.remove('picking'); pickCap.classList.remove('on'); if (window.Social) Social.monter(null, null); retourner(0, true); }
    if (current >= 0) closeViewer();
    history.replaceState(null, '', location.pathname + (id ? '?album=' + encodeURIComponent(id) : '') + (mode === 'grille' ? (id ? '&' : '?') + 'vue=grille' : ''));
    filtrer(id);
    construireMenu();
    construireGrille();
    fadeBack.clear(); hover = null;
    for (const el of pool) { el.g = null; el.photo = -1; el.pull = 0; }
    Sons.jouer('theme', true);
    if (mode === 'flux') { t = -3; tTarget = 0; reveal = { t0: performance.now() }; }
    else { scrollTo(0, 0); arriveGrid(); }
    signalerVue();
  }


  /* ---------- Accueil : une pile de polaroids par album (on touche une pile pour l'ouvrir) ---------- */
  const accueil = document.createElement('section');
  accueil.id = 'accueil'; accueil.setAttribute('aria-label', 'Albums');
  document.getElementById('stage').before(accueil);
  const enAccueil = () => body.classList.contains('accueil');
  function couvertures(liste, affiche) {
    const ph = liste.filter(p => !p.vide);
    if (!ph.length) return ['photos/mini/vide.jpg', 'photos/mini/vide.jpg', 'photos/mini/vide.jpg'];
    const prem = ph.find(p => p.fichier === affiche) || ph[0];
    const autres = ph.filter(p => p !== prem);
    const choix = [autres[Math.floor(autres.length * .62)], autres[Math.floor(autres.length * .3)], prem].filter(Boolean);
    while (choix.length < 3) choix.unshift(prem);
    return choix.map(p => p.mini || p.url || 'photos/mini/' + p.fichier);
  }
  function construireAccueil() {
    const amisPh = window.Amis ? Amis.photos() : [];
    const nAmis = amisPh.filter(p => !p.vide).length;
    const piles = [
      ...albums.map(a => ({ id: a.id, titre: a.titre, sous: `${a.n} photos`, ims: couvertures(toutes.filter(p => p.album === a.id), a.affiche) })),
      { id: '', titre: 'All albums', sous: `${toutes.length} photos`, ims: couvertures(toutes.filter((_, k) => k % 7 === 3)) },
      { id: AMIS, titre: 'Shared album', sous: nAmis ? `${nAmis} from friends` : 'Add yours', ims: couvertures(amisPh), amis: true },
    ];
    accueil.innerHTML = `<div class="ac-grille">${piles.map((p, k) => `<button type="button" class="pile${p.amis ? ' pile-amis' : ''}" data-id="${escapeHtml(p.id)}" style="--k:${k}">
        <span class="pile-cartes">${p.ims.map((u, j) => `<i style="--j:${j}"><img src="${escapeHtml(u)}" alt="" decoding="async" draggable="false"></i>`).join('')}</span>
        <span class="pile-titre">${escapeHtml(p.titre)}</span><span class="pile-sous">${escapeHtml(p.sous)}</span></button>`).join('')}</div>`;
    accueil.querySelectorAll('.pile').forEach(b => {
      b.addEventListener('pointerenter', () => { if (!tactile) Sons.jouer('souleve'); });
      b.addEventListener('click', e => { e.stopPropagation(); ouvrirPile(b); });
    });
  }
  function montrerAccueil(on) {
    if (on === enAccueil()) return;
    if (on) {
      if (pick) closePick();
      if (current >= 0) closeViewer();
      ouvrirMenu(false);
      construireAccueil();
      history.replaceState(null, '', location.pathname);
      document.title = "Scott's Polaroids";
      body.classList.add('accueil');
      accueil.classList.remove('sort'); void accueil.offsetWidth; accueil.classList.add('entre');
      scrollTo(0, 0);
    } else body.classList.remove('accueil');
    signalerVue();
  }
  function ouvrirPile(b) {
    if (accueil.classList.contains('sort')) return;
    const id = b.dataset.id || null;
    b.classList.add('choisie'); accueil.classList.add('sort');
    Sons.jouer('ouvrir');
    setTimeout(() => {
      body.classList.remove('accueil'); accueil.classList.remove('sort', 'entre');
      if (id === album) {
        history.replaceState(null, '', location.pathname + (id ? '?album=' + encodeURIComponent(id) : '') + (mode === 'grille' ? (id ? '&' : '?') + 'vue=grille' : ''));
        if (mode === 'flux') { t = -3; tTarget = 0; reveal = { t0: performance.now() }; } else { scrollTo(0, 0); arriveGrid(); }
        document.title = titreBase(); signalerVue();
      } else changerAlbum(id, true);
    }, 520);
  }
  document.querySelector('.top .title').addEventListener('click', () => montrerAccueil(true));

  document.getElementById('toggleView').addEventListener('click', () => { if (!galerieSeule()) setMode(mode === 'grille' ? 'flux' : 'grille'); });

  /* ---------- Thème et son ---------- */
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  function setTheme(light) {
    body.classList.toggle('light', light);
    themeMeta.content = light ? '#fbfaf7' : '#0b0b0a';
    try { localStorage.setItem('theme', light ? 'light' : 'dark'); } catch (_) {}
  }
  try { if (localStorage.getItem('theme') === 'light') setTheme(true); } catch (_) {}
  document.getElementById('toggleTheme').addEventListener('click', () => {
    const clair = !body.classList.contains('light');
    setTheme(clair);
    Sons.jouer('theme', clair);
  });
  const btnSon = document.getElementById('toggleSound');
  const majSon = () => { btnSon.classList.toggle('off', !Sons.actif); btnSon.setAttribute('aria-pressed', String(Sons.actif)); };
  majSon();
  btnSon.addEventListener('click', () => { Sons.basculer(); majSon(); Sons.jouer('theme', true); });

  /* ---------- Visionneuse (vue grille) ----------
     Comme sur la référence : on ne sort pas la photo de la grille, on zoome sur la grille elle-même
     et on la fait glisser d'une case à l'autre (gauche/droite = ±1, haut/bas = ±1 rangée). */
  const ZOOM_MS = 560;
  let origine = null, finZoom = 0;
  const cartes = () => gridEl.querySelectorAll('.gcard');
  const colsGrille = () => getComputedStyle(gridEl).gridTemplateColumns.split(' ').filter(Boolean).length;
  function cadrer() {
    const b = cartes()[current]; if (!b) return;
    const w = b.offsetWidth, h = b.offsetHeight;
    const small = vw < 700;
    const s = Math.min(vh * (small ? .6 : .7) / h, vw * .84 / w);
    const cx = vw / 2, cy = vh * (small ? .42 : .45);
    const x = b.offsetLeft + w / 2, y = b.offsetTop + h / 2;
    gridEl.style.transform = `translate(${cx - origine.x - s * x}px, ${cy - origine.y - s * y}px) scale(${s})`;
    // légende juste sous la photo
    const cap = document.getElementById('caption');
    cap.style.top = `${cy + h * s / 2 + Math.max(14, vh * .022)}px`;
  }
  // photo ouverte dans la galerie : un clic (ou un toucher) la retourne et montre le dos, comme dans la trajectoire
  function retournerCarte(b) { const st = etat(b); st.ft = st.ft ? 0 : 1; Sons.jouer('souleve'); lancer(b, st); }
  function remettre(b) { const st = ressorts.get(b); if (st && st.ft) { st.ft = 0; lancer(b, st); } }
  function marquer() {
    cartes().forEach((b, k) => { b.classList.toggle('cur', k === current); if (k !== current) remettre(b); });
    const img = cartes()[current]?.querySelector('img');
    if (img) pleine(img, current);
  }
  function fillCaption() {
    const p = photos[current];
    viewer.classList.toggle('vide', estVide(current));
    if (window.Amis) Amis.monter(estVide(current) || Amis.enCours() === current ? document.getElementById('caption') : null, current);
    if (window.Amis) Amis.outils(amisOn && !estVide(current) ? document.getElementById('caption') : null, current);
    if (window.Social) Social.monter(estVide(current) ? null : document.getElementById('caption'), idPhoto(current));
    document.getElementById('cLegende').textContent = p.legende || '';
    document.getElementById('cLieu').textContent = p.lieu || '';
    document.getElementById('cDate').textContent = formatDate(p.date);
    document.querySelector('#caption .sep').style.display = p.lieu && p.date ? '' : 'none';
    document.getElementById('counter').textContent = `${pad3(current)} / ${String(N).padStart(3, '0')}`;
    document.title = `${p.legende || pad3(current)} · Polaroids`;
  }
  function openViewer(i) {
    if (i < 0 || i >= N) return;
    clearTimeout(finZoom);
    if (!body.classList.contains('zoom')) {
      const r = gridEl.getBoundingClientRect();     // position de la grille avant le zoom
      origine = { x: r.left, y: r.top };
    }
    current = i;
    body.classList.add('zoom', 'zoom-anim');
    viewer.hidden = false;
    marquer(); fillCaption(); cadrer();
    Sons.jouer('ouvrir');
    history.replaceState(null, '', '#/' + pad3(i));
    requestAnimationFrame(() => viewer.classList.add('open'));
  }
  function showBig(i) {
    if (current < 0 || i < 0 || i >= N || i === current) return;
    current = i;
    Sons.jouer('pas');
    marquer(); fillCaption(); cadrer();
    history.replaceState(null, '', '#/' + pad3(i));
  }
  function naviguer(dir) {
    const c = colsGrille();
    const cible = { droite: current + 1, gauche: current - 1, bas: current + c, haut: current - c }[dir];
    const k = document.querySelector(`.keys .k[data-dir="${dir}"]`);
    if (k) { k.classList.add('on'); setTimeout(() => k.classList.remove('on'), 160); }
    if (cible >= 0 && cible < N) showBig(cible);
  }
  function closeViewer() {
    if (current < 0) return;
    if (window.Amis) { Amis.monter(null, -1); Amis.outils(null, -1); }
    if (window.Social) Social.monter(null, null);
    Sons.jouer('fermer');
    current = -1;
    viewer.classList.remove('open');
    body.classList.remove('zoom');
    gridEl.style.transform = '';
    cartes().forEach(b => { b.classList.remove('cur'); remettre(b); lacher(b); });
    document.title = titreBase();
    history.replaceState(null, '', location.pathname + location.search);
    finZoom = setTimeout(() => { if (current < 0) { body.classList.remove('zoom-anim'); viewer.hidden = true; if (window.Amis) Amis.ranger(); } }, ZOOM_MS + 40);
  }
  addEventListener('resize', () => { if (current >= 0) { body.classList.remove('zoom-anim'); gridEl.style.transform = ''; const r = gridEl.getBoundingClientRect(); origine = { x: r.left, y: r.top }; cadrer(); requestAnimationFrame(() => body.classList.add('zoom-anim')); } });
  document.getElementById('close').addEventListener('click', e => { e.stopPropagation(); closeViewer(); });
  // un clic à côté de la photo referme
  document.addEventListener('click', e => { if (current >= 0 && !e.target.closest('.gcard, .top, #viewer button')) closeViewer(); });
  addEventListener('wheel', e => { if (current >= 0) e.preventDefault(); }, { passive: false });
  addEventListener('keydown', e => { if (current >= 0 && [' ', 'PageDown', 'PageUp', 'Home', 'End'].includes(e.key)) e.preventDefault(); });
  // glisser du doigt : gauche/droite/haut/bas
  let sw = null;
  addEventListener('touchstart', e => { if (current >= 0) sw = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
  // au doigt, la photo ouverte s'incline vers le doigt, comme sous la souris sur ordinateur
  addEventListener('touchmove', e => {
    if (current < 0) return;
    e.preventDefault();
    const b = cartes()[current];
    if (b && !document.body.classList.contains('crate-on')) suivre(b, e.touches[0]);
  }, { passive: false });
  addEventListener('touchend', e => {
    const b = current >= 0 && cartes()[current];
    if (b && tactile) lacher(b);
    if (sw == null || current < 0) return;
    const dx = e.changedTouches[0].clientX - sw[0], dy = e.changedTouches[0].clientY - sw[1]; sw = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 40) return;
    if (Math.abs(dx) > Math.abs(dy)) naviguer(dx < 0 ? 'droite' : 'gauche'); else naviguer(dy < 0 ? 'bas' : 'haut');
  });

  /* ---------- Lien direct vers une photo : …/#/012 ---------- */
  function route() {
    const m = location.hash.match(/^#\/(\d+)/);
    if (!m) { if (pick) closePick(); if (current >= 0) closeViewer(); return; }
    const i = parseInt(m[1], 10) - 1;
    if (i < 0 || i >= N) return;
    if (mode === 'grille') { if (i !== current) openViewer(i); return; }
    // on prend l'exemplaire de la photo qui passe près du coude du flux
    const off = coude / GAP;
    const g = i + N * Math.round((tTarget - off - i) / N);
    t = tTarget = g + off;
    openPick(g);
  }
  addEventListener('hashchange', route);

})();
