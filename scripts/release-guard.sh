#!/usr/bin/env bash
# Gardes du workflow `release` (docs/ops/release.md). Chaque sous-commande refuse (code 1, message sur stderr) ou laisse passer.
# Teste par scripts/release-workflow.test.ts avec un faux `gh` et un faux `git`.
#   version        affiche `tag=vX.Y.Z` (lu dans NOTES_FILE, defaut web/src/release-notes.json); refuse une version qui n'est pas du semver strict
#   tag-free       refuse si le tag $TAG existe deja (release GitHub ou tag distant)
#   prod-deployed  refuse sauf si un run manuel `deploy` reussi sur main, pour le commit $SHA, a un job `deploy-prod` reussi
# Variables: REPO (proprietaire/depot), TAG, SHA. Aucune n'est interpolee dans un script: elles arrivent par `env`.
set -euo pipefail

case "${1:-}" in
  version)
    v=$(jq -r '.releases[0].version' "${NOTES_FILE:-web/src/release-notes.json}")
    # [[ =~ ]] compare la chaine ENTIERE: une version sur plusieurs lignes est refusee.
    [[ "$v" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || { echo "Version invalide dans release-notes.json" >&2; exit 1; }
    echo "tag=v$v"
    ;;
  tag-free)
    if gh release view "$TAG" --repo "$REPO" > /dev/null 2>&1 || git ls-remote --exit-code --tags origin "refs/tags/$TAG" > /dev/null 2>&1; then
      echo "Le tag $TAG existe deja: monter la version dans web/src/release-notes.json (PR de notes) avant de publier." >&2
      exit 1
    fi
    ;;
  prod-deployed)
    [[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "SHA invalide" >&2; exit 1; } # le SHA est insere dans un filtre jq
    ids=$(gh api "repos/$REPO/actions/workflows/deploy.yml/runs?branch=main&event=workflow_dispatch&status=success&per_page=50" --jq ".workflow_runs[] | select(.head_sha == \"$SHA\") | .id")
    for id in $ids; do
      ok=$(gh api "repos/$REPO/actions/runs/$id/jobs" --jq '[.jobs[] | select(.name == "deploy-prod" and .conclusion == "success")] | length')
      if [ "$ok" -ge 1 ]; then echo "Deploiement prod reussi: run $id"; exit 0; fi
    done
    echo "Aucun deploiement prod reussi pour le commit $SHA. Lancer deploy (target=prod) d'abord." >&2
    exit 1
    ;;
  *)
    echo "usage: release-guard.sh version|tag-free|prod-deployed" >&2
    exit 2
    ;;
esac
