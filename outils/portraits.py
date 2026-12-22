#!/usr/bin/env python3
"""Version Pokémon : albums, polaroids en attente et portraits.

  python3 outils/portraits.py init noms.json     (re)crée photos.json et les fonds de studio
  python3 outils/portraits.py ajouter DOSSIER    met les images du dossier dans les polaroids

Une image s'appelle par son numéro (001.jpg, 25.png, 0025_nom.png) ou par le nom français (Bulbizarre.jpg).
Elle est recadrée en portrait (haut de l'image privilégié) dans la fenêtre du cadre ;
une image détourée (fond transparent) est posée sur le fond de studio de sa région.
Nécessite Pillow.
"""
import json, re, sys, unicodedata
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageOps

RACINE = Path(__file__).resolve().parent.parent
PHOTOS = RACINE / 'photos'
JSON = RACINE / 'photos.json'
FENETRE = (83, 163, 1090, 1468)      # fenêtre photo dans photos/cadre.jpg (x, y, largeur, hauteur)
MINI = (540, 860)
HAUT = 0.2                           # recadrage vertical : 0 = tout en haut, 0.5 = centré
# id, titre, premier et dernier numéro, trajectoire, couleur du fond de studio
REGIONS = [
    ('kanto', 'Kanto', 1, 151, 'ruban', '#b9584a'),
    ('johto', 'Johto', 152, 251, 'vague', '#c79a3f'),
    ('hoenn', 'Hoenn', 252, 386, 'canal', '#3f8a78'),
    ('sinnoh', 'Sinnoh', 387, 493, 'ruban', '#5a76a8'),
    ('unys', 'Unys', 494, 649, 'vague', '#6d6a70'),
    ('kalos', 'Kalos', 650, 721, 'canal', '#a9688f'),
    ('alola', 'Alola', 722, 809, 'ruban', '#d98a54'),
    ('galar', 'Galar', 810, 905, 'vague', '#7a62a0'),
    ('paldea', 'Paldea', 906, 1025, 'canal', '#7f8f45'),
]


def simple(s):
    s = s.replace('♀', 'f').replace('♂', 'm').replace('œ', 'oe').replace('Œ', 'oe')
    s = unicodedata.normalize('NFKD', s)
    return re.sub(r'[^a-z0-9]', '', s.encode('ascii', 'ignore').decode().lower())


def studio(couleur):
    """Fond de portrait : couleur unie, lumière douce derrière le sujet, bords plus sombres."""
    _, _, w, h = FENETRE
    fond = Image.new('RGB', (w, h), couleur)
    lueur = Image.new('L', (w // 8, h // 8), 0)
    d = ImageDraw.Draw(lueur)
    lw, lh = lueur.size
    d.ellipse((lw * .08, lh * .08, lw * .92, lh * .72), fill=150)
    lueur = lueur.filter(ImageFilter.GaussianBlur(24)).resize((w, h), Image.BICUBIC)
    fond = Image.composite(Image.new('RGB', (w, h), '#fff3e2'), Image.blend(fond, Image.new('RGB', (w, h), '#14100e'), .28), lueur)
    grain = Image.effect_noise((w, h), 14).convert('RGB')
    return Image.blend(fond, grain, .06)


def enregistrer(image, nom):
    x, y, w, h = FENETRE
    carte = Image.open(PHOTOS / 'cadre.jpg').convert('RGB')
    carte.paste(image, (x, y))
    carte.save(PHOTOS / f'{nom}.jpg', quality=90)
    carte.resize(MINI, Image.LANCZOS).save(PHOTOS / 'mini' / f'{nom}.jpg', quality=86)


def ecrire(data):
    JSON.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


def init(chemin):
    noms = json.loads(Path(chemin).read_text(encoding='utf-8'))
    # les portraits déjà ajoutés sont gardés
    faits = {p['numero'] for p in json.loads(JSON.read_text(encoding='utf-8'))['photos'] if 'numero' in p and not p.get('attente')}
    albums, photos = [], []
    for ident, titre, debut, fin, trajectoire, couleur in REGIONS:
        enregistrer(studio(couleur), f'fond-{ident}')
        albums.append({'id': ident, 'titre': titre, 'lieu': titre, 'trajectoire': trajectoire})
        for n in range(debut, fin + 1):
            num = f'{n:03d}'
            p = {'fichier': f'pk-{num}.jpg', 'album': ident, 'numero': num, 'lieu': f'No. {num} · {titre}', 'legende': noms[n - 1]}
            if num not in faits:
                p.update(fichier=f'fond-{ident}.jpg', attente=True)
            photos.append(p)
    ecrire({'albums': albums, 'photos': photos})
    print(f'{len(albums)} albums, {len(photos)} polaroids, {len(faits)} portraits gardés')


def ajouter(dossier):
    data = json.loads(JSON.read_text(encoding='utf-8'))
    par_num = {int(p['numero']): p for p in data['photos']}
    par_nom = {simple(p['legende']): p for p in data['photos']}
    couleurs = {r[0]: r[5] for r in REGIONS}
    n, ignores = 0, []
    for f in sorted(Path(dossier).iterdir()):
        if f.suffix.lower() not in ('.jpg', '.jpeg', '.png', '.webp'):
            continue
        num = re.match(r'[0-9]+(?=$|[ _-])', f.stem)      # 001, 0001_nom, 001 - nom
        p = par_num.get(int(num[0])) if num else par_nom.get(simple(f.stem))
        if not p:
            ignores.append(f.name)
            continue
        im = ImageOps.exif_transpose(Image.open(f)).convert('RGBA')
        _, _, w, h = FENETRE
        if im.getchannel('A').getextrema()[0] < 250:      # image détourée
            im = im.crop(im.getchannel('A').getbbox() or (0, 0, *im.size))
            im = ImageOps.contain(im, (int(w * .92), int(h * .86)), Image.LANCZOS)
            carte = studio(couleurs[p['album']]).convert('RGBA')
            x, y = (w - im.width) // 2, min(int(h * .54 - im.height / 2), h - im.height - int(h * .06))
            ombre = Image.new('L', (w // 8, h // 8), 0)      # ombre douce derrière le sujet
            ombre.paste(im.getchannel('A').resize((im.width // 8, im.height // 8)).point(lambda a: a * 2 // 5), (x // 8, y // 8 + 5))
            ombre = ombre.filter(ImageFilter.GaussianBlur(5)).resize((w, h), Image.BICUBIC)
            carte.paste('#14100e', (0, 0), ombre)
            carte.alpha_composite(im, (x, y))
        else:
            carte = ImageOps.fit(im, (w, h), Image.LANCZOS, centering=(.5, HAUT))
        enregistrer(carte.convert('RGB'), f"pk-{p['numero']}")
        p['fichier'] = f"pk-{p['numero']}.jpg"
        p.pop('attente', None)
        n += 1
    ecrire(data)
    print(f'{n} portraits ajoutés')
    if ignores:
        print('Noms non reconnus :', ', '.join(ignores))


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('init', 'ajouter'):
        sys.exit(__doc__)
    {'init': init, 'ajouter': ajouter}[sys.argv[1]](sys.argv[2])
