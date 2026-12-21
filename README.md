# Scott's Polaroids

Album privé de polaroids, en ligne sur Cloudflare Pages (scottspolaroids.pages.dev).

- Site statique sans build : `index.html`, `style.css`, `app.js` (trajectoires, galerie), `crate.js` (galerie sur téléphone à l'horizontale), `amis.js` (album partagé), `musique.js` (playlist Spotify), `sons.js`, `gate.js`.
- Photos : `photos.json` + `photos/` (pleine taille) et `photos/mini/` (miniatures).
- `_worker.js` : mot de passe du site (secret `SITE_PASSWORD`), album partagé (bucket R2 `UPLOADS`), Spotify (`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `ADMIN_PASSWORD`).
- Chaque push sur `main` met le site à jour.
