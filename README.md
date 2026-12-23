# Sylla Ferme - Lait et Œufs

Site vitrine, commande en ligne et logiciel de gestion (commandes, stock par lot, pertes, marges).

| Partie | Technique |
| --- | --- |
| Site et gestion (`apps/web`) | Next.js 16, React, TypeScript |
| API (`apps/api`) | NestJS 11, TypeScript, API REST sous `/api` |
| Base de données | PostgreSQL 16, avec Drizzle ORM |
| Mise en ligne | GitHub Actions → images Docker → VPS, HTTPS par Caddy |

## Ce qui marche déjà

- **Site vitrine** (`/`) : produits et prix lus dans la base, liens WhatsApp.
- **Installer l'application** : en un geste sur Android et ordinateur (Chrome). Sur iPhone et iPad, Apple n'autorise aucun site à s'installer tout seul : le bouton montre les gestes à faire, adaptés à Safari, à Chrome ou à une page ouverte dans Facebook ou Instagram (`components/EtapesIphone.tsx`).
- **Commander** (`/commander`) : panier, choix du paiement (Orange Money, Moov Money, Wave, à la livraison), coordonnées. Le téléphone garde le nom du client pour la prochaine fois.
- **Portail grand client** (`/portail`) : le client commande à crédit, suit ses livraisons, voit ce qu'il doit, la date limite et son relevé. Une commande qui dépasse le plafond est refusée.
- **Gestion** (`/gestion`, lien « Espace gestion » en bas du site) :
  - comptes : le compte principal (identifiant `admin`, mot de passe `ADMIN_PASSWORD`) crée les comptes de l'équipe dans « Utilisateurs », avec le rôle administrateur (tout) ou employé (sans prix ni comptes) ;
  - notifications : chaque appareil active « Activer les notifications » et reçoit une alerte à chaque nouvelle commande (Web Push : Android, ordinateur, et iPhone avec iOS 16.4+ une fois l'application ajoutée à l'écran d'accueil). Les clés sont créées automatiquement et gardées dans la base ;
  - grands clients : compte du portail (facultatif), accord de paiement (jour, semaine, mois), plafond de crédit, relevé, règlements (espèces, virement, chèque, mobile money) et retards ;
  - fournisseurs : à l'entrée de stock, fournisseur et prix d'achat (le dernier prix est proposé). La ferme doit les produits une fois vendus ; le stock restant et les pertes sont montrés à part. Paiements (administrateurs) et portail fournisseur (`/fournisseur`) ;
  - livreurs : frais de livraison par quartier (ajoutés au total du client), livreurs de la ferme (salariés, les frais reviennent à la ferme) ou externes (ils gardent leurs frais), attribution des commandes, situation du jour (courses, à encaisser, encaissé, versé, reste à verser) et versements. Le livreur se connecte et ne voit que ses livraisons (`/gestion/livraisons`) ;
  - rapports (`/gestion/rapports`) avec filtre du… au… et export PDF : ventes par jour et par produit, règlements par jour et par mode, impayés (global, du jour, du mois, de l'année, par client et en détail), livreurs (encaissé, versé, reste à verser) ;
  - rapports marges (coût d'achat : coût du produit ou prix d'achat moyen des lots) et clients potentiels (meilleurs, nouveaux, candidats grands clients, à relancer après 30 jours) ;
  - stock : le site affiche Disponible / Plus que N / Épuisé, refuse une commande plus grande que le stock (stock des lots non expirés moins commandes pas encore livrées ; réglage dans « Produits et prix ») et propose « Me prévenir » : notification au client quand un lot de ce produit est saisi ;
  - page d'accueil : diaporama animé (affiches, œufs, livraison) et apparition des blocs au défilement ;
  - cloche des nouvelles commandes : nombre en rouge (cloche, menu, icône de l'application), son et message quand une commande arrive pendant que la Gestion est ouverte ; section « Nouvelles commandes à attribuer » (toutes dates) dans Commandes ; le livreur voit le nombre de ses livraisons à faire et touche « ✓ Livrée » ;
  - affichage téléphone : barre du haut avec menu qui glisse, tableaux affichés en cartes ;
  - grands clients et livraison : chaque grand client a un quartier de livraison (frais du quartier) et, si besoin, un seuil « livraison offerte dès N unités ». Les frais sont payés au livreur à la réception et ne s'ajoutent pas au crédit. Les pertes ne sont jamais dues au fournisseur ;
  - produits et prix : prix de vente, coût d'achat, produit visible ou caché ;
  - tableau de bord : ventes et commandes du jour, lots à écouler dans les 12 h, marge nette du mois ;
  - commandes : liste par date, qui a commandé (nom, téléphone, WhatsApp, quartier, heure), statut, « Marquer payé », nom de la personne qui a fait la dernière mise à jour. La liste se rafraîchit toute seule. Une commande livrée retire les produits du stock, en commençant par les lots qui expirent le plus tôt ;
  - stock : saisie d'une collecte (crée un lot avec sa date d'expiration), stock par produit et seuil d'alerte ;
  - pertes : œufs cassés, lait périmé ou tourné, avec leur coût dans les marges.
  - dépenses : charbon, électricité, salaires, transport, emballages… par catégorie, avec rapport PDF ; le bénéfice net du mois (tableau de bord et rapport des marges) les déduit.
  - vente (`/gestion/vente`) : vendre sur place en trois étapes (client, produits, paiement). « Client divers » avec nom et numéro facultatifs (obligatoires s'il paie plus tard ; avec un numéro, il est enregistré pour la prochaine fois) ou client déjà enregistré. Le stock disponible est affiché pour chaque produit et dans la barre du total ; vendre plus que le stock est toujours refusé, même si le site accepte les commandes sans stock. La vente sort tout de suite du stock et entre dans la caisse, ou s'ajoute au compte du grand client ou aux impayés. Elle est enregistrée comme une commande déjà livrée (`vente_directe`), sans apparaître dans « Commandes » ni faire sonner la cloche. Une vente payée plus tard entre dans la caisse le jour du paiement. Seul un administrateur peut changer un prix. Après « Vendre », WhatsApp s'ouvre sur le numéro du client avec la petite facture écrite et le lien du PDF (`/api/recu/…`, lien signé avec `JWT_SECRET`) : il reste à toucher « envoyer ». Un livreur peut être choisi pour la vente : son nom est écrit sur la facture, et la vente compte dans ses livraisons sans argent à encaisser. Le quartier de livraison se choisit dans une liste avec recherche : ses frais (menu « Livreurs ») s'ajoutent au total, sur l'écran, la facture et le message WhatsApp. Ces frais entrent dans la caisse avec le paiement, sauf si le livreur est externe (il les garde) ; ils ne comptent pas dans les marges ni sur le compte d'un grand client ;
  - achat (`/gestion/achat`) : acheter plusieurs produits à un fournisseur en une fois ; chaque produit crée un lot dans le stock avec son prix d'achat, et l'argent donné sort de la caisse (administrateurs) ou reste à payer ;
  - articles : bouton « Nouvel article » et « Modifier » dans « Stock et lots » et « Produits et prix » (administrateurs) ;
  - caisse (`/gestion/caisse`, administrateurs) : encaisser un grand client, payer un fournisseur ou noter une dépense au même endroit. « Encaisser un client » et « Payer un fournisseur » affichent tous les noms avec leur solde et une recherche par nom ou téléphone ; en touchant un nom, sa fiche montre le total, le déjà payé, l'impayé et l'historique, puis le paiement se fait juste en dessous ; caisse du jour, du mois, de l'année ou du… au… avec ce qui est entré (règlements, ventes payées à la ferme, versements des livreurs), ce qui est sorti (fournisseurs, dépenses), le résultat, le solde de caisse, le détail par mode de paiement, le journal de chaque opération et l'export PDF.
  - investissements (`/gestion/investissements`, administrateurs) : le bailleur qui finance les projets. Chaque apport (argent reçu, avec le projet financé) et chaque remboursement est noté ; la ferme lui doit tout l'argent apporté, sans intérêts, et l'écran montre le total apporté, le déjà remboursé, le reste dû, les projets financés, l'historique et le rapport PDF. Les apports entrent dans la caisse et les remboursements en sortent (sauf « hors caisse », quand le bailleur paie lui-même un achat) ; ils comptent dans le solde de la caisse mais pas dans le résultat ni dans le bénéfice.
  - marges bénéficiaires (`/gestion/marges`, administrateurs) : la marge globale obtenue sur la période (ventes livrées − coût d'achat), puis le bénéfice net (moins les pertes et les dépenses), et chaque article en détail : prix de vente, coût d'achat et marge d'une unité, quantité vendue, ventes, coût, marge et taux. Les 12 mois de l'année s'ouvrent d'un toucher, et le détail suit les dates choisies : jour par jour jusqu'à un mois, mois par mois au-delà. Le prix ou le coût se corrige sur place. Le bilan, le tableau de bord et ce module partent du même calcul (`donneesResultat`). Export PDF.
  - bilan de l'année (`/gestion/bilan`, administrateurs) : le compte de résultat de l'année (ou du… au…). Ce qui a été gagné (ventes livrées), ce qui a coûté (achats aux fournisseurs pour les produits vendus, pertes de produits, dépenses par catégorie) et le résultat : bénéfice ou déficit, avec la part de chaque poste dans les ventes. Puis les 12 mois un par un, les fournisseurs (livré, payé, encore dû), les pertes par produit et raison, les ventes par produit, et la situation de la ferme (argent en caisse, ce que les clients doivent, ce que la ferme doit aux fournisseurs et au bailleur). Export PDF.
  - bouton « Modifier » (administrateurs) à côté de chaque « Supprimer » : commandes, règlements, factures exceptées (elles restent figées), dépenses, apports et remboursements, bailleurs, versements des livreurs, paiements aux fournisseurs, pertes, lots, grands clients, livreurs, fournisseurs, produits, quartiers et comptes. Une fenêtre s'ouvre avec les valeurs déjà remplies ; le stock des lots, le coût des pertes, le total des commandes et ce que la ferme doit au bailleur sont recalculés, et une correction impossible est refusée avec une explication (ex. quantité d'une commande déjà livrée, apport plus petit que ce qui est déjà remboursé).
  - assistant IA : questions écrites ou au micro (ventes du jour, lait à écouler, œufs cassés, pertes et marge), réponse vocale, écrite ou les deux. Avec une clé Claude (`ANTHROPIC_API_KEY` dans `/opt/sylla/deploy/.env`), l'assistant répond à toutes les questions ; sans clé, il donne des réponses intégrées aux questions courantes. La voix est produite sur le serveur par `apps/voix` (modèle libre Supertonic 3, sans abonnement) : 4 voix au choix, 2 hommes et 2 femmes, retenues sur chaque téléphone. Si ce service ne répond pas, la voix du téléphone prend le relais.

**Prochaines étapes :** paiement mobile money en ligne, messages WhatsApp (confirmation, bilan du soir, alertes), abonnements, tournées de livraison.

## Développer sur son ordinateur

Il faut Node.js 22 et PostgreSQL.

```bash
cp .env.example .env          # puis remplir les valeurs
npm install
set -a; source .env; set +a
npm run dev:api               # API sur http://localhost:3001
npm run dev:web               # site sur http://localhost:3000
npm test                      # tests
```

Au démarrage, l'API crée les tables et ajoute le catalogue de départ si la base est vide.
Après une modification de `apps/api/src/db/schema.ts`, créer la migration avec `npm run db:generate -w apps/api`.

## Mise en ligne sur le VPS (sans Coolify)

### Méthode simple : une commande sur le VPS

Dans le terminal du VPS (Hostinger : *VPS → Terminal du navigateur*), en root :

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/Doumbia1998/sylla-lait-oeufs/main/deploy/installer-direct.sh)
```

Le script demande le nom de domaine et le mot de passe de l'espace gestion, puis installe Docker,
le swap et le pare-feu, construit l'application sur le VPS (une image à la fois) et la démarre en HTTPS.
Le domaine doit avoir un enregistrement `A` vers l'adresse IP du VPS.

Pour mettre en ligne une nouvelle version : `bash /opt/sylla/deploy/mettre-a-jour.sh`

Mise à jour automatique (à activer une seule fois) : `bash /opt/sylla/deploy/activer-maj-auto.sh`. Le serveur vérifie GitHub toutes les 10 minutes et met en ligne la nouvelle version s'il y en a une (journal : `/var/log/sylla-maj.log`). Pour l'arrêter : `bash /opt/sylla/deploy/activer-maj-auto.sh arreter`.
(le site reste en ligne pendant la construction, et l'ancienne version revient si la nouvelle ne répond pas).

### Méthode automatique : GitHub Actions

À chaque `push` sur `main`, GitHub Actions :

1. lance les tests et construit l'application (sur les serveurs de GitHub, pas sur le VPS) ;
2. publie deux images Docker sur `ghcr.io` ;
3. se connecte au VPS, télécharge les images et les démarre avec `deploy/deployer.sh`.
   Si la nouvelle version ne répond pas, l'ancienne est remise en ligne automatiquement.

### Installation, une seule fois

1. **Clé SSH pour GitHub** : sur votre ordinateur, `ssh-keygen -t ed25519 -f cle-github -N ""`.
   Cela donne `cle-github` (privée) et `cle-github.pub` (publique).
2. **Préparer le VPS** (Ubuntu 24.04, en root) :
   ```bash
   curl -fsSLO https://raw.githubusercontent.com/Doumbia1998/sylla-lait-oeufs/main/deploy/installer-serveur.sh
   bash installer-serveur.sh
   ```
   Le script demande le domaine, le mot de passe de la gestion et la clé publique (`cle-github.pub`).
   Il installe Docker, ajoute 2 Go de swap, ouvre le pare-feu, crée l'utilisateur `deploy`,
   écrit les secrets dans `/opt/sylla/.env` et programme une sauvegarde de la base chaque nuit à 2 h.
   (Si le dépôt est privé, copiez le script à la main au lieu d'utiliser `curl`.)
3. **Nom de domaine** : chez le vendeur du domaine, créez un enregistrement `A` qui pointe vers l'adresse IP du VPS.
4. **Secrets GitHub** : dans le dépôt, *Settings → Secrets and variables → Actions*, ajoutez :
   - `VPS_HOTE` : l'adresse IP du VPS ;
   - `VPS_CLE_SSH` : le contenu de `cle-github` (la clé privée).
5. **Premier déploiement** : onglet *Actions* → « Tester, construire et déployer » → *Run workflow*.

Tant que les secrets ne sont pas ajoutés, les tests et les images se font quand même, et l'étape de déploiement est ignorée.

### Mémoire utilisée

Mesuré en test : environ 190 Mo au repos pour l'ensemble (PostgreSQL 55 Mo, API 85 Mo, site 35 Mo, Caddy 16 Mo).
Chaque service a une limite (`mem_limit`) pour qu'aucun ne puisse faire tomber les autres.

### Commandes utiles sur le VPS

```bash
cd /opt/sylla
docker compose ps                    # état des services
docker compose logs -f --tail=100 api   # journaux de l'API
docker compose restart web           # redémarrer le site
./sauvegarder.sh                     # sauvegarde immédiate
ls sauvegardes/                      # sauvegardes (14 derniers jours)
```

Restaurer une sauvegarde (dans une base vide, par exemple sur un nouveau serveur) :

```bash
gunzip -c sauvegardes/sylla-AAAA-MM-JJ_HHMM.sql.gz | docker compose exec -T postgres psql -U sylla -d sylla
```

Pensez à copier de temps en temps le dossier `sauvegardes/` hors du VPS.
