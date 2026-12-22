/* Réactions emoji et fil de commentaires sous chaque photo (tous les albums).
 * Sous la légende de la photo ouverte : les réactions déjà posées (emoji + nombre), un bouton pour en ajouter
 * (quelques emojis prêts + « + » pour n'importe quel autre) et un bouton « commentaires » qui ouvre le fil
 * dans un panneau (à droite sur ordinateur, en bas sur téléphone).
 * Serveur : /api/social (_worker.js), un fichier par photo dans R2. Sans serveur (aperçu), rien ne s'affiche. */
(() => {
  const PRETS = ['❤️', '😂', '😍', '🔥', '🥹', '😮'];
  const PLUS = ['👏', '🙌', '💯', '✨', '🥰', '😭', '🤣', '😎', '🤩', '😢', '👀', '🎉', '💀', '🙏', '👍', '🫶', '🍻', '📸', '🌊', '☀️', '🌧️', '🍕', '🧇', '🚲'];
  const jouer = (...a) => { try { Sons.jouer(...a); } catch (_) {} };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let uid = '';
  try { uid = localStorage.getItem('sp_uid') || ''; if (!uid) { uid = crypto.randomUUID(); localStorage.setItem('sp_uid', uid); } } catch (_) { uid = 'invite-' + Math.random().toString(36).slice(2, 12); }
  const nom = () => { try { return localStorage.getItem('sp_nom') || ''; } catch (_) { return ''; } };
  const garderNom = n => { try { localStorage.setItem('sp_nom', n); } catch (_) {} };

  let horsLigne = false;                       // pas de serveur : on n'affiche rien
  const cache = new Map();                     // id → { reactions, comments }
  async function appel(id, corps) {
    const r = await fetch('/api/social/' + encodeURIComponent(id), corps
      ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SP-Uid': uid }, body: JSON.stringify(corps) }
      : { headers: { 'X-SP-Uid': uid }, cache: 'no-store' });
    if (r.status === 503 || r.status === 404 || r.status === 405 || !(r.headers.get('Content-Type') || '').includes('json')) { horsLigne = true; throw new Error('hors ligne'); }
    if (!r.ok) throw new Error('http ' + r.status);
    const d = await r.json(); cache.set(id, d); return d;
  }

  /* ---------- la rangée sous la légende ---------- */
  const rangee = document.createElement('div');
  rangee.className = 'soc';
  rangee.innerHTML = `<div class="soc-chips"></div>
    <button type="button" class="soc-add" aria-label="Add a reaction" title="React"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="10" r="6.2" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="6.9" cy="8.6" r=".9" fill="currentColor"/><circle cx="11.1" cy="8.6" r=".9" fill="currentColor"/><path d="M6.4 11.4c.7 1.2 1.6 1.7 2.6 1.7s1.9-.5 2.6-1.7" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M16.5 2.8v4M14.5 4.8h4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></button>
    <button type="button" class="soc-com" aria-label="Comments"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 14.5H9l-3.6 2.8v-2.8H4A1.5 1.5 0 0 1 2.5 13V6A1.5 1.5 0 0 1 4 4.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg><span class="soc-n"></span></button>
    <div class="soc-pal" hidden>
      <div class="soc-prets">${PRETS.map(e => `<button type="button" data-e="${e}">${e}</button>`).join('')}<button type="button" class="soc-plus" aria-label="Other emoji">+</button></div>
      <div class="soc-tous" hidden>
        <div class="soc-grille">${PLUS.map(e => `<button type="button" data-e="${e}">${e}</button>`).join('')}</div>
        <input class="soc-libre" maxlength="16" placeholder="Or type any emoji" aria-label="Any emoji" enterkeyhint="done" autocomplete="off">
      </div>
    </div>`;
  const $r = s => rangee.querySelector(s);
  let idCourant = null;

  function chips(d) {
    $r('.soc-chips').innerHTML = (d ? d.reactions : []).map(x =>
      `<button type="button" class="soc-chip${x.mine ? ' moi' : ''}" data-e="${esc(x.e)}" title="${esc(x.names.join(', '))}"><span>${esc(x.e)}</span><b>${x.n}</b></button>`).join('');
    const n = d ? d.comments.length : 0;
    $r('.soc-n').textContent = n ? n : '';
    $r('.soc-com').setAttribute('aria-label', n ? `${n} comment${n > 1 ? 's' : ''}` : 'Comments');
  }
  // appelé par app.js quand une photo s'ouvre (ou change), avec le conteneur de la légende
  function monter(conteneur, id) {
    fermerPalette();
    if (!conteneur || !id || horsLigne) { rangee.remove(); idCourant = null; if (!id) fermerFil(); return; }
    idCourant = id;
    if (rangee.parentNode !== conteneur) conteneur.appendChild(rangee);
    chips(cache.get(id));
    if (fil.classList.contains('on')) remplirFil();
    appel(id).then(d => { if (idCourant === id) { chips(d); if (fil.classList.contains('on')) remplirFil(); } })
      .catch(() => { if (horsLigne) { rangee.remove(); fermerFil(); } });
  }
  async function reagir(e) {
    const id = idCourant; if (!id) return;
    // tout de suite à l'écran, puis la réponse du serveur
    const d = cache.get(id) || { reactions: [], comments: [] };
    const x = d.reactions.find(r => r.e === e);
    if (x) { x.mine = !x.mine; x.n += x.mine ? 1 : -1; } else d.reactions.push({ e, n: 1, mine: true, names: [] });
    d.reactions = d.reactions.filter(r => r.n > 0);
    chips(d); jouer('souleve');
    const b = $r(`.soc-chip[data-e="${CSS.escape(e)}"]`); if (b) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    try { const r = await appel(id, { action: 'react', e, name: nom() }); if (idCourant === id) chips(r); } catch (_) { appel(id).then(r => idCourant === id && chips(r)).catch(() => {}); }
  }
  function fermerPalette() { $r('.soc-pal').hidden = true; $r('.soc-tous').hidden = true; rangee.classList.remove('pal-on'); }
  rangee.addEventListener('click', e => {
    e.stopPropagation();
    const t = e.target.closest('button'); if (!t) return;
    if (t.classList.contains('soc-add')) { const p = $r('.soc-pal'); p.hidden = !p.hidden; rangee.classList.toggle('pal-on', !p.hidden); if (p.hidden) $r('.soc-tous').hidden = true; return; }
    if (t.classList.contains('soc-plus')) { const a = $r('.soc-tous'); a.hidden = !a.hidden; if (!a.hidden && !matchMedia('(pointer: coarse)').matches) $r('.soc-libre').focus({ preventScroll: true }); return; }
    if (t.classList.contains('soc-com')) { ouvrirFil(); return; }
    if (t.dataset.e) { reagir(t.dataset.e); if (!t.classList.contains('soc-chip')) fermerPalette(); }
  });
  // « + » : n'importe quel emoji tapé au clavier (sur iPhone, le clavier emoji)
  const libre = $r('.soc-libre');
  const premierEmoji = s => { try { const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' }); for (const { segment } of seg.segment(s)) if (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(segment)) return segment; } catch (_) { const m = s.match(/\p{Extended_Pictographic}(\ufe0f|\u200d\p{Extended_Pictographic})*/u); return m && m[0]; } return null; };
  libre.addEventListener('input', () => { const e = premierEmoji(libre.value); if (e) { libre.value = ''; libre.blur(); reagir(e); fermerPalette(); } });
  libre.addEventListener('keydown', e => { if (e.key !== 'Escape') e.stopPropagation(); if (e.key === 'Enter') { const x = premierEmoji(libre.value); libre.value = ''; if (x) { reagir(x); fermerPalette(); } } });
  document.addEventListener('click', e => { if (!rangee.contains(e.target)) fermerPalette(); });

  /* ---------- le fil de commentaires ---------- */
  const fil = document.createElement('aside');
  fil.className = 'soc-fil'; fil.setAttribute('aria-label', 'Comments');
  fil.innerHTML = `<header><h2>Comments</h2><button type="button" class="soc-x" aria-label="Close comments">×</button></header>
    <ol class="soc-liste"></ol>
    <form class="soc-form" novalidate>
      <input class="soc-nom" maxlength="40" placeholder="Your name" aria-label="Your name" autocomplete="nickname">
      <div class="soc-ligne"><textarea class="soc-txt" maxlength="500" rows="1" placeholder="Add a comment…" aria-label="Comment"></textarea><button type="submit" class="soc-envoi" aria-label="Send">↑</button></div>
      <p class="soc-etat" role="status"></p>
    </form>`;
  document.body.appendChild(fil);
  const $f = s => fil.querySelector(s);
  const quand = iso => {
    const t = new Date(iso), s = (Date.now() - t) / 1000;
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min'; if (s < 86400) return Math.floor(s / 3600) + ' h';
    if (s < 604800) return Math.floor(s / 86400) + ' d';
    return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  };
  function remplirFil() {
    const d = cache.get(idCourant);
    const l = d ? d.comments : [];
    $f('.soc-liste').innerHTML = l.length ? l.map(c => `<li data-id="${esc(c.id)}"><p class="soc-qui"><b>${esc(c.name || 'A friend')}</b><time>${esc(quand(c.date))}</time>${c.mine ? '<button type="button" class="soc-suppr">Delete</button>' : ''}</p><p class="soc-texte">${esc(c.text)}</p></li>`).join('')
      : '<li class="soc-vide">No comments yet. Say something nice.</li>';
    const ol = $f('.soc-liste'); ol.scrollTop = ol.scrollHeight;
  }
  function ouvrirFil() {
    if (!idCourant) return;
    const n = nom(); $f('.soc-nom').value = n; $f('.soc-nom').hidden = !!n;
    remplirFil();
    fil.classList.add('on'); document.body.classList.add('fil-on');
    jouer('ouvrir');
    if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => (n ? $f('.soc-txt') : $f('.soc-nom')).focus({ preventScroll: true }), 60);
  }
  function fermerFil() { if (!fil.classList.contains('on')) return; fil.classList.remove('on'); document.body.classList.remove('fil-on'); $f('.soc-txt').blur(); }
  $f('.soc-x').addEventListener('click', () => { fermerFil(); jouer('fermer'); });
  fil.addEventListener('click', e => e.stopPropagation());
  fil.addEventListener('pointerdown', e => e.stopPropagation());
  fil.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
  fil.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  fil.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); fermerFil(); return; } e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && e.target.classList.contains('soc-txt')) { e.preventDefault(); $f('.soc-form').requestSubmit(); } });
  const txt = $f('.soc-txt');
  txt.addEventListener('input', () => { txt.style.height = 'auto'; txt.style.height = Math.min(120, txt.scrollHeight) + 'px'; });
  $f('.soc-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = idCourant, texte = txt.value.trim(), n = ($f('.soc-nom').value || '').trim();
    if (!id || !texte) return;
    if (!n) { $f('.soc-nom').hidden = false; $f('.soc-nom').focus(); $f('.soc-etat').textContent = 'Add your name first.'; return; }
    garderNom(n); $f('.soc-nom').hidden = true;
    $f('.soc-etat').textContent = ''; $f('.soc-envoi').disabled = true;
    try {
      await appel(id, { action: 'comment', text: texte, name: n });
      txt.value = ''; txt.style.height = '';
      if (idCourant === id) { remplirFil(); chips(cache.get(id)); }
      jouer('declic');
    } catch (_) { $f('.soc-etat').textContent = 'It didn’t go through. Try again.'; }
    $f('.soc-envoi').disabled = false;
  });
  $f('.soc-liste').addEventListener('click', async e => {
    const b = e.target.closest('.soc-suppr'); if (!b) return;
    const li = b.closest('li'), id = idCourant;
    if (b.dataset.sur !== '1') { b.dataset.sur = '1'; b.textContent = 'Delete?'; return; }
    try { await appel(id, { action: 'delete', cid: li.dataset.id }); if (idCourant === id) { remplirFil(); chips(cache.get(id)); } } catch (_) { b.textContent = 'Try again'; }
  });

  window.Social = { monter, fermer: fermerFil };
})();
