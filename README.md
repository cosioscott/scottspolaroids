# Scott's Polaroids

Album privé de polaroids, en ligne sur Cloudflare Pages (scottspolaroids.pages.dev).

- Site statique sans build : `index.html`, `style.css`, `app.js` (trajectoires, galerie), `crate.js` (galerie sur téléphone à l'horizontale), `amis.js` (album partagé), `musique.js` (playlist Spotify), `sons.js`, `gate.js`.
- Photos : `photos.json` + `photos/` (pleine taille) et `photos/mini/` (miniatures).
- `_worker.js` : mot de passe du site (secret `SITE_PASSWORD`), album partagé (bucket R2 `UPLOADS`), Spotify (`SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `ADMIN_PASSWORD`).
- Chaque push sur `main` met le site à jour.

## Version Pokémon (cette branche)

- Un album par génération (Kanto à Paldea), 1025 polaroids dans l'ordre du Pokédex, noms français.
- Tant qu'un portrait manque, le polaroid montre un fond de studio gris clair (`"attente": true` dans `photos.json`).
- Ajouter des portraits : nommer les images par numéro (`001.jpg`) ou par nom (`Bulbizarre.jpg`), puis `python3 outils/portraits.py ajouter DOSSIER`. Elles sont recadrées en portrait et mises dans le cadre ; une image détourée est cadrée serré sur le visage (tables `ZOOMS` et `VISAGES`), sur fond gris, avec un rendu de flash. Polaroid ouvert : le fond de la page est cette même photo, très floue.
- Site public, sans mot de passe : ne jamais ajouter ici de photo privée ni le lien d'invitation de la playlist. `_worker.js` ne sert que la musique (`/api/music`). Les photos de voyage restent sur `main`.
- Pas d'album partagé ni d'ajout de scans dans cette version. Ne pas fusionner dans `main` : cela remplacerait le site des voyages.
