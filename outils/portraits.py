#!/usr/bin/env python3
"""Version Pokémon : albums, polaroids en attente et portraits.

  python3 outils/portraits.py init noms.json     (re)crée photos.json et les fonds de studio
  python3 outils/portraits.py ajouter DOSSIER    met les images du dossier dans les polaroids

Une image s'appelle par son numéro (001.jpg, 25.png, 0025_nom.png) ou par le nom français (Bulbizarre.jpg).
Elle est recadrée en portrait (haut de l'image privilégié) dans la fenêtre du cadre ;
une image détourée (fond transparent) est posée sur un dégradé à grain fait avec ses propres couleurs.
Nécessite Pillow.
"""
import colorsys, functools, json, re, sys, unicodedata
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

RACINE = Path(__file__).resolve().parent.parent
PHOTOS = RACINE / 'photos'
JSON = RACINE / 'photos.json'
FENETRE = (83, 163, 1090, 1468)      # fenêtre photo dans photos/cadre.jpg (x, y, largeur, hauteur)
MINI = (540, 860)
HAUT = 0.2                           # recadrage vertical : 0 = tout en haut, 0.5 = centré
FOND = '#f1f1f0'                     # fond de studio gris très clair, sans ombre, le même partout (choisi par Scott)
# id, titre, premier et dernier numéro, trajectoire
REGIONS = [
    ('kanto', 'Kanto', 1, 151, 'ruban'),
    ('johto', 'Johto', 152, 251, 'vague'),
    ('hoenn', 'Hoenn', 252, 386, 'canal'),
    ('sinnoh', 'Sinnoh', 387, 493, 'ruban'),
    ('unys', 'Unys', 494, 649, 'vague'),
    ('kalos', 'Kalos', 650, 721, 'canal'),
    ('alola', 'Alola', 722, 809, 'ruban'),
    ('galar', 'Galar', 810, 905, 'vague'),
    ('paldea', 'Paldea', 906, 1025, 'canal'),
]


def simple(s):
    s = s.replace('♀', 'f').replace('♂', 'm').replace('œ', 'oe').replace('Œ', 'oe')
    s = unicodedata.normalize('NFKD', s)
    return re.sub(r'[^a-z0-9]', '', s.encode('ascii', 'ignore').decode().lower())


def studio():
    """Fond de portrait : gris très clair, uni, avec un léger grain de papier photo."""
    _, _, w, h = FENETRE
    grain = Image.effect_noise((w, h), 14).convert('RGB')
    return Image.blend(Image.new('RGB', (w, h), FOND), grain, .03)


def palette(im):
    """Les 3 couleurs qui résument le sujet, de la plus présente à la moins présente."""
    petit = im.resize((96, 96), Image.BILINEAR)
    px = [p[:3] for p in list(petit.getdata()) if p[3] > 200]
    bande = Image.new('RGB', (len(px), 1))
    bande.putdata(px)
    q = bande.quantize(12, method=Image.MEDIANCUT, kmeans=4)
    pal = q.getpalette()
    couleurs = []
    for n, i in q.getcolors():
        c = tuple(pal[i * 3:i * 3 + 3])
        _, s, v = colorsys.rgb_to_hsv(*(x / 255 for x in c))
        # les contours noirs et les reflets blancs comptent peu, les couleurs vives davantage
        couleurs.append((n / len(px) * (.15 + s) * (.1 if v < .25 else 1), c))
    couleurs.sort(reverse=True)
    choix = [couleurs[0][1]]
    while len(choix) < 3:
        ecart = lambda c: min(sum((a - b) ** 2 for a, b in zip(c, d)) ** .5 for d in choix)
        choix.append(max(couleurs, key=lambda x: x[0] ** .5 * ecart(x[1]))[1])
    return choix


def adoucir(c, clair):
    """Même teinte, plus claire et un peu moins saturée : le sujet reste bien visible devant."""
    h, s, v = colorsys.rgb_to_hsv(*(x / 255 for x in c))
    c = colorsys.hsv_to_rgb(h, s * .85, max(v, .62))
    return tuple(round(255 * (x + (1 - x) * clair)) for x in c)


@functools.lru_cache(1)
def grain():
    _, _, w, h = FENETRE
    return Image.effect_noise((w, h), 62).convert('RGB')


def degrade(im):
    """Dégradé à grain aux couleurs du sujet."""
    _, _, w, h = FENETRE
    a, b, c = palette(im)
    lw, lh = w // 8, h // 8
    fond = Image.new('RGB', (lw, lh), adoucir(a, .5))
    d = ImageDraw.Draw(fond)
    d.ellipse((-lw * .5, -lh * .35, lw * .75, lh * .38), fill=adoucir(b, .22))
    d.ellipse((lw * .3, lh * .62, lw * 1.5, lh * 1.4), fill=adoucir(c, .22))
    d.ellipse((-lw * .4, lh * .72, lw * .45, lh * 1.3), fill=adoucir(a, .12))
    d.ellipse((lw * .12, lh * .3, lw * .88, lh * .74), fill=adoucir(a, .74))
    fond = fond.filter(ImageFilter.GaussianBlur(lw * .17)).resize((w, h), Image.BICUBIC)
    return ImageChops.soft_light(fond, grain())


def flou(masque, rayon):
    """Flou large calculé au quart de la taille."""
    w, h = masque.size
    return masque.resize((w // 4, h // 4), Image.BILINEAR).filter(ImageFilter.GaussianBlur(rayon / 4)).resize((w, h), Image.BICUBIC)


@functools.lru_cache(1)
def eclat():
    """Lumière du flash : forte au centre, elle tombe vite vers les bords."""
    _, _, w, h = FENETRE
    m = Image.new('L', (w // 8, h // 8), 92)
    ImageDraw.Draw(m).ellipse((-w * .004, h * .006, w * .129, h * .108), fill=255)
    return m.filter(ImageFilter.GaussianBlur(w / 8 * .2)).resize((w, h), Image.BICUBIC)


def photo_flash(im, fond, x, y):
    """Le sujet détouré, comme photographié à l'Instax avec le flash de face."""
    w, h = fond.size
    masque = Image.new('L', (w, h), 0)
    masque.paste(im.getchannel('A'), (x, y))
    # ombre portée du flash : nette, sombre, décalée sur le fond juste derrière
    ombre = ImageChops.offset(masque, 30, 26)
    ImageDraw.Draw(ombre).rectangle((0, 0, 30, h), fill=0)
    ImageDraw.Draw(ombre).rectangle((0, 0, w, 26), fill=0)
    ombre = ImageChops.lighter(ombre.filter(ImageFilter.GaussianBlur(7)).point(lambda v: v * 50 // 100), flou(masque, 60).point(lambda v: v * 22 // 100))
    carte = fond.copy()
    carte.paste('#1a1214', (0, 0), ombre)
    # sujet : plein éclairage de face, contours qui s'assombrissent
    sujet = Image.new('RGB', (w, h))
    sujet.paste(im.convert('RGB'), (x, y))
    volume = flou(masque, 46).point(lambda v: min(255, 60 + v * 215 // 255))
    sujet = ImageChops.multiply(sujet, Image.merge('RGB', [volume] * 3))
    sujet = sujet.point([min(255, round(v * 1.1 + 34 * (v / 255) ** 3)) for v in range(256)] * 3)
    carte.paste(sujet, (0, 0), masque)
    # chute de lumière, halo des hautes lumières
    carte = ImageChops.multiply(carte, Image.merge('RGB', [eclat()] * 3))
    hautes = carte.point([max(0, v - 205) * 3 for v in range(256)] * 3)
    carte = ImageChops.screen(carte, flou(hautes, 26).point(lambda v: v * 45 // 100))
    # rendu du film : noirs délavés un peu bleus, blancs chauds, contraste doux
    def film(bas, haut, g):
        return [round(bas + (haut - bas) * (v / 255) ** g) for v in range(256)]
    carte = carte.point(film(20, 255, .84) + film(24, 250, .87) + film(32, 236, .9))
    # la chimie de l'Instax : piqué doux, grain sur toute l'image
    carte = carte.filter(ImageFilter.GaussianBlur(1.1))
    return Image.blend(carte, ImageChops.soft_light(carte, grain()), .42)


def enregistrer(image, nom):
    x, y, w, h = FENETRE
    carte = Image.open(PHOTOS / 'cadre.jpg').convert('RGB')
    carte.paste(image, (x, y))
    carte.save(PHOTOS / f'{nom}.jpg', quality=76)
    carte.resize(MINI, Image.LANCZOS).save(PHOTOS / 'mini' / f'{nom}.jpg', quality=82)


def ecrire(data):
    JSON.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


def init(chemin):
    noms = json.loads(Path(chemin).read_text(encoding='utf-8'))
    # les portraits déjà ajoutés sont gardés
    faits = {p['numero'] for p in json.loads(JSON.read_text(encoding='utf-8'))['photos'] if 'numero' in p and not p.get('attente')}
    albums, photos = [], []
    for ident, titre, debut, fin, trajectoire in REGIONS:
        enregistrer(studio(), f'fond-{ident}')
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
            fond = degrade(im)
            x, y = (w - im.width) // 2, min(int(h * .54 - im.height / 2), h - im.height - int(h * .06))
            carte = photo_flash(im, fond, x, y)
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
