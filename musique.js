/* Playlist partagée de l'album partagé : les amis cherchent un titre sur Spotify et l'ajoutent.
 * Les titres vont dans une vraie playlist Spotify (celle de Scott, via _worker.js /api/music),
 * jouée ici par le lecteur Spotify intégré. Elle se lance quand les polaroids défilent
 * (lecture auto de la trajectoire ou slideshow) et se met en pause quand ils s'arrêtent.
 * Sans compte Spotify connecté dans le navigateur, Spotify ne joue que des extraits de 30 s. */
(() => {
  const surLeSite = () => document.documentElement.dataset.gate === 'server';
  const jouer = (...a) => { try { Sons.jouer(...a); } catch (_) {} };
  const body = document.body;

  const el = document.createElement('aside');
  el.id = 'musique';
  el.setAttribute('aria-label', 'Shared playlist');
  el.innerHTML = `
    <button type="button" class="m-pastille" aria-expanded="false">
      <span class="m-eq" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="m-titre">Shared playlist</span><span class="m-n"></span>
    </button>
    <div class="m-panneau" hidden>
      <div class="m-tete">
        <p>Shared playlist</p>
        <a class="m-spotify" target="_blank" rel="noopener" hidden>Open in Spotify ↗</a>
      </div>
      <div class="m-lecteur"><div id="mEmbed"></div></div>
      <form class="m-cherche" role="search">
        <input type="search" placeholder="Add a song: search Spotify" aria-label="Search Spotify" autocomplete="off">
      </form>
      <ul class="m-resultats" aria-label="Search results"></ul>
      <p class="m-etat" role="status"></p>
      <ul class="m-liste" aria-label="Songs added by friends"></ul>
    </div>`;
  body.appendChild(el);
  const $ = s => el.querySelector(s);
  const pastille = $('.m-pastille'), panneau = $('.m-panneau'), etat = $('.m-etat');
  const champ = $('.m-cherche input'), resultats = $('.m-resultats'), liste = $('.m-liste');

  let infos = null, ctrl = null, lectureVoulue = false, minuteur = 0, chargeApi = null;
  const ouvert = () => !panneau.hidden;
  function basculer(on) {
    panneau.hidden = !on; pastille.setAttribute('aria-expanded', on);
    el.classList.toggle('ouvert', on);
    jouer(on ? 'souleve' : 'fermer');
    if (on && infos && infos.playlist) monterLecteur();
  }
  pastille.addEventListener('click', e => { e.stopPropagation(); basculer(!ouvert()); });
  el.addEventListener('click', e => e.stopPropagation());
  el.addEventListener('pointerdown', e => e.stopPropagation());
  el.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  el.addEventListener('keydown', e => { if (e.key === 'Escape' && ouvert()) { e.stopPropagation(); basculer(false); } else if (e.target.matches('input')) e.stopPropagation(); });
  addEventListener('click', () => { if (ouvert()) basculer(false); });

  const texte = (tag, cls, t) => { const n = document.createElement(tag); if (cls) n.className = cls; n.textContent = t; return n; };
  function ligne(t, action) {
    const li = document.createElement('li');
    const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy';
    if (t.image) img.src = t.image;
    const txt = document.createElement('div'); txt.className = 'm-txt';
    txt.append(texte('span', 'm-t', t.title || ''), texte('span', 'm-a', t.artist || ''));
    li.append(img, txt);
    if (action) li.append(action);
    else if (t.name) li.append(texte('span', 'm-qui', t.name));
    return li;
  }
  function rendre() {
    const n = infos ? infos.tracks.length : 0;
    $('.m-n').textContent = n ? ` · ${n} song${n > 1 ? 's' : ''}` : '';
    const lien = $('.m-spotify');
    lien.hidden = !(infos && infos.playlist);
    if (infos && infos.playlist) lien.href = infos.playlist.url;
    liste.replaceChildren(...(infos ? infos.tracks.slice().reverse().map(t => ligne(t)) : []));
    const actif = surLeSite() && infos && infos.connected;
    $('.m-cherche').hidden = !actif;
    el.classList.toggle('inactif', !actif);
    el.classList.toggle('absent', surLeSite() && !actif);   // en ligne, tant que Spotify n'est pas relié, on n'affiche pas la pastille
    if (!surLeSite()) etat.textContent = 'The playlist works on the real site: it can’t play in this preview.';
    else if (!infos || !infos.configured || !infos.connected) etat.textContent = 'Spotify isn’t connected yet.';
    else if (!n) etat.textContent = 'No songs yet. Search for one to start the playlist.';
    else etat.textContent = '';
  }
  async function charger() {
    if (!surLeSite()) { infos = null; rendre(); return; }
    try {
      const r = await fetch('/api/music', { credentials: 'same-origin', cache: 'no-store' });
      infos = r.ok ? await r.json() : null;
    } catch (_) { infos = null; }
    rendre();
    if (infos && infos.playlist && (ouvert() || lectureVoulue)) monterLecteur();
  }

  /* ---------- Lecteur Spotify intégré ---------- */
  function api() {
    if (chargeApi) return chargeApi;
    chargeApi = new Promise(ok => {
      window.onSpotifyIframeApiReady = IFrameAPI => ok(IFrameAPI);
      const s = document.createElement('script');
      s.src = 'https://open.spotify.com/embed/iframe-api/v1'; s.async = true;
      document.head.appendChild(s);
    });
    return chargeApi;
  }
  let montage = null;
  function monterLecteur() {
    if (ctrl || montage || !infos || !infos.playlist) return montage;
    montage = api().then(IFrameAPI => new Promise(ok => {
      IFrameAPI.createController(document.getElementById('mEmbed'), { uri: 'spotify:playlist:' + infos.playlist.id, width: '100%', height: 152 }, c => {
        ctrl = c;
        c.addListener('playback_update', e => { el.classList.toggle('joue', !e.data.isPaused); });
        if (lectureVoulue) c.play();
        ok(c);
      });
    }));
    return montage;
  }
  function rechargerLecteur() { if (ctrl && infos && infos.playlist) ctrl.loadUri('spotify:playlist:' + infos.playlist.id); }

  // les polaroids défilent → la playlist joue ; ils s'arrêtent → pause
  document.addEventListener('sp:lecture', e => {
    if (!body.classList.contains('album-amis') || !surLeSite() || !infos || !infos.playlist || !infos.tracks.length) return;
    clearTimeout(minuteur);
    if (e.detail.on) {
      lectureVoulue = true;
      if (ctrl) ctrl.resume ? ctrl.resume() : ctrl.play(); else monterLecteur();
    } else {
      minuteur = setTimeout(() => { lectureVoulue = false; if (ctrl) ctrl.pause(); }, 500);
    }
  });

  /* ---------- Recherche et ajout ---------- */
  let attente = 0, jeton = 0;
  champ.addEventListener('input', () => {
    clearTimeout(attente);
    const q = champ.value.trim();
    if (!q) { resultats.replaceChildren(); return; }
    attente = setTimeout(() => chercher(q), 300);
  });
  $('.m-cherche').addEventListener('submit', e => { e.preventDefault(); clearTimeout(attente); if (champ.value.trim()) chercher(champ.value.trim()); });
  async function chercher(q) {
    const moi = ++jeton;
    etat.textContent = 'Searching…';
    try {
      const r = await fetch('/api/music/search?q=' + encodeURIComponent(q), { credentials: 'same-origin' });
      const j = await r.json();
      if (moi !== jeton) return;
      if (!r.ok) throw new Error(j.error);
      const deja = new Set((infos?.tracks || []).map(t => t.uri));
      resultats.replaceChildren(...j.results.map(t => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'm-plus';
        if (deja.has(t.uri)) { b.textContent = '✓'; b.disabled = true; b.title = 'Already in the playlist'; }
        else { b.textContent = '+'; b.setAttribute('aria-label', `Add ${t.title}`); b.addEventListener('click', () => ajouter(t, b)); }
        return ligne(t, b);
      }));
      etat.textContent = j.results.length ? '' : 'Nothing found.';
    } catch (_) { if (moi === jeton) etat.textContent = 'Search didn’t work. Try again.'; }
  }
  async function ajouter(t, b) {
    b.disabled = true; b.textContent = '…';
    let nom = ''; try { nom = localStorage.getItem('sp_nom') || ''; } catch (_) {}
    try {
      const r = await fetch('/api/music/add', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...t, name: nom }) });
      if (r.status === 409) { b.textContent = '✓'; etat.textContent = 'Already in the playlist.'; return; }
      if (!r.ok) throw new Error();
      b.textContent = '✓';
      jouer('theme', true);
      infos.tracks.push({ ...t, name: nom, date: new Date().toISOString() });
      rendre();
      etat.textContent = `Added “${t.title}”.`;
      rechargerLecteur();
    } catch (_) { b.disabled = false; b.textContent = '+'; etat.textContent = 'It didn’t go through. Try again.'; }
  }

  (window.gateOuverte || Promise.resolve()).then(charger);
  rendre();
})();
