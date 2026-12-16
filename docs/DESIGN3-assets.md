# Design v3: images illustrées

Les images de `web/src/assets/art/` (mascotte, ses expressions et ses stades, une illustration par matière) sont générées en local, hors du repo, puis détourées et exportées en WebP.

- Modèle: Stable Diffusion XL base 1.0 (`stabilityai/stable-diffusion-xl-base-1.0`, licence CreativeML Open RAIL++-M, usage commercial permis) avec le VAE `madebyollin/sdxl-vae-fp16-fix`. Aucune image d'un tiers n'est reprise.
- Mascotte: un personnage choisi parmi plusieurs candidats (le monstre rond violet, cornes orange).
  - Stade 3 « jeune monstre »: l'image de base. Ses expressions (neutre, triste) sont des retouches locales du visage (inpainting); la fête est une image à part (pompon de fête, sourire).
  - Stade 2 « bébé »: image générée à partir de la base avec un fort changement (tête plus grosse, petit corps, touffe); l'application l'affiche en plus petit.
  - Stade 4: la même base avec une toque de diplômé (retouche locale). Stade 5: couronne, cornes dorées et auréole dorée (CSS).
  - Stade 1: un œuf, sans visage mobile, donc sans expressions.
  - Chaque stade a ses images `stage-N`, `stage-N-neutre`, `stage-N-triste`. La « fête » d'un stade autre que le 3 est l'image du stade (déjà souriante).
- Détourage: `rembg` (modèle `isnet-general-use`), recadrage carré, WebP qualité 84, 440 px (mascotte) ou 192 px (matières). Les 21 images pèsent environ 480 Ko.
- Les scripts de fabrication (génération, détourage, planches) restent dans le dossier de travail du propriétaire, à côté de leur environnement Python dédié; ils ne font pas partie de l'application.

Composants: `Mascot` (stade 1 à 5, `mood` = neutre, content, triste, fete) et `SubjectArt` dans `web/src/components/Mascot.tsx`. Une image absente retombe sur l'image du stade, puis sur une icône Lucide.

Pour remplacer une image: même nom de fichier, fond transparent, carré. Rien d'autre à changer.
