/* Galerie sur téléphone tenu à l'horizontale : les polaroids sont rangés debout dans une caisse,
 * on ne voit que leur tranche (légende en haut, numéro en bas).
 * - glisser du doigt : on fait défiler la rangée
 * - écarter deux doigts (ou Ctrl + molette) : les polaroids s'ouvrent en éventail et on voit les photos ;
 *   pincer : ils se referment
 * - toucher un polaroid : il sort de la caisse et s'affiche en grand ; glisser pour passer au suivant.
 * Notre propre code : même idée que la référence, rien n'en est repris. */
(() => {
  // seulement un téléphone (écran tactile) tenu à l'horizontale
  const mq = matchMedia('(orientation: landscape) and (max-height: 560px) and (pointer: coarse) and (hover: none)');
  const body = document.body;
  const jouer = (...a) => { try { Sons.jouer(...a); } catch (_) {} };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;

  const root = document.createElement('div');
  root.id = 'crate';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Every polaroid, standing in a row');
  root.innerHTML = '<div class="cr-row"></div><p class="cr-astuce">Spread two fingers to open</p>';
  body.appendChild(root);
  const row = root.querySelector('.cr-row'), astuce = root.querySelector('.cr-astuce');

  const box = document.createElement('div');
  box.id = 'crateBox'; box.hidden = true;
  box.innerHTML = '<div class="cb-fond"></div><figure class="cb-col"><div class="cb-carte"><img alt=""></div>' +
    '<figcaption><span class="cb-legende"></span><span class="cb-meta"></span></figcaption></figure>';
  body.appendChild(box);
  const bImg = box.querySelector('img'), bLeg = box.querySelector('.cb-legende'), bMeta = box.querySelector('.cb-meta'), bCol = box.querySelector('.cb-col');

  let items = [], liste = [];
  let dernierTic = null, tTic = 0;
  let c = 0, cT = 0, v = 0;           // position dans la rangée (en polaroids), cible, vitesse
  let z = 0, zT = 0;                  // 0 = fermés (tranches), 1 = ouverts en éventail
  let H = 300, W = 188, T = 12;       // hauteur et largeur d'un polaroid, épaisseur de la tranche
  let actif = false, raf = 0, ouvert = -1;

  /* ---------- Construction ---------- */
  function construire() {
    liste = window.Album ? Album.liste() : [];
    row.replaceChildren();
    items = liste.map((p, k) => {
      const it = document.createElement('div');
      it.className = 'cr-item';
      it.dataset.k = k;
      // teinte du papier légèrement différente d'un polaroid à l'autre, comme de vraies tranches
      const r = Math.sin((p.i + 1) * 12.9898) * 43758.5453; const ton = r - Math.floor(r);
      it.style.setProperty('--ton', ton.toFixed(3));
      const tranche = document.createElement('div'); tranche.className = 'cr-tranche';
      const l = document.createElement('span'); l.className = 'cr-leg'; l.textContent = (p.legende || '').toLowerCase();
      const n = document.createElement('span'); n.className = 'cr-num'; n.textContent = p.num;
      tranche.append(l, n);
      const face = document.createElement('div'); face.className = 'cr-face';
      const img = document.createElement('img'); img.alt = p.legende; img.loading = 'lazy'; img.decoding = 'async'; img.dataset.src = p.mini;
      face.append(img);
      it.append(tranche, face);
      row.append(it);
      return { el: it, img, charge: false };
    });
    c = cT = clamp(c, 0, Math.max(0, items.length - 1)); v = 0;
    mesurer();
  }
  function mesurer() {
    const vh = innerHeight;
    H = Math.min(vh - 100, 380); W = H * .628; T = clamp(H * .036, 9, 14);
    root.style.setProperty('--h', H + 'px'); root.style.setProperty('--w', W + 'px'); root.style.setProperty('--t', T + 'px');
    root.style.setProperty('--persp', Math.round(innerWidth * 1.35) + 'px');
  }
  const ecart = zz => lerp(T + 1.5, W * .56, zz);      // distance entre deux polaroids, fermés → ouverts

  /* ---------- Rendu ---------- */
  function rendre() {
    const vw = innerWidth, e = ecart(z), R = vw * .62;
    const ang = -62 * z;                                // les polaroids pivotent pour montrer leur face
    for (let k = 0; k < items.length; k++) {
      const { el } = items[k];
      const x = (k - c) * e;
      if (Math.abs(x) > vw * .75 + W) { if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'; continue; }
      el.style.visibility = '';
      // la rangée s'incurve vers le fond sur les côtés, comme une caisse vue de près
      const a = clamp(x / R, -1.25, 1.25);
      const px = Math.sin(a) * R, pz = -(1 - Math.cos(a)) * R * 1.1;
      el.style.transform = `translate3d(${px - (T / 2)}px,0,${pz}px) rotateY(${(a * 180 / Math.PI) * .9 + ang}deg)`;
      el.style.zIndex = 1000 - Math.round(Math.abs(x));
      const it = items[k];
      if (!it.charge && z > .02) { it.img.src = it.img.dataset.src; it.charge = true; }
    }
    root.classList.toggle('ouvert', z > .02);
    astuce.classList.toggle('cache', z > .02 || !items.length || ouvert >= 0);
  }
  // petit « tic » haptique quand un polaroid passe au centre ; appelé aussi depuis pointermove,
  // car l'iPhone ne fait vibrer que pendant un événement du doigt
  function tic(pos) {
    const k = Math.round(pos);
    if (k === dernierTic) return;
    const t = performance.now();
    if (dernierTic !== null && t - tTic > 45) { try { Sons.haptique(3); } catch (_) {} tTic = t; }
    dernierTic = k;
  }
  function boucle() {
    raf = 0;
    if (!actif) return;
    const tient = pointeurs.size > 0;
    if (!tient) {
      // élan après le geste, puis la rangée se cale sur un polaroid quand elle est ouverte
      if (Math.abs(v) > .002) { cT += v; v *= .93; }
      else if (zT > .5) cT = Math.round(cT);
      cT = clamp(cT, 0, Math.max(0, items.length - 1));
      z = lerp(z, zT, .16);
    }
    c = tient ? cT : lerp(c, cT, .2);
    // petit « tic » haptique chaque fois qu'un polaroid passe au centre (au plus un toutes les 45 ms)
    tic(c);
    rendre();
    if (tient || Math.abs(c - cT) > .001 || Math.abs(z - zT) > .001 || Math.abs(v) > .002) raf = requestAnimationFrame(boucle);
    else { c = cT; z = zT; rendre(); }
  }
  const relancer = () => { if (!raf) raf = requestAnimationFrame(boucle); };

  /* ---------- Gestes ---------- */
  const pointeurs = new Map();
  let geste = null, pinceZ0 = 0;
  const milieu = () => { const p = [...pointeurs.values()]; return { x: (p[0].x + p[1].x) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) }; };
  root.addEventListener('pointerdown', e => {
    if (ouvert >= 0) return;
    root.setPointerCapture?.(e.pointerId);
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    v = 0;
    if (pointeurs.size === 1) geste = { type: 'glisse', x0: e.clientX, y0: e.clientY, c0: cT, t0: performance.now(), lx: e.clientX, lt: performance.now(), bouge: false };
    else if (pointeurs.size === 2) {
      const m = milieu();
      geste = { type: 'pince', d0: m.d, z0: z, ancre: cT + (m.x - innerWidth / 2) / ecart(z) };
    }
    relancer();
  });
  root.addEventListener('pointermove', e => {
    if (!pointeurs.has(e.pointerId)) return;
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!geste) return;
    if (geste.type === 'glisse' && pointeurs.size === 1) {
      const dx = e.clientX - geste.x0;
      if (Math.abs(dx) + Math.abs(e.clientY - geste.y0) > 8) geste.bouge = true;
      const e1 = ecart(z) * (z < .5 ? 1.6 : 1);              // fermés, un doigt fait défiler plusieurs tranches
      cT = geste.c0 - dx / e1;
      tic(clamp(cT, 0, Math.max(0, items.length - 1)));
      const now = performance.now(), dt = Math.max(1, now - geste.lt);
      v = -(e.clientX - geste.lx) / e1 / dt * 16;
      geste.lx = e.clientX; geste.lt = now;
      const lim = Math.max(0, items.length - 1);
      if (cT < 0) cT *= .35; else if (cT > lim) cT = lim + (cT - lim) * .35;   // élastique au bout de la rangée
    } else if (geste.type === 'pince' && pointeurs.size >= 2) {
      const m = milieu();
      z = clamp(geste.z0 + Math.log2(m.d / geste.d0) * 1.1, -.08, 1.08);
      zT = z;
      cT = geste.ancre - (m.x - innerWidth / 2) / ecart(clamp(z, 0, 1));
    }
    relancer();
  });
  function fin(e) {
    if (!pointeurs.has(e.pointerId)) return;
    pointeurs.delete(e.pointerId);
    if (geste && (geste.type === 'pince' || geste.type === 'attente')) {
      if (geste.type === 'pince') pinceZ0 = geste.z0;
      if (pointeurs.size === 0) {
        // on lâche : les polaroids finissent de s'ouvrir ou de se refermer
        zT = z > (pinceZ0 > .5 ? .7 : .3) ? 1 : 0;
        if (zT !== Math.round(pinceZ0)) jouer(zT ? 'ouvrir' : 'fermer');
        geste = null;
      } else geste = { type: 'attente' };   // un doigt reste posé : on attend qu'il se lève
    } else if (geste && geste.type === 'glisse' && pointeurs.size === 0) {
      if (!geste.bouge && performance.now() - geste.t0 < 450) { v = 0; toucher(e.clientX, e.clientY); }
      geste = null;
    } else if (pointeurs.size === 0) geste = null;
    relancer();
  }
  root.addEventListener('pointerup', fin);
  root.addEventListener('pointercancel', fin);
  root.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.ctrlKey) { zT = z = clamp(z - e.deltaY * .01, 0, 1); if (!pointeurs.size) zT = z; }
    else cT = clamp(cT + (e.deltaX || e.deltaY) / ecart(z) * .5, 0, Math.max(0, items.length - 1));
    relancer();
    clearTimeout(root._w); root._w = setTimeout(() => { zT = z > .5 ? 1 : 0; relancer(); }, 220);
  }, { passive: false });

  // quel polaroid est sous le doigt ? (le plus proche de l'avant si plusieurs se chevauchent)
  function toucher(x, y) {
    const sous = document.elementsFromPoint(x, y).map(n => n.closest && n.closest('.cr-item')).filter(Boolean);
    let k = sous.length ? +sous[0].dataset.k : Math.round(cT + (x - innerWidth / 2) / ecart(z));
    if (!(k >= 0 && k < items.length)) return;
    ouvrir(k);
  }

  /* ---------- Polaroid en grand ---------- */
  function montrer(k) {
    const p = liste[k];
    bImg.src = p.mini; bImg.alt = p.legende;
    const full = new Image(); full.src = p.src; full.onload = () => { if (ouvert === k) bImg.src = p.src; };
    bLeg.textContent = p.legende;
    bMeta.textContent = [p.lieu, p.date].filter(Boolean).join('  ·  ');
    document.title = `${p.legende || p.num} · Polaroids`;
  }
  function ouvrir(k) {
    ouvert = k; cT = k; v = 0; relancer(); astuce.classList.add('cache');
    montrer(k);
    box.hidden = false; box.classList.remove('ferme'); void box.offsetWidth; box.classList.add('on');
    jouer('ouvrir');
  }
  function fermer() {
    if (ouvert < 0) return;
    ouvert = -1; relancer();
    box.classList.remove('on'); box.classList.add('ferme');
    jouer('fermer');
    setTimeout(() => { if (ouvert < 0) { box.hidden = true; box.classList.remove('ferme'); } }, 320);
  }
  function suivant(d) {
    const k = ouvert + d;
    if (k < 0 || k >= liste.length) { bCol.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-d * 14}px)` }, { transform: 'translateX(0)' }], { duration: 260 }); return; }
    ouvert = k; cT = k; relancer();
    bCol.animate([{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: `translateX(${-d * 40}px)` }], { duration: 140, easing: 'ease-in' }).onfinish = () => {
      montrer(k);
      bCol.animate([{ opacity: 0, transform: `translateX(${d * 40}px)` }, { opacity: 1, transform: 'translateX(0)' }], { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' });
    };
    jouer('pas');
  }
  let bx = null;
  box.addEventListener('pointerdown', e => { bx = { x: e.clientX, y: e.clientY }; });
  box.addEventListener('pointerup', e => {
    if (!bx) return;
    const dx = e.clientX - bx.x, dy = e.clientY - bx.y; bx = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) suivant(dx < 0 ? 1 : -1);
    else if (Math.abs(dx) + Math.abs(dy) < 10) fermer();
  });
  addEventListener('keydown', e => {
    if (!actif) return;
    if (ouvert >= 0) {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); fermer(); }
      else if (e.key === 'ArrowRight') suivant(1); else if (e.key === 'ArrowLeft') suivant(-1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { cT = clamp(Math.round(cT) + (e.key === 'ArrowRight' ? 1 : -1), 0, items.length - 1); relancer(); }
    else if (e.key === 'Enter' && items.length) ouvrir(Math.round(cT));
  }, true);

  /* ---------- Quand l'afficher ---------- */
  function maj() {
    const doit = mq.matches && body.classList.contains('mode-grille');
    if (doit && !actif) {
      actif = true; body.classList.add('crate-on'); construire();
      z = zT = 0; c = cT = Math.max(0, items.length - 1) / 2;   // la rangée arrive centrée
      root.classList.remove('arrive'); void root.offsetWidth; root.classList.add('arrive');
      relancer();
    } else if (!doit && actif) {
      actif = false; body.classList.remove('crate-on'); fermer(); box.hidden = true;
    }
  }
  addEventListener('sp:vue', () => { if (actif) { construire(); relancer(); } maj(); });
  mq.addEventListener('change', maj);
  addEventListener('resize', () => { if (actif) { mesurer(); relancer(); } });
  setTimeout(maj, 0);
})();
