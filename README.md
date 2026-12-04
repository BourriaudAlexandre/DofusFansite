# Grimoire Retro — fansite Dofus Retro (1.29)

Encyclopédie et outils pour **Dofus Retro uniquement** (pas Dofus 2 / Dofus 3) :

- **Encyclopédie** : objets (chapeaux, capes, amulettes, anneaux, ceintures, bottes, armes,
  boucliers, familiers, Dofus, ressources, consommables…), recettes, monstres et panoplies ;
- **Atelier** : ajoutez des objets à fabriquer, cochez ou saisissez les ressources que vous
  possédez, indiquez des prix : le site fait le bilan de ce qu'il reste à acheter ou récolter
  (avec possibilité de « développer » les ingrédients fabricables : planches, alliages…).
  L'atelier est enregistré dans le navigateur ;
- **Récolte** : choisissez une ressource (Érable, Fer, Blé, poissons…) et le site propose les
  trajets les plus rentables, avec les coordonnées, une mini-carte du monde et la position
  exacte de chaque ressource sur la carte.

Le site tourne dans un conteneur Docker (nginx), comme Home Assistant, et vise le Raspberry Pi 5.

## D'où viennent les données ?

Toutes les données viennent des **fichiers officiels du client Dofus Retro**, publiés par
Ankama sur son CDN :

| Donnée | Source |
| --- | --- |
| Objets, effets, panoplies, recettes, métiers, monstres, zones | fichiers « lang » du client Retro (`dofusretro.cdn.ankama.com/lang/swf/*.swf`) |
| Position des ressources | les ~9 000 fichiers de cartes du client Retro (`dofusretro.cdn.ankama.com/maps/*.swf`) |
| Liste des cartes | manifeste du client Retro sur le CDN du launcher Ankama |
| Sprites des monstres, carte du monde | client Retro officiel (CDN du launcher Ankama), voir `tools/client/README.md` |
| Taux de drop | **abrak.fr** (import facultatif, voir plus bas) |
| Monstres par zone | base de l'émulateur libre **StarLoco** (table `maps`, relevés des serveurs officiels ; indicatif), `tools/import_starloco_zones.py` |
| Salles des donjons et leurs groupes fixes | base **StarLoco** (table `mobgroups_fix`), même script → `site/data/dungeons.json` |
| Plan des mines (passages entre salles) | base **StarLoco** (table `scripted_cells`), même script → `site/data/links.json`, puis `tools/build_data.py` |

Les fichiers de cartes de Retro sont chiffrés : la clé de chaque carte est normalement
envoyée par le serveur de jeu. `tools/crack3.py` retrouve ces clés en s'appuyant sur la
structure connue des données de cellules ; on n'utilise donc aucune base de données
d'émulateur. Environ 300 cartes récentes, présentes seulement dans le client et pas sur le
CDN, ne sont pas couvertes.

Les données générées sont déjà dans `site/data/` : rien à télécharger sur le Raspberry Pi.

## Installation sur le Raspberry Pi 5

Prérequis : Raspberry Pi OS 64 bits. Si Docker est déjà installé (par exemple pour Home
Assistant), le script le réutilise ; sinon il l'installe.

Le dépôt est **privé** : le Pi doit s'authentifier. Le plus simple est une *clé de
déploiement* (clé SSH en lecture seule, limitée à ce seul dépôt).

1. Sur le Pi, créez la clé (appuyez sur Entrée aux questions) :

```bash
ssh-keygen -t ed25519 -C "grimoire-rpi" -f ~/.ssh/grimoire_deploy
```

2. Affichez la clé publique et copiez-la :

```bash
cat ~/.ssh/grimoire_deploy.pub
```

3. Sur GitHub : dépôt **DofusFansite** → *Settings* → *Deploy keys* → *Add deploy key*,
   collez la clé, laissez *Allow write access* décoché, puis *Add key*.

4. Dites à SSH d'utiliser cette clé pour GitHub :

```bash
printf 'Host github.com\n  IdentityFile ~/.ssh/grimoire_deploy\n  IdentitiesOnly yes\n' >> ~/.ssh/config
```

5. Clonez le dépôt :

```bash
git clone git@github.com:BourriaudAlexandre/DofusFansite.git
```

Les mises à jour (`git pull`) fonctionneront ensuite sans mot de passe.

```bash
cd DofusFansite
```

```bash
sudo ./install.sh
```

Le site est alors disponible sur `http://<ip-du-pi>:8080`. Pour un autre port :

```bash
sudo ./install.sh --port 8090
```

| Action | Commande (dans le dossier du dépôt) |
| --- | --- |
| Voir l'état | `docker compose ps` |
| Voir les journaux | `docker compose logs -f grimoire` |
| Mettre à jour | `git pull && sudo ./install.sh` |
| Arrêter | `docker compose down` |

Le conteneur redémarre tout seul avec le Pi (`restart: unless-stopped`) et ne prend que
quelques Mo de mémoire.

## Overlay de récolte (Windows)

**Grimoire Overlay** est une petite fenêtre toujours au premier plan, posée par-dessus le
jeu, qui guide un trajet de récolte : carte à atteindre, direction, position des ressources
sur la carte, mini-plan du trajet. Elle **ne touche pas au client** : ni injection, ni lecture
de la mémoire ou du réseau. Elle affiche la page `overlay.html` du Grimoire (servie par le Pi).

- Récupérez `Grimoire-Overlay-win.zip` (ou construisez-le, voir plus bas), dézippez-le
  où vous voulez et lancez `Grimoire Overlay.exe` (Windows peut afficher un avertissement
  SmartScreen : l'appli n'est pas signée → « Informations complémentaires » → « Exécuter quand même »).
- Au premier lancement, indiquez l'adresse du Grimoire (ex. `http://192.168.1.20:8080`).
- Raccourcis par défaut : **F9** étape suivante, **F8** précédente, **F10** clic à travers,
  **F7** masquer. Modifiables dans les réglages (⚙).
- **Lecture des coordonnées (optionnel)** : dans les réglages, « Choisir la zone des
  coordonnées », puis encadrez les chiffres affichés par le jeu (« -22,-48 »). L'overlay
  capture cette petite zone environ une fois par seconde et la lit (OCR, hors ligne) : l'étape
  avance toute seule quand vous quittez une carte du trajet, et la direction de la prochaine
  carte s'affiche si vous vous en écartez. Un aperçu en direct aide à régler le seuil de contraste.
- **Mines** : toutes les salles d'une mine portent les coordonnées de l'entrée, la lecture
  des coordonnées n'aide donc qu'à trouver l'entrée. Ensuite l'overlay guide salle par salle
  (numéros fixes, sortie à prendre en vert sur le plan de la salle, plan de la mine) : appuyez
  sur **F9** à chaque changement de salle.
- Le jeu doit être en mode fenêtré ou plein écran fenêtré.
- **Fenêtre Monstres** (à gauche, **F6** pour l'afficher/masquer) : recherche d'un monstre
  par son nom, fiche avec taux de drop, grades et résistances. Avec la lecture des coordonnées,
  elle détecte la sous-zone où vous êtes et propose d'abord ses monstres (liste
  `site/data/zones.json`, tirée de la base StarLoco ; `python3 tools/import_starloco_zones.py`
  la régénère).
- **Donjons** dans la fenêtre Monstres : les salles d'un donjon ont les mêmes coordonnées que
  la carte extérieure où il se trouve. Quand vous êtes à ces coordonnées, la fenêtre propose
  le donjon (« j'y suis ») ; elle affiche alors le groupe fixe de chaque salle, à faire défiler
  après chaque combat (▶). Elle quitte le donjon toute seule quand les coordonnées changent.
  « Choisir un donjon… » permet aussi de l'ouvrir à la main.
- Sur le site, chaque trajet a un lien « Suivre en overlay ↗ » (fenêtre compacte dans le navigateur).

Vérifiez les règles de votre serveur de jeu sur les logiciels tiers.

Sans zip, sur le PC Windows avec [Node.js](https://nodejs.org) installé : `cd overlay-app`,
`npm install`, puis `npm start` pour lancer l'overlay, ou `npm run dist` pour produire
`dist/*.zip`.

## Importer les taux de drop d'abrak.fr

Les drops ne sont pas dans les fichiers du client (ils sont gérés par le serveur) : le site
utilise les chiffres de l'encyclopédie d'abrak.fr. abrak.fr bloque les serveurs cloud et
les VPN : lancez l'import **depuis chez vous**, par exemple sur le Pi :

```bash
python3 tools/import_abrak_drops.py probe
```

```bash
python3 tools/import_abrak_drops.py fetch
```

```bash
python3 tools/import_abrak_drops.py convert
```

```bash
sudo ./install.sh
```

`probe` récupère l'index d'abrak, `fetch` télécharge les drops de chaque monstre (quelques
minutes, le script attend 0,3 s entre deux requêtes pour ménager leur serveur), `convert`
produit `site/data/drops.json`, et `install.sh` reconstruit le conteneur. Les taux
apparaissent sur les fiches des monstres (taux, maximum par combat, taux fixe) et des objets
(« Lâché par »). Relancez les quatre commandes pour rafraîchir les chiffres.

## Importer les bonus de panoplie du wiki abrak

Les bonus de panoplie (selon le nombre d'objets portés) viennent du wiki d'abrak.fr. Comme
pour les drops, lancez l'import depuis chez vous :

```bash
python3 tools/import_abrak_sets.py fetch
```

```bash
python3 tools/import_abrak_sets.py convert
```

```bash
sudo ./install.sh
```

`fetch` télécharge les fichiers du wiki qui contiennent les panoplies, `convert` produit
`site/data/setbonus.json`. Les bonus s'affichent sur chaque page de panoplie ; les panoplies
propres à abrak, absentes du client, sont ajoutées à la liste.

## Régénérer les données (facultatif, sur un PC)

```bash
python3 tools/fetch_lang.py raw/lang
```

```bash
python3 tools/fetch_maps.py raw/maps
```

```bash
python3 tools/extract_maps.py raw/maps raw/maps_meta.json
```

```bash
python3 tools/crack3.py raw/maps_meta.json raw/maps_plain.json
```

```bash
python3 tools/build_data.py raw site/data
```

Le déchiffrement des cartes prend une dizaine de minutes sur 4 cœurs.

## Organisation

```
site/              le site (HTML/CSS/JS sans dépendance) et ses données JSON
  data/maps/       détail des cartes qui contiennent des ressources
tools/             scripts d'extraction des fichiers officiels Retro
docker/nginx.conf  configuration du serveur web
Dockerfile, docker-compose.yml, install.sh
```

Fansite non officiel. Dofus et Dofus Retro sont des marques d'Ankama Games.
