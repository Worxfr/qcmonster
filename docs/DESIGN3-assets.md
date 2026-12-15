# Design v3: images illustrées

Les images de `web/src/assets/art/` (mascotte, ses expressions et ses stades, une illustration par matière) sont générées en local, hors du repo, puis détourées et exportées en WebP.

- Modèle: Stable Diffusion XL base 1.0 (`stabilityai/stable-diffusion-xl-base-1.0`, licence CreativeML Open RAIL++-M, usage commercial permis) avec le VAE `madebyollin/sdxl-vae-fp16-fix`. Aucune image d'un tiers n'est reprise.
- Mascotte: un personnage choisi parmi plusieurs candidats. Les expressions (neutre, triste, fête) sont des retouches locales du visage (inpainting) de la même image, pour garder le même personnage; le stade 4 ajoute une toque de diplômé de la même façon.
- Détourage: `rembg` (modèle `isnet-general-use`), recadrage carré, WebP qualité 84, 440 px (mascotte) ou 192 px (matières). Total des 15 images: environ 330 Ko.
- Les scripts de fabrication (génération, détourage, planches) restent dans le dossier de travail du propriétaire, à côté de leur environnement Python dédié; ils ne font pas partie de l'application.

Composants: `Mascot` (stade 1 à 5, `mood` = neutre, content, triste, fete) et `SubjectArt` dans `web/src/components/Mascot.tsx`. Une image absente retombe sur une icône Lucide.

Pour remplacer une image: même nom de fichier, fond transparent, carré. Rien d'autre à changer.
