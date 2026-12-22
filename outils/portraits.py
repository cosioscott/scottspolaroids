#!/usr/bin/env python3
"""Version Pokémon : albums, polaroids en attente et portraits.

  python3 outils/portraits.py init noms.json     (re)crée photos.json et les fonds de studio
  python3 outils/portraits.py ajouter DOSSIER    met les images du dossier dans les polaroids

Une image s'appelle par son numéro (001.jpg, 25.png, 0025_nom.png) ou par le nom français (Bulbizarre.jpg).
Elle est recadrée en portrait (haut de l'image privilégié) dans la fenêtre du cadre ;
une image détourée (fond transparent) est posée sur le fond gris, cadrée serré, avec un rendu de flash ;
ses couleurs principales sont notées dans photos.json pour le fond de la page.
Nécessite Pillow.
"""
import colorsys, functools, json, re, sys, unicodedata
from multiprocessing import Pool
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

RACINE = Path(__file__).resolve().parent.parent
PHOTOS = RACINE / 'photos'
JSON = RACINE / 'photos.json'
FENETRE = (83, 163, 1090, 1468)      # fenêtre photo dans photos/cadre.jpg (x, y, largeur, hauteur)
MINI = (540, 860)
HAUT = 0.2                           # recadrage vertical : 0 = tout en haut, 0.5 = centré
FOND = '#f1f1f0'                     # fond de studio gris très clair, le même partout (choisi par Scott)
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


# cadrage serré : numéro -> (zoom, position du visage dans l'image, de 0 à 1 en largeur puis en hauteur)
ZOOMS = {
    1: (1.45, 0.38, 0.5), 2: (1.7, 0.7, 0.52), 3: (1.9, 0.5, 0.78), 4: (1.7, 0.4, 0.22), 5: (1.8, 0.38, 0.2),
    6: (2.2, 0.47, 0.1), 7: (1.7, 0.42, 0.2), 8: (1.7, 0.38, 0.38), 9: (1.9, 0.68, 0.12), 10: (1.7, 0.45, 0.22),
    11: (1.7, 0.35, 0.32), 12: (2, 0.44, 0.6), 13: (1.7, 0.3, 0.3), 14: (1.9, 0.45, 0.22), 15: (2, 0.48, 0.3),
    16: (1.7, 0.25, 0.2), 17: (2, 0.35, 0.35), 18: (2, 0.8, 0.4), 19: (1.8, 0.35, 0.55), 20: (1.6, 0.3, 0.28),
    21: (1.8, 0.6, 0.35), 22: (2.1, 0.22, 0.7), 23: (1.8, 0.27, 0.2), 24: (1.7, 0.55, 0.32), 25: (1.7, 0.32, 0.35),
    26: (2, 0.25, 0.25), 27: (1.6, 0.35, 0.22), 28: (1.8, 0.75, 0.4), 29: (1.6, 0.3, 0.25), 30: (1.8, 0.52, 0.42),
    31: (1.7, 0.5, 0.2), 32: (1.7, 0.35, 0.75), 33: (1.8, 0.42, 0.75), 34: (1.7, 0.42, 0.42), 35: (1.55, 0.45, 0.4),
    36: (1.7, 0.48, 0.38), 37: (1.8, 0.22, 0.28), 38: (1.9, 0.75, 0.22), 39: (1.45, 0.45, 0.5), 40: (1.7, 0.55, 0.42),
    41: (2.1, 0.55, 0.35), 42: (1.9, 0.37, 0.65), 43: (2, 0.27, 0.62), 44: (1.9, 0.48, 0.55), 45: (1.9, 0.55, 0.62),
    46: (1.6, 0.42, 0.45), 47: (1.6, 0.4, 0.52), 48: (1.6, 0.65, 0.45), 49: (2.3, 0.37, 0.62), 50: (1.6, 0.42, 0.3),
    51: (1.6, 0.4, 0.4), 52: (1.8, 0.45, 0.32), 53: (2, 0.7, 0.22), 54: (1.6, 0.4, 0.3), 55: (1.8, 0.4, 0.32),
    56: (2, 0.37, 0.42), 57: (1.9, 0.38, 0.48), 58: (1.7, 0.55, 0.28), 59: (1.8, 0.24, 0.27), 60: (1.8, 0.28, 0.25),
    61: (1.7, 0.42, 0.2), 62: (1.8, 0.5, 0.22), 63: (1.7, 0.42, 0.4), 64: (1.8, 0.55, 0.32), 65: (1.9, 0.5, 0.32),
    66: (1.7, 0.62, 0.28), 67: (1.8, 0.42, 0.15), 68: (1.8, 0.5, 0.35), 69: (1.8, 0.35, 0.25), 70: (1.7, 0.42, 0.5),
    71: (1.7, 0.4, 0.4), 72: (1.7, 0.5, 0.4), 73: (1.8, 0.5, 0.45), 74: (2, 0.4, 0.6), 75: (2, 0.42, 0.5),
    76: (2, 0.3, 0.6), 77: (1.9, 0.18, 0.25), 78: (2, 0.65, 0.25), 79: (2.2, 0.25, 0.65), 80: (1.7, 0.35, 0.22),
    81: (1.8, 0.45, 0.5), 82: (1.7, 0.5, 0.42), 83: (1.7, 0.52, 0.35), 84: (2, 0.65, 0.28), 85: (2, 0.4, 0.25),
    86: (1.9, 0.37, 0.8), 87: (1.9, 0.25, 0.32), 88: (1.6, 0.4, 0.28), 89: (1.6, 0.52, 0.3), 90: (1.5, 0.4, 0.55),
    91: (1.8, 0.47, 0.58), 92: (1.6, 0.42, 0.6), 93: (1.8, 0.55, 0.5), 94: (1.6, 0.45, 0.5), 95: (1.9, 0.22, 0.5),
    96: (1.6, 0.55, 0.18), 97: (1.9, 0.47, 0.28), 98: (2, 0.5, 0.55), 99: (1.9, 0.42, 0.6), 100: (1.4, 0.6, 0.5),
    101: (1.4, 0.42, 0.5), 102: (1.7, 0.52, 0.35), 103: (1.9, 0.47, 0.58), 104: (1.8, 0.5, 0.28), 105: (1.8, 0.25, 0.45),
    106: (1.9, 0.4, 0.22), 107: (1.9, 0.65, 0.25), 108: (1.7, 0.4, 0.2), 109: (2.1, 0.5, 0.42), 110: (1.7, 0.35, 0.45),
    111: (1.7, 0.35, 0.65), 112: (1.8, 0.32, 0.3), 113: (1.6, 0.42, 0.22), 114: (1.45, 0.5, 0.47), 115: (1.7, 0.52, 0.15),
    116: (1.7, 0.3, 0.2), 117: (1.8, 0.3, 0.25), 118: (2.2, 0.7, 0.6), 119: (2.1, 0.25, 0.35), 120: (1.7, 0.42, 0.5),
    121: (1.7, 0.45, 0.47), 122: (1.8, 0.43, 0.25), 123: (2, 0.42, 0.28), 124: (1.8, 0.42, 0.25), 125: (1.8, 0.4, 0.3),
    126: (1.8, 0.5, 0.3), 127: (1.8, 0.5, 0.45), 128: (1.8, 0.18, 0.45), 129: (1.7, 0.25, 0.38), 130: (2, 0.18, 0.3),
    131: (1.9, 0.4, 0.15), 132: (1.45, 0.55, 0.33), 133: (1.8, 0.4, 0.5), 134: (1.9, 0.47, 0.32), 135: (1.7, 0.25, 0.3),
    136: (1.8, 0.22, 0.5), 137: (1.6, 0.4, 0.3), 138: (1.6, 0.6, 0.68), 139: (1.7, 0.43, 0.65), 140: (1.45, 0.45, 0.55),
    141: (1.9, 0.42, 0.32), 142: (2.2, 0.32, 0.25), 143: (1.7, 0.5, 0.28), 144: (2, 0.35, 0.32), 145: (2, 0.42, 0.35),
    146: (2.5, 0.75, 0.5), 147: (2.3, 0.75, 0.28), 148: (2, 0.5, 0.25), 149: (1.8, 0.35, 0.15), 150: (2, 0.55, 0.15),
    151: (1.9, 0.33, 0.3),
}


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


@functools.lru_cache(1)
def grain():
    _, _, w, h = FENETRE
    return Image.effect_noise((w, h), 62).convert('RGB')


def flou(masque, rayon):
    """Flou large calculé au quart de la taille."""
    w, h = masque.size
    return masque.resize((w // 4, h // 4), Image.BILINEAR).filter(ImageFilter.GaussianBlur(rayon / 4)).resize((w, h), Image.BICUBIC)


@functools.lru_cache(1)
def eclat():
    """Lumière du flash : forte au centre, elle tombe vite vers les bords."""
    _, _, w, h = FENETRE
    m = Image.new('L', (w // 8, h // 8), 74)
    ImageDraw.Draw(m).ellipse((-w * .004, h * .006, w * .129, h * .108), fill=255)
    return m.filter(ImageFilter.GaussianBlur(w / 8 * .2)).resize((w, h), Image.BICUBIC)


def photo_flash(im, fond, x, y):
    """Le sujet détouré, comme photographié à l'Instax avec le flash de face."""
    w, h = fond.size
    masque = Image.new('L', (w, h), 0)
    masque.paste(im.getchannel('A'), (x, y))
    # ombre du flash : l'éclair est à gauche de l'objectif, l'ombre tombe donc à droite, dure et dense,
    # à peine plus grande que le sujet, collée au mur juste derrière lui
    a = im.getchannel('A')
    grande = a.resize((round(a.width * 1.025), round(a.height * 1.025)), Image.BILINEAR)
    dure = Image.new('L', (w, h), 0)
    dure.paste(grande, (x + 34, y + 20))
    penombre = dure.filter(ImageFilter.GaussianBlur(16)).point(lambda v: v * 34 // 100)
    ombre = ImageChops.lighter(dure.filter(ImageFilter.GaussianBlur(4)).point(lambda v: v * 66 // 100), penombre)
    carte = fond.point(lambda v: v * 90 // 100)      # le mur, plus loin, reçoit moins de lumière
    carte.paste('#140e12', (0, 0), ombre)
    # sujet : plein éclairage de face, contours qui s'assombrissent
    sujet = Image.new('RGB', (w, h))
    sujet.paste(im.convert('RGB'), (x, y))
    volume = flou(masque, 46).point(lambda v: min(255, 60 + v * 215 // 255))
    sujet = ImageChops.multiply(sujet, Image.merge('RGB', [volume] * 3))
    sujet = sujet.point([min(255, round(v * 1.14 + 44 * (v / 255) ** 3)) for v in range(256)] * 3)
    carte.paste(sujet, (0, 0), masque)
    # chute de lumière, halo des hautes lumières
    carte = ImageChops.multiply(carte, Image.merge('RGB', [eclat()] * 3))
    hautes = carte.point([max(0, v - 205) * 3 for v in range(256)] * 3)
    carte = ImageChops.screen(carte, flou(hautes, 26).point(lambda v: v * 45 // 100))
    # rendu du film : noirs délavés un peu bleus, blancs chauds, contraste doux
    def film(bas, haut, g):
        return [round(bas + (haut - bas) * (v / 255) ** g) for v in range(256)]
    carte = carte.point(film(21, 252, .86) + film(23, 251, .87) + film(28, 247, .88))
    # la chimie de l'Instax : piqué doux, grain sur toute l'image
    carte = carte.filter(ImageFilter.GaussianBlur(1.1))
    return Image.blend(carte, ImageChops.soft_light(carte, grain()), .42)


def cadrer(im, numero):
    """Taille et place du sujet : cadrage serré sur le visage, un peu de travers, le corps dépasse du cadre."""
    _, _, w, h = FENETRE
    zoom, fx, fy = ZOOMS.get(numero, (1.7, .5, .3))
    im = im.rotate((numero * 37 % 7 - 3) * 1.3, Image.BICUBIC, expand=True)
    im = im.crop(im.getchannel('A').getbbox())
    im = ImageOps.contain(im, (int(w * .92 * zoom), int(h * .86 * zoom)), Image.LANCZOS)
    # visage jamais tout à fait au centre, comme une photo prise vite
    cx, cy = .5 + (numero * 53 % 11 - 5) * .014, .42 + (numero * 29 % 7 - 3) * .014
    return im, int(w * cx - fx * im.width), int(h * cy - fy * im.height)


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
    faits = {p['numero']: p for p in json.loads(JSON.read_text(encoding='utf-8'))['photos'] if 'numero' in p and not p.get('attente')}
    albums, photos = [], []
    for ident, titre, debut, fin, trajectoire in REGIONS:
        enregistrer(studio(), f'fond-{ident}')
        albums.append({'id': ident, 'titre': titre, 'lieu': titre, 'trajectoire': trajectoire})
        for n in range(debut, fin + 1):
            num = f'{n:03d}'
            p = {'fichier': f'pk-{num}.jpg', 'album': ident, 'numero': num, 'lieu': f'No. {num} · {titre}', 'legende': noms[n - 1]}
            if num not in faits:
                p.update(fichier=f'fond-{ident}.jpg', attente=True)
            elif faits[num].get('couleurs'):
                p['couleurs'] = faits[num]['couleurs']
            photos.append(p)
    ecrire({'albums': albums, 'photos': photos})
    print(f'{len(albums)} albums, {len(photos)} polaroids, {len(faits)} portraits gardés')


def developper(tache):
    """Une image -> un polaroid (photos/ et photos/mini/). Rend le numéro et les couleurs du sujet."""
    fichier, num = tache
    im = ImageOps.exif_transpose(Image.open(fichier)).convert('RGBA')
    _, _, w, h = FENETRE
    if im.getchannel('A').getextrema()[0] < 250:      # image détourée
        im = im.crop(im.getchannel('A').getbbox() or (0, 0, *im.size))
        couleurs = palette(im)
        sujet, x, y = cadrer(im, int(num))
        carte = photo_flash(sujet, studio(), x, y)
    else:
        couleurs = palette(im)
        carte = ImageOps.fit(im, (w, h), Image.LANCZOS, centering=(.5, HAUT)).convert('RGB')
    enregistrer(carte, f'pk-{num}')
    return num, ['#%02x%02x%02x' % c for c in couleurs]


def ajouter(dossier):
    data = json.loads(JSON.read_text(encoding='utf-8'))
    par_num = {int(p['numero']): p for p in data['photos']}
    par_nom = {simple(p['legende']): p for p in data['photos']}
    taches, ignores = [], []
    for f in sorted(Path(dossier).iterdir()):
        if f.suffix.lower() not in ('.jpg', '.jpeg', '.png', '.webp'):
            continue
        num = re.match(r'[0-9]+(?=$|[ _-])', f.stem)      # 001, 0001_nom, 001 - nom
        p = par_num.get(int(num[0])) if num else par_nom.get(simple(f.stem))
        if p:
            taches.append((f, p['numero']))
        else:
            ignores.append(f.name)
    with Pool() as pool:
        for num, couleurs in pool.imap_unordered(developper, taches):
            p = par_num[int(num)]
            p.update(fichier=f'pk-{num}.jpg', couleurs=couleurs)      # couleurs : fond de la page quand la photo est ouverte
            p.pop('attente', None)
    ecrire(data)
    print(f'{len(taches)} portraits ajoutés')
    if ignores:
        print('Noms non reconnus :', ', '.join(ignores))


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('init', 'ajouter'):
        sys.exit(__doc__)
    {'init': init, 'ajouter': ajouter}[sys.argv[1]](sys.argv[2])
