#!/usr/bin/env python3
"""Version Pokémon : albums, polaroids en attente et portraits.

  python3 outils/portraits.py init noms.json     (re)crée photos.json et les fonds de studio
  python3 outils/portraits.py ajouter DOSSIER    met les images du dossier dans les polaroids

Une image s'appelle par son numéro (001.jpg, 25.png, 0025_nom.png) ou par le nom français (Bulbizarre.jpg).
Elle est recadrée en portrait (haut de l'image privilégié) dans la fenêtre du cadre ;
une image détourée (fond transparent) est posée sur le fond gris, cadrée serré, avec un rendu de flash.
Nécessite Pillow.
"""
import functools, json, re, sys, unicodedata
from multiprocessing import Pool
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps, ImageStat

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
    ('galar', 'Galar & Hisui', 810, 905, 'vague'),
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


# à partir du numéro 152 : position du visage seule (3465 = 34 % en largeur, 65 % en hauteur) ; le zoom est calculé (cadrer)
VISAGES = """
    3465 3035 5022 6535 6030 3018 3525 2535 4540 4035 5018 5028 4532 5035 3030 4060 4070 5538 4560 4040
    4552 6045 4045 4528 3030 4040 4512 5535 4028 4010 4532 5045 5038 4828 7032 4568 3560 4060 6538 5065
    4530 3055 5035 5028 2832 8035 3035 4040 6040 5035 4828 2212 5030 5046 3070 5042 3025 4535 6525 7030
    4028 6513 4545 4534 4035 4512 4035 3030 2568 2575 7070 3058 6030 4532 4040 1535 3018 3325 3528 4032
    3535 6518 2535 4532 3040 5080 4545 4555 3535 4025 6020 1525 2818 2032 3548 6055 3018 2825 6838 4560
    4525 2515 3515 4045 3030 6015 3860 4035 3535 2035 2025 2060 1560 6535 4560 3548 6055 6065 6575 5035
    4535 4062 4030 3540 2520 2022 3548 4520 4560 5532 7018 5038 3565 4540 3520 2572 2055 6040 3040 3060
    5040 4552 4555 3050 5035 5028 3535 5035 6545 4040 5542 7540 3542 3055 3025 5050 5030 2535 4035 3550
    3558 4538 4532 5040 2552 5035 3548 3048 4025 4040 3022 1865 3040 6038 3025 4548 6035 2575 5528 4538
    5030 3845 3525 3525 1535 6550 5048 1845 4055 5040 4528 4542 5035 5028 4045 4560 4012 3062 3030 4055
    4032 4055 4535 3555 3532 6530 4520 6030 4852 4552 4555 4025 6515 2020 5060 2570 2052 3045 4545 4535
    3560 2040 1570 5012 4538 4520 5030 4830 1515 2575 4040 7525 1538 5052 4515 3855 2065 2050 3545 4030
    3535 6038 3822 5825 3038 3535 3030 2855 5815 3542 4528 5542 4040 2535 5575 4532 5535 7032 2555 3055
    5045 5045 4540 4540 5015 2060 2040 3025 3570 5030 2538 6015 5050 3535 3540 3555 4540 4532 5520 3045
    4545 3575 3060 2555 4548 4560 4560 4558 4055 2040 5050 3045 2522 5012 5038 4030 3535 4055 2845 3062
    4022 3520 4525 4528 2580 2568 3565 4540 4828 4542 4842 4035 3025 4052 4825 4032 2035 3575 3045 5038
    4532 4025 5528 5535 6035 5030 3528 4540 3835 4828 4032 7522 3018 3032 4530 4025 6830 3555 3550 4038
    2055 3520 3555 5020 7518 2515 6052 4035 5035 4530 4535 4030 3825 4018 3552 3035 3525 5550 2520 4548
    4040 4045 4532 5545 4835 4555 5562 5030 3525 2522 7032 2525 3562 5048 4535 5052 4045 5038 5525 4525
    5530 5035 4530 4040 4042 4528 5040 5525 4550 4560 4838 3555 6050 3528 4550 5058 4565 4535 4045 2540
    3520 4520 4828 4545 5040 3530 3570 5030 5040 4540 4530 5535 4068 3522 3520 2540 4562 5030 4055 3030
    3552 4045 3548 5035 4525 3550 3842 5050 5528 3522 4560 4835 3535 3032 6528 2845 4050 5042 3575 4840
    4828 5030 4032 4062 4552 4545 4865 3035 5550 4845 2025 2540 2065 4555 4552 5560 4540 4862 4550 4025
    3022 5038 4525 4860 3560 6528 4070 4525 3525 2535 5025 5015 5035 4532 4045 4045 3055 5025 5520 3525
    4540 3030 4035 5540 4055 4835 2525 3528 6518 5525 6032 7025 6035 6025 2555 2535 4022 3535 4040 4830
    4525 5555 4035 5525 5028 3020 4535 5055 4535 2838 2540 3545 4545 3030 4560 4045 6035 4830 5560 4525
    3033 2535 3845 4025 2535 4545 5540 4035 4030 4858 4545 5038 4035 4550 5052 5535 4040 4825 4040 3525
    5065 4055 5022 3018 6540 2530 3532 3028 3548 3825 4548 4528 3550 5540 6025 6042 4842 5035 5070 5080
    4070 3565 4045 4025 5522 6030 3540 4535 6060 3060 4035 3022 6535 3560 4055 3530 5025 7045 4028 3545
    4018 5025 3035 5525 6065 3080 4565 5550 5050 4545 3055 3550 4030 3555 3038 4575 5060 3038 7530 4535
    6048 4558 5030 4568 4848 3075 5525 4540 5030 5560 5035 5030 3525 4535 2535 6565 4540 4558 4548 4055
    6035 2535 5050 4040 7518 4545 4550 3050 1860 4540 3035 4525 2522 4545 4038 4830 4545 4870 4848 7020
    6040 5035 4035 5022 5015 5025 4035 4845 5028 4528 3848 4842 5535 5050 4820 3525 5535 5018 5845 3528
    4520 3548 6038 4030 3048 4235 3525 6565 6555 6528 2540 7020 2550 6575 3555 6555 2520 4560 4865 6530
    6540 4035 2545 5538 2520 2050 5045 4035 5025 4035 2078 3030 6542 5522 2060 3040 3555 4535 8032 3525
    5045 3535 5050 4825 4572 5048 5030 4535 5035 4522 5535 5538 4545 5068 5030 4525 5565 5050 4060 4580
    5575 6045 5020 3540 5040 4842 3045 3535 1540 4520 3020 3030 4520 2525 4532 4520 8025 2530 2045 4538
    4530 6545 4035 2545 2025 2022 4850 4540 5035 5058 2040 5520 4052 5545 4535 4530 4520 3042 3535 2540
    5038 5538 4518 2555 7522 3575 3520 3045 4530 4578 4055 5038 5055 5048 3530 2530 4570 4542 4825 5028
    4080 3030 4830 4035 5825 4225 4542 6015 3020 3570 2545 2835 4550 4535 5048 4550 7045 4530 4535 4540
    4525 7065 5045 6055 2015 4038 4025 2562 2015 4040 2515 2058 2058 4550 3560 5522 2530 5528 8048 3565
    3050 2015 4045 6035 3045 2850 7058 4548 3545 7018 3060 4560 4050 3550 5035 2575 2075 5535 4550 6530
    4035 2530 4050 3030 4535 2028 4018 5548 5530 2535 7820 7530 2580 4560 3025 6525 5525 1530 3020 5550
    4555 3045 4530 3835 4018 3035 4525 4212 3540 3022 7030 7020 3030 4558
""".split()
# zooms corrigés à la main pour ces numéros-là
ZOOMS_A_PART = {}


def simple(s):
    s = s.replace('♀', 'f').replace('♂', 'm').replace('œ', 'oe').replace('Œ', 'oe')
    s = unicodedata.normalize('NFKD', s)
    return re.sub(r'[^a-z0-9]', '', s.encode('ascii', 'ignore').decode().lower())


def studio():
    """Fond de portrait : gris très clair, uni, avec un léger grain de papier photo."""
    _, _, w, h = FENETRE
    grain = Image.effect_noise((w, h), 14).convert('RGB')
    return Image.blend(Image.new('RGB', (w, h), FOND), grain, .03)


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


def deborde(im, x, y):
    """Par combien de côtés le sujet sort du cadre, et quelle part de la photo il remplit."""
    _, _, w, h = FENETRE
    m = Image.new('L', (w // 8, h // 8), 0)
    m.paste(im.getchannel('A').resize((max(1, im.width // 8), max(1, im.height // 8))), (x // 8, y // 8))
    m = m.point(lambda v: 255 if v > 128 else 0)
    W, H = m.size
    # un côté compte s'il est coupé sur au moins 6 % de sa longueur (pas juste une pointe)
    cotes = sum(ImageStat.Stat(m.crop(c)).mean[0] > 255 * .06 for c in ((0, 0, 1, H), (W - 1, 0, W, H), (0, H - 1, W, H), (0, 0, W, 1)))
    return cotes, ImageStat.Stat(m).mean[0] / 255


def cadrer(im, numero):
    """Taille et place du sujet : cadrage serré sur le visage, un peu de travers, le corps dépasse du cadre."""
    _, _, w, h = FENETRE
    if numero in ZOOMS:
        zoom, fx, fy = ZOOMS[numero]
    else:
        v = VISAGES[numero - 152] if 152 <= numero < 152 + len(VISAGES) else '5030'
        zoom, fx, fy = ZOOMS_A_PART.get(numero), int(v[:2]) / 100, int(v[2:]) / 100
    im = im.rotate((numero * 37 % 7 - 3) * 1.3, Image.BICUBIC, expand=True)
    im = im.crop(im.getchannel('A').getbbox())
    # visage jamais tout à fait au centre, comme une photo prise vite
    cx, cy = .5 + (numero * 53 % 11 - 5) * .014, .42 + (numero * 29 % 7 - 3) * .014

    def place(z):
        t = ImageOps.contain(im, (int(w * .92 * z), int(h * .86 * z)), Image.BICUBIC)
        return t, int(w * cx - fx * t.width), int(h * cy - fy * t.height)

    if zoom is None:      # le plus petit zoom où le sujet sort par deux côtés et remplit bien la photo
        for zoom in (1.55, 1.7, 1.85, 2, 2.15, 2.3, 2.5):
            cotes, part = deborde(*place(zoom))
            if cotes >= 2 and part > .42:
                break
    return place(zoom)


def enregistrer(image, nom):
    x, y, w, h = FENETRE
    carte = Image.open(PHOTOS / 'cadre.jpg').convert('RGB')
    carte.paste(image, (x, y))
    carte.save(PHOTOS / f'{nom}.jpg', quality=60, optimize=True, progressive=True)
    carte.resize(MINI, Image.LANCZOS).save(PHOTOS / 'mini' / f'{nom}.jpg', quality=74, optimize=True, progressive=True)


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
            photos.append(p)
    ecrire({'albums': albums, 'photos': photos})
    print(f'{len(albums)} albums, {len(photos)} polaroids, {len(faits)} portraits gardés')


def developper(tache):
    """Une image -> un polaroid (photos/ et photos/mini/). Rend le numéro."""
    fichier, num = tache
    im = ImageOps.exif_transpose(Image.open(fichier)).convert('RGBA')
    _, _, w, h = FENETRE
    if im.getchannel('A').getextrema()[0] < 250:      # image détourée
        im = im.crop(im.getchannel('A').getbbox() or (0, 0, *im.size))
        sujet, x, y = cadrer(im, int(num))
        carte = photo_flash(sujet, studio(), x, y)
    else:
        carte = ImageOps.fit(im, (w, h), Image.LANCZOS, centering=(.5, HAUT)).convert('RGB')
    enregistrer(carte, f'pk-{num}')
    return num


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
        for num in pool.imap_unordered(developper, taches):
            p = par_num[int(num)]
            p['fichier'] = f'pk-{num}.jpg'
            p.pop('attente', None)
    ecrire(data)
    print(f'{len(taches)} portraits ajoutés')
    if ignores:
        print('Noms non reconnus :', ', '.join(ignores))


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('init', 'ajouter'):
        sys.exit(__doc__)
    {'init': init, 'ajouter': ajouter}[sys.argv[1]](sys.argv[2])
