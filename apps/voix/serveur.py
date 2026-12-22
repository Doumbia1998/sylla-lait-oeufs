"""Service vocal de l'assistant : transforme un texte français en MP3, sur le serveur, sans abonnement.

POST /voix  {"texte": "...", "voix": "homme1"}  -> audio/mpeg
GET  /sante
Accessible seulement depuis l'API (réseau interne de Docker).
"""
import io
import json
import os
import threading
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import sherpa_onnx
import soundfile as sf

from texte import pour_la_voix

MODELE = os.environ.get('VOIX_MODELE', '/modele')
PORT = int(os.environ.get('PORT', '3002'))
# Numéros des voix dans le modèle Supertonic 3 (0-4 : femmes, 5-9 : hommes).
VOIX = {'homme1': 8, 'homme2': 9, 'femme1': 0, 'femme2': 4}
ETAPES = 6  # plus d'étapes = plus fin mais plus lent
VITESSE = 1.05
TEXTE_MAX = 600
CACHE_MAX = 150  # environ 40 Ko par phrase


def charger() -> sherpa_onnx.OfflineTts:
    f = lambda nom: os.path.join(MODELE, nom)
    config = sherpa_onnx.OfflineTtsConfig(
        model=sherpa_onnx.OfflineTtsModelConfig(
            supertonic=sherpa_onnx.OfflineTtsSupertonicModelConfig(
                duration_predictor=f('duration_predictor.int8.onnx'),
                text_encoder=f('text_encoder.int8.onnx'),
                vector_estimator=f('vector_estimator.int8.onnx'),
                vocoder=f('vocoder.int8.onnx'),
                tts_json=f('tts.json'),
                unicode_indexer=f('unicode_indexer.bin'),
                voice_style=f('voice.bin'),
            ),
            num_threads=max(1, min(2, os.cpu_count() or 1)),
            provider='cpu',
        )
    )
    if not config.validate():
        raise SystemExit('Modèle de voix introuvable ou incomplet')
    return sherpa_onnx.OfflineTts(config)


class Synthese:
    def __init__(self) -> None:
        self.tts = charger()
        self.verrou = threading.Lock()  # une phrase à la fois : le site garde son processeur
        self.cache: OrderedDict[tuple[str, str], bytes] = OrderedDict()

    def mp3(self, texte: str, voix: str) -> bytes:
        cle = (voix, pour_la_voix(texte))
        with self.verrou:
            if cle in self.cache:
                self.cache.move_to_end(cle)
                return self.cache[cle]
            if not any(c.isalnum() for c in cle[1]):
                raise ValueError('rien à lire')
            g = sherpa_onnx.GenerationConfig()
            g.sid = VOIX[voix]
            g.num_steps = ETAPES
            g.speed = VITESSE
            g.extra['lang'] = 'fr'
            audio = self.tts.generate(cle[1], g)
            son = np.asarray(audio.samples, dtype='float32')
            if not son.size:
                raise RuntimeError('aucun son produit')
            # Même volume pour toutes les voix.
            son *= 0.85 / max(float(np.abs(son).max()), 1e-3)
            tampon = io.BytesIO()
            sf.write(tampon, son, audio.sample_rate, format='MP3', subtype='MPEG_LAYER_III')
            self.cache[cle] = tampon.getvalue()
            if len(self.cache) > CACHE_MAX:
                self.cache.popitem(last=False)
            return self.cache[cle]


class Requete(BaseHTTPRequestHandler):
    synthese: Synthese
    timeout = 30

    def repondre(self, code: int, corps: bytes, type_: str = 'application/json') -> None:
        self.send_response(code)
        self.send_header('content-type', type_)
        self.send_header('content-length', str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def do_GET(self) -> None:
        self.repondre(200 if self.path == '/sante' else 404, b'{}')

    def do_POST(self) -> None:
        if self.path != '/voix':
            return self.repondre(404, b'{}')
        try:
            taille = int(self.headers.get('content-length', 0))
            if not 0 < taille <= 10_000:
                raise ValueError('taille')
            d = json.loads(self.rfile.read(taille))
            texte, voix = d['texte'], d['voix']
            if not isinstance(texte, str) or not 0 < len(texte) <= TEXTE_MAX or voix not in VOIX:
                raise ValueError('texte ou voix')
            son = self.synthese.mp3(texte, voix)
        except (ValueError, KeyError, TypeError):
            return self.repondre(400, b'{"message":"Demande invalide"}')
        except Exception as e:  # noqa: BLE001
            print(f'Erreur de synthèse : {e}', flush=True)
            return self.repondre(500, b'{"message":"Voix indisponible"}')
        self.repondre(200, son, 'audio/mpeg')

    def log_message(self, *_: object) -> None:
        pass  # ne pas écrire les textes lus dans les journaux


if __name__ == '__main__':
    Requete.synthese = Synthese()
    print(f'Service vocal prêt sur le port {PORT}', flush=True)
    ThreadingHTTPServer(('0.0.0.0', PORT), Requete).serve_forever()
