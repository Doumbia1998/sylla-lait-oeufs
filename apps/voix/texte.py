"""Prépare un texte de l'assistant pour la voix : nombres, dates, montants et sigles en toutes lettres."""
import re

from num2words import num2words

MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
FEMININS = r'(?:commande|vente|livraison|course|dépense|perte|semaine|heure|bouteille|alvéole|facture|boutique|personne|fois)s?\b'
UNITES = {'l': 'litre', 'kg': 'kilo', 'g': 'gramme', 'h': 'heure', 'km': 'kilomètre', 'cl': 'centilitre', 'ml': 'millilitre'}


def en_lettres(nombre: str) -> str:
    entier, _, decimales = nombre.replace('.', ',').partition(',')
    lettres = num2words(int(entier), lang='fr')
    if decimales.strip('0'):
        zeros = len(decimales) - len(decimales.lstrip('0'))
        lettres += ' virgule ' + 'zéro ' * zeros + num2words(int(decimales), lang='fr')
    return lettres


def _date(m: re.Match) -> str:
    jour, mois = int(m[1]), int(m[2])
    if not (1 <= jour <= 31 and 1 <= mois <= 12):
        return m[0]
    return f"{'premier' if jour == 1 else jour} {MOIS[mois - 1]}" + (f' {m[3]}' if m[3] else '')


def _unite(m: re.Match) -> str:
    pluriel = float(m[1].replace(',', '.')) >= 2
    return f"{m[1]} {UNITES[m[2].lower()]}{'s' if pluriel else ''}"


def pour_la_voix(t: str) -> str:
    t = re.sub(r'[\u00a0\u202f\u2009]', ' ', t).replace('’', "'")
    t = re.sub(r'[\u2600-\u27bf\U0001f000-\U0001faff\ufe0f*_#`]', '', t)
    t = re.sub(r'\bMme\b', 'Madame', t)
    t = t.replace('SYLLA', 'Sylla')
    t = re.sub(r'\bMBS\b', 'èm bé èss', t)
    t = re.sub(r'\b(\d{1,2})/(\d{1,2})(?:/(\d{4}))?\b', _date, t)
    # Numéros de téléphone : lus deux chiffres par deux.
    t = re.sub(r'(?<!\d)(?:\+?223 ?)?(\d{2}) ?(\d{2}) ?(\d{2}) ?(\d{2})(?![\d]| \d{3})(?! ?(?:FCFA|F\b))', r'\1, \2, \3, \4', t)
    # 125 000 -> 125000
    t = re.sub(r'(?<![\d,])\d{1,3}(?: \d{3})+(?!\d)', lambda m: m[0].replace(' ', ''), t)
    t = re.sub(r'(?<=\d) ?[×x] ?(?=\D)', ' ', t)
    t = re.sub(r'(\d+(?:,\d+)?) ?(kg|km|cl|ml|[Llgh])\b(?!\')', _unite, t)
    t = re.sub(r'(?<=\d) ?%', ' pour cent', t)
    t = re.sub(r'(?<=000000) (?=FCFA)', ' de ', t)
    # À l'oral on dit « francs » ; « céfa » se comprend mal dans une phrase.
    t = re.sub(r'\bF ?CFA\b', 'francs', t)
    t = re.sub(r'(?<!\d)-(?=\d)', 'moins ', t)
    t = re.sub(rf'\b(\d*1) (?={FEMININS})', lambda m: en_lettres(m[1]) + ('e ' if not m[1].endswith('11') else ' '), t)
    t = re.sub(r'\d+(?:[,.]\d+)?', lambda m: en_lettres(m[0]), t)
    t = re.sub(r' ?[·•|/] ?', ', ', t)
    t = re.sub(r'\s*[()«»]\s*', ', ', t)
    t = re.sub(r'\s+', ' ', t)
    t = re.sub(r'(?:, ?)+(?=[,.!?:;])', '', t)
    return t.strip(' ,')
