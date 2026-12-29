/* Musique du site (playlist partagée Apple Music de Scott), sur toutes les pages.
 * Le serveur (_worker.js, /api/music) lit la playlist publique et donne pour chaque morceau
 * un extrait de 30 s (choix de Scott le 2026-12-22 : gratuit, sans abonnement pour les visiteurs).
 * Pas de lecture automatique (Scott a changé d'avis le 2026-12-22) : on lance avec le bouton ▶.
 * La pastille en bas à gauche montre le morceau en cours ; le bouton son du site coupe aussi la musique.
 * Les amis ajoutent des morceaux dans l'app Apple Music (« Add a song » = lien d'invitation). */
(() => {
  const surLeSite = () => document.documentElement.dataset.gate === 'server';
  const jouer = (...a) => { try { Sons.jouer(...a); } catch (_) {} };
  const sonActif = () => { try { return Sons.actif; } catch (_) { return true; } };
  const body = document.body;

  const el = document.createElement('aside');
  el.id = 'musique';
  el.className = 'absent';
  el.setAttribute('aria-label', 'Music');
  el.innerHTML = `
    <div class="m-pastille">
      <button type="button" class="m-pp" aria-label="Play music"><span class="m-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="m-icone" aria-hidden="true">▶</span></button>
      <button type="button" class="m-ouvre" aria-expanded="false" aria-label="Show the playlist">
        <img class="m-mini" alt="">
        <span class="m-quoi"><span class="m-t1"></span><span class="m-a1"></span></span>
      </button>
    </div>
    <div class="m-panneau" hidden>
      <div class="m-tete">
        <p>Shared playlist</p>
        <a class="m-ouvrir" target="_blank" rel="noopener">Open in Apple Music ↗</a>
      </div>
      <div class="m-encours">
        <img class="m-grande" alt="">
        <div class="m-txt"><span class="m-t m-t2"></span><span class="m-a m-a2"></span></div>
      </div>
      <div class="m-barre" aria-hidden="true"><i></i></div>
      <div class="m-cmd">
        <button type="button" class="m-prec" aria-label="Previous song">⏮</button>
        <button type="button" class="m-pp2" aria-label="Play">▶</button>
        <button type="button" class="m-suiv" aria-label="Next song">⏭</button>
      </div>
      <ol class="m-liste" aria-label="Songs"></ol>
      <a class="m-ajout" target="_blank" rel="noopener"><span aria-hidden="true">+</span> Add a song</a>
      <p class="m-etat">30-second previews. Songs are added in the Apple Music app.</p>
    </div>`;
  body.appendChild(el);
  const $ = s => el.querySelector(s);
  const panneau = $('.m-panneau'), ouvre = $('.m-ouvre'), liste = $('.m-liste');

  const audio = window.spAudio || new Audio();   // lecteur déjà autorisé par l'écran du mot de passe (Safari)
  audio.preload = 'auto';
  audio.volume = 0.2;   // musique à 20 % (demandé par Scott)
  let pistes = [], n = 0, veutJouer = false, ordre = [];

  /* ---------- panneau ---------- */
  const ouvert = () => !panneau.hidden;
  function basculer(on) {
    panneau.hidden = !on; ouvre.setAttribute('aria-expanded', on);
    el.classList.toggle('ouvert', on);
    jouer(on ? 'souleve' : 'fermer');
    if (on) { const li = liste.children[n]; li && li.scrollIntoView({ block: 'nearest' }); }
  }
  ouvre.addEventListener('click', () => basculer(!ouvert()));
  ['click', 'pointerdown'].forEach(t => el.addEventListener(t, e => e.stopPropagation()));
  el.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  el.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' && ouvert()) basculer(false); });
  addEventListener('click', () => { if (ouvert()) basculer(false); });

  /* ---------- affichage ---------- */
  function afficher() {
    const p = pistes[n];
    if (!p) return;
    $('.m-t1').textContent = $('.m-t2').textContent = p.title;
    $('.m-a1').textContent = $('.m-a2').textContent = p.artist;
    $('.m-mini').src = $('.m-grande').src = p.image || '';
    $('.m-ouvrir').href = p.url || $('.m-ouvrir').dataset.playlist;
    [...liste.children].forEach((li, i) => li.classList.toggle('actif', i === n));
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: p.title, artist: p.artist, album: 'Scott’s Polaroids', artwork: p.image ? [{ src: p.image, sizes: '300x300', type: 'image/jpeg' }] : [] });
    }
  }
  function etatLecture() {
    const joue = !audio.paused;
    el.classList.toggle('joue', joue);
    $('.m-icone').textContent = joue ? '❚❚' : '▶';
    $('.m-pp2').textContent = joue ? '❚❚' : '▶';
    $('.m-pp').setAttribute('aria-label', joue ? 'Pause music' : 'Play music');
    $('.m-pp2').setAttribute('aria-label', joue ? 'Pause' : 'Play');
  }
  audio.addEventListener('play', etatLecture);
  audio.addEventListener('pause', etatLecture);
  audio.addEventListener('timeupdate', () => { $('.m-barre i').style.transform = `scaleX(${audio.duration ? audio.currentTime / audio.duration : 0})`; });
  audio.addEventListener('ended', () => aller(n + 1, true));
  let ratés = 0;
  audio.addEventListener('playing', () => { ratés = 0; });
  audio.addEventListener('error', () => { if (++ratés < pistes.length) setTimeout(() => aller(n + 1, veutJouer), 400); });

  /* ---------- lecture ---------- */
  function aller(i, lancer) {
    if (!pistes.length) return;
    n = (i + pistes.length) % pistes.length;
    audio.src = pistes[n].preview;
    afficher();
    if (lancer) lire();
  }
  function lire() {
    veutJouer = true;
    if (!sonActif()) return;
    const pr = audio.play();
    if (pr) pr.catch(() => attendreGeste());
  }
  function pause() { veutJouer = false; audio.pause(); }
  // le navigateur refuse le son avant un geste : on démarre au premier clic, toucher ou touche
  let enAttente = false;
  function attendreGeste() {
    if (enAttente) return;
    enAttente = true;
    const go = () => {
      ['pointerdown', 'keydown', 'touchend'].forEach(t => removeEventListener(t, go, true));
      enAttente = false;
      if (veutJouer && sonActif() && audio.paused) audio.play().catch(() => {});
    };
    ['pointerdown', 'keydown', 'touchend'].forEach(t => addEventListener(t, go, true));
  }
  const pp = () => (audio.paused ? lire() : pause());
  $('.m-pp').addEventListener('click', pp);
  $('.m-pp2').addEventListener('click', pp);
  $('.m-prec').addEventListener('click', () => aller(audio.currentTime > 3 ? n : n - 1, !audio.paused || veutJouer));
  $('.m-suiv').addEventListener('click', () => aller(n + 1, !audio.paused || veutJouer));
  document.addEventListener('sp:son', e => { if (e.detail.on) { if (veutJouer) lire(); } else audio.pause(); });
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', lire);
      navigator.mediaSession.setActionHandler('pause', pause);
      navigator.mediaSession.setActionHandler('nexttrack', () => aller(n + 1, true));
      navigator.mediaSession.setActionHandler('previoustrack', () => aller(n - 1, true));
    } catch (_) {}
  }

  /* ---------- chargement ---------- */
  async function charger() {
    if (!surLeSite()) return;   // l'aperçu n'a pas de serveur : pas de musique
    let j = null;
    try { const r = await fetch('/api/music', { credentials: 'same-origin' }); j = await r.json(); } catch (_) {}
    if (!j) return;
    if (j.invite) $('.m-ajout').href = j.invite; else $('.m-ajout').remove();   // version publique : pas de lien d'invitation
    $('.m-ouvrir').dataset.playlist = j.playlist || '';
    $('.m-ouvrir').href = j.playlist || '';
    pistes = (j.tracks || []).filter(t => t && t.id);
    // extraits manquants (iTunes ne répond pas toujours au serveur) : le navigateur les demande lui-même
    const manque = pistes.filter(t => !t.preview).map(t => t.id).filter(id => /^\d+$/.test(id));
    for (let i = 0; i < manque.length; i += 150) {
      try {
        const r = await fetch('https://itunes.apple.com/lookup?country=fr&id=' + manque.slice(i, i + 150).join(','));
        const x = await r.json();
        const par = new Map((x.results || []).map(t => [String(t.trackId), t]));
        pistes.forEach(p => { const t = par.get(p.id); if (t && !p.preview) { p.preview = t.previewUrl || ''; if (!p.image && t.artworkUrl100) p.image = t.artworkUrl100.replace('100x100', '300x300'); } });
      } catch (_) {}
    }
    const toutes = pistes.slice();
    pistes = pistes.filter(t => /^(https:\/\/|\/[^/])/.test(t.preview || ''));
    if (!pistes.length) {
      // pas d'extrait disponible : la pastille reste visible et ouvre la playlist dans Apple Music
      console.warn('Music: no previews available', j.debug || '');
      el.classList.remove('absent'); el.classList.add('sans-extrait');
      const p = toutes[0];
      $('.m-t1').textContent = p ? p.title : 'Shared playlist';
      $('.m-a1').textContent = p ? p.artist : 'Apple Music';
      if (p && p.image) $('.m-mini').src = p.image;
      $('.m-pp').addEventListener('click', e => { e.stopImmediatePropagation(); open(j.playlist, '_blank', 'noopener'); }, true);
      return;
    }
    // ordre mélangé, différent à chaque visite
    for (let i = pistes.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [pistes[i], pistes[k]] = [pistes[k], pistes[i]]; }
    liste.replaceChildren(...pistes.map((p, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button'); b.type = 'button';
      const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; if (p.image) img.src = p.image;
      const t = document.createElement('span'); t.className = 'm-txt';
      const a = document.createElement('span'); a.className = 'm-t'; a.textContent = p.title;
      const c = document.createElement('span'); c.className = 'm-a'; c.textContent = p.artist;
      t.append(a, c); b.append(img, t);
      b.addEventListener('click', () => aller(i, true));
      li.append(b); return li;
    }));
    el.classList.remove('absent');
    aller(0, false);   // pas de lecture automatique (Scott le 2026-12-22) : on lance avec ▶
  }
  (window.gateOuverte || Promise.resolve()).then(charger);
})();
