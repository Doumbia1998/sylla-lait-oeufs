import unittest

from texte import pour_la_voix


class PourLaVoix(unittest.TestCase):
    def verifier(self, texte, attendu):
        self.assertEqual(pour_la_voix(texte), attendu)

    def test_salutation(self):
        self.verifier('Mme SYLLA MBS ! Tout va bien.', 'Madame Sylla èm bé èss ! Tout va bien.')

    def test_montants(self):
        self.verifier('ventes 125 000 FCFA', 'ventes cent vingt-cinq mille francs')
        self.verifier('reçu 2 000 000 FCFA', 'reçu deux millions de francs')
        self.verifier('net : -3 500 FCFA', 'net : moins trois mille cinq cents francs')

    def test_quantites(self):
        self.verifier('5 × Fenê 0,5 L', 'cinq Fenê zéro virgule cinq litre')
        self.verifier('1 commande, 21 commandes', 'une commande, vingt et une commandes')
        self.verifier('12.5 % dans 24 h', 'douze virgule cinq pour cent dans vingt-quatre heures')

    def test_dates(self):
        self.verifier('Hier (21/12/2026) : rien', 'Hier, vingt et un décembre deux mille vingt-six: rien')
        self.verifier('le 01/12', 'le premier décembre')

    def test_telephone(self):
        self.verifier('Awa (76 12 34 56)', 'Awa, soixante-seize, douze, trente-quatre, cinquante-six')
        self.verifier('+22366123456', 'soixante-six, douze, trente-quatre, cinquante-six')


if __name__ == '__main__':
    unittest.main()
