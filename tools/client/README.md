# Ressources graphiques du client Retro

Scripts utilisés pour produire `site/data/sprites/*.webp` (bestiaire) et
`site/data/worldmap/*.webp` (carte du monde des trajets) à partir du client
officiel Dofus Retro, téléchargé depuis le CDN du launcher Ankama (cytrus).

- `cytrus.py` : lit le manifeste du client (FlatBuffers) et télécharge un fichier
  par plages d'octets dans les « bundles ».
- `worldmap.py` : extrait les tuiles de `clips/maps/<superzone>.swf`. Chaque tuile
  `X_Y` fait 600 × 345 px et couvre 15 × 15 cartes, soit 40 × 23 px par carte ; la
  carte [0,0] est au coin haut-gauche de la tuile `0_0`.
- `swfstage.py` : les SWF de sprites n'affichent rien seuls (animations exportées) ;
  on place le symbole `staticR` sur la scène, sur fond noir puis blanc.
- `render_sprites.js` + `ruffle_page.html` : rendu avec Ruffle (émulateur Flash,
  `npm install @ruffle-rs/ruffle`) dans Chromium via Playwright.
- `matte.py` : déduit la transparence des deux rendus (noir / blanc), recadre et
  enregistre en WebP.

Une cinquantaine de sprites (surtout ceux des classes jouables utilisés par des
invocations) ne se rendent pas : le site affiche alors une vignette « ? ».

## Icônes des objets et des métiers

`icons.py` + `swf2svg.py` + `render_icons.js` produisent `site/data/icons/` (voir l'aide
de `icons.py`). Les icônes du client sont des dessins vectoriels Flash : `swf2svg.py` les
convertit directement en SVG (formes, dégradés, images intégrées, symboles, masques), puis
Chromium les rend en WebP 80 px par planches de 200. Les métiers sont nommés d'après leur
champ `g` dans `jobs.swf` (`job_<g>.webp`).
