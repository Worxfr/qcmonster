# Publier une version

Une version est une décision du propriétaire, écrite dans le dépôt. Elle n'est jamais calculée par la CI.

1. **PR de notes.** Ajouter une entrée **en tête** de `web/src/release-notes.json` (version semver, date, phrases courtes pour l'élève et pour le parent, 140 caractères au plus, sans lien ni adresse). Mineure pour une nouveauté visible, correctif pour une correction, majeure pour une rupture décidée par le propriétaire. Laisser `"release": false`. Après la fusion sur `main`, le dev se déploie et le bandeau « Voir les nouveautés » apparaît chez les personnes qui ont l'application ouverte.
2. **Déploiement prod** de ce commit (lancement manuel de `deploy`, `target=prod`, approbation de l'environnement `prod`).
3. **Release.** Lancer à la main le workflow `release` depuis `main` (Actions, puis Run workflow). Il vérifie que le tag n'existe pas et que ce commit a un déploiement prod réussi, puis crée la release `vX.Y.Z` avec les notes automatiques. Il ne pousse rien et n'a aucun accès AWS.
4. **Lien technique (facultatif).** Dans la PR de notes suivante, passer `"release": true` pour la version publiée: la page Nouveautés affiche alors « Détails techniques » vers la release GitHub.

Se tromper: `gh release delete vX.Y.Z --cleanup-tag` (à la main), puis relancer après correction.

Droits: le workflow `release` a `contents: write` (créer la release et son tag) et `actions: read` (contrôle du déploiement), seulement pour son job. `deploy.yml` n'a pas changé.

## Limite connue

Le workflow `release` n'a jamais tourné pour de vrai: il ne peut le faire que depuis `main`, après un déploiement prod. Ses gardes (`scripts/release-guard.sh`) sont testées avec un faux `gh` qui applique le vrai filtre `jq` à des réponses fixes, donc la forme exacte des réponses de l'API GitHub (`workflow_runs[].head_sha`, `jobs[].name` et `conclusion`) n'est validée que par lecture de la documentation. Le premier lancement est à surveiller; en cas d'échec d'une garde, rien n'est créé.
