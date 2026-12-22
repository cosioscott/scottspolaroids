/* Playlist partagée de l'album partagé, avec Apple Music (choix de Scott le 2026-12-22, à la place de Spotify).
 * Version simple, sans compte développeur : le site montre le lecteur Apple Music intégré de la playlist
 * collaborative de Scott, et « Add a song » ouvre la playlist dans Apple Music, où les amis invités ajoutent
 * leurs morceaux eux-mêmes (abonnement Apple Music nécessaire pour ajouter ; sans abonnement, le lecteur
 * ne joue que des extraits).
 *
 * À RÉGLER : coller ci-dessous les liens copiés dans Apple Music.
 *   playlist : Partager → Copier le lien (https://music.apple.com/…/playlist/…/pl.u-…)
 *   invite   : Collaborer → lien d'invitation (si vide, « Add a song » ouvre la playlist elle-même) */
const APPLE_MUSIC = {
  playlist: 'https://music.apple.com/fr/playlist/scotts-polaroids/pl.u-qxylKg6u8a2yjP',
  invite: 'https://music.apple.com/fr/playlist/pl.u-qxylKg6u8a2yjP?a=join&it=qK8wQv7cxGmoKAhnXbAl',
};

(() => {
  const jouer = (...a) => { try { Sons.jouer(...a); } catch (_) {} };
  const body = document.body;
  const lienOk = u => /^https:\/\/music\.apple\.com\//.test(u || '');
  const playlist = lienOk(APPLE_MUSIC.playlist) ? APPLE_MUSIC.playlist : '';
  const invite = lienOk(APPLE_MUSIC.invite) ? APPLE_MUSIC.invite : playlist;
  // le lecteur intégré = même adresse sur embed.music.apple.com
  const embed = playlist && playlist.replace('https://music.apple.com/', 'https://embed.music.apple.com/');

  const el = document.createElement('aside');
  el.id = 'musique';
  el.setAttribute('aria-label', 'Shared playlist');
  el.innerHTML = `
    <button type="button" class="m-pastille" aria-expanded="false">
      <span class="m-eq" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="m-titre">Shared playlist</span>
    </button>
    <div class="m-panneau" hidden>
      <div class="m-tete">
        <p>Shared playlist</p>
        <a class="m-ouvrir" target="_blank" rel="noopener">Open in Apple Music ↗</a>
      </div>
      <div class="m-lecteur"></div>
      <a class="m-ajout" target="_blank" rel="noopener"><span aria-hidden="true">+</span> Add a song</a>
      <p class="m-etat">Songs are added in the Apple Music app. Without Apple Music, the player plays previews.</p>
    </div>`;
  body.appendChild(el);
  const $ = s => el.querySelector(s);
  const pastille = $('.m-pastille'), panneau = $('.m-panneau');

  el.classList.toggle('absent', !playlist);   // pas de lien réglé : pas de pastille
  if (playlist) { $('.m-ouvrir').href = playlist; $('.m-ajout').href = invite; }

  const ouvert = () => !panneau.hidden;
  function basculer(on) {
    panneau.hidden = !on; pastille.setAttribute('aria-expanded', on);
    el.classList.toggle('ouvert', on);
    jouer(on ? 'souleve' : 'fermer');
    if (on && !$('.m-lecteur iframe')) {
      const f = document.createElement('iframe');
      f.src = embed; f.title = 'Shared playlist on Apple Music';
      f.height = 450; f.width = '100%'; f.loading = 'lazy';
      f.allow = 'autoplay *; encrypted-media *; fullscreen *; clipboard-write';
      f.setAttribute('sandbox', 'allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation');
      $('.m-lecteur').appendChild(f);
    }
  }
  pastille.addEventListener('click', e => { e.stopPropagation(); basculer(!ouvert()); });
  el.addEventListener('click', e => e.stopPropagation());
  el.addEventListener('pointerdown', e => e.stopPropagation());
  el.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  el.addEventListener('keydown', e => { if (e.key === 'Escape' && ouvert()) { e.stopPropagation(); basculer(false); } });
  addEventListener('click', () => { if (ouvert()) basculer(false); });
})();
