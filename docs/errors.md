# Catalogue des erreurs

Genere par `web/src/errors-doc.test.ts`. Le code est stable; le message peut etre reformule. Les textes ecrits expres par un ecran (QCM-APP-03) ou par un parcours d'inscription (QCM-CON-04) sont montres tels quels.

| Code | Source | Message | Actions |
|---|---|---|---|
| QCM-APP-01 | (ecran plante) | Oups, cet écran a planté. Recharge la page. | reload, home, report |
| QCM-APP-02 | erreur inconnue | Quelque chose n'a pas marché. Réessaie dans un instant. | retry, report |
| QCM-CON-01 | Cognito: refus (connexion) | L'identifiant ou le mot de passe n'est pas bon. | retry |
| QCM-CON-02 | Cognito: trop d'essais | Trop d'essais. Attends quelques minutes, puis réessaie. | retry |
| QCM-CON-03 | Cognito: compte a confirmer | Ton compte doit encore être confirmé. Demande de l'aide à ton parent. | home |
| QCM-CON-05 | Cognito: code MFA | Ce code n'est pas bon ou a expiré. Réessaie. | retry |
| QCM-COR-01 | phrase_introuvable | Cette phrase n'est plus dans le cours : elle a déjà été corrigée ou retirée. | home |
| QCM-COR-02 | phrase_modifiee | La phrase a changé depuis que tu l'as vue. Recharge la page. | reload |
| QCM-COR-03 | modification_impossible | Cette modification n'est pas possible pour cette phrase. Essaie de la corriger plutôt que de la retirer. | home |
| QCM-COR-04 | plafond_signalements_ouverts | Il y a déjà trois signalements en attente sur cette fiche. Attends qu'un parent les traite. | home |
| QCM-COR-05 | plafond_propositions | Trop de propositions automatiques aujourd'hui. Écris la correction toi-même, ou reviens demain. | home |
| QCM-COU-01 | cours_plein | Ce cours est complet : 30 pages et 20 parties au plus. Tu peux scanner ces pages comme un nouveau cours. | home |
| QCM-COU-02 | fiche_trop_revisee | Cette fiche a été trop modifiée. Supprime-la et scanne le cours à nouveau. | home, report |
| QCM-COU-03 | plafond_revisions | Tu as atteint la limite de modifications pour aujourd'hui. Reviens demain. | home |
| QCM-DOS-01 | dossier_nom_pris | Tu as déjà un dossier avec ce nom. | retry |
| QCM-DOS-02 | dossiers_limite | Tu as déjà 50 dossiers. Supprime-en un pour en créer un autre. | home |
| QCM-DRO-01 | interdit | Cet écran n'est pas disponible avec ton compte. | home |
| QCM-ETA-01 | etat_invalide | Ça a changé entre-temps. Recharge la page. | reload, report |
| QCM-EXO-01 | matiere_non_prevue | Les exercices existent pour les maths et la physique-chimie. | home |
| QCM-EXO-02 | plafond_exercices | Tu as atteint la limite d'exercices : 5 par fiche, et un nouveau par fiche et par jour. Travaille un exercice déjà prêt, ou reviens demain. | home |
| QCM-EXO-03 | fiche_trop_courte | Cette fiche est trop courte pour fabriquer un exercice. Scanne un cours plus complet. | home |
| QCM-EXO-04 | pas_encore | Essaie d'abord l'exercice. Tu pourras voir la solution après une correction, ou après 3 indices et 10 minutes. | home |
| QCM-EXO-05 | solution_vue | Tu as déjà vu la solution : cette copie ne rapporte plus de points. | home |
| QCM-EXO-06 | trop_tot | Prends le temps de faire l'exercice, puis rends ta copie. Tu peux réessayer dans un instant. | retry |
| QCM-EXO-07 | deja_en_cours | Une correction est déjà en route. Attends son retour avant d'en envoyer une autre. | home |
| QCM-EXO-08 | quota_copies | Tu as utilisé toutes tes pages de copie ce mois-ci. Elles reviennent le 01/01/2027. | home |
| QCM-EXO-09 | plafond_copies | Tu as atteint la limite de corrections : 3 par exercice et 5 par jour. Regarde la solution, ou reviens demain. | home |
| QCM-EXO-10 | copie_deja_rendue | Cette photo a déjà été rendue. Prends ta copie du moment en photo. | retry |
| QCM-EXO-11 | en_correction | La correction est encore en cours. Attends son retour, puis tu pourras supprimer cette copie. | home |
| QCM-FIC-01 | HTTP 413 | Ce fichier est trop gros. Prends la photo d'un peu plus loin ou envoie moins de pages d'un coup. | retry, report |
| QCM-INT-01 | introuvable | Je ne trouve plus ça. Il a peut-être été supprimé. | home |
| QCM-LIM-01 | trop_rapide | Tu vas un peu vite. Attends quelques secondes, puis réessaie. | retry |
| QCM-LIM-02 | quota_epuise | Tu as utilisé toutes tes pages ce mois-ci. Elles reviennent le 01/01/2027. | home |
| QCM-LIM-03 | budget_epuise | QCMonster fait une pause pour le moment. Reviens plus tard. | home |
| QCM-LIM-04 | plafond_signalements | Tu as déjà envoyé plusieurs signalements aujourd'hui. Merci, nous les lisons. | home |
| QCM-NET-01 | (reseau) | Je n'arrive pas à joindre QCMonster. Vérifie ta connexion internet, puis réessaie. | retry, report |
| QCM-NET-02 | (envoi de photo) | Ta photo n'est pas partie. Vérifie ta connexion et réessaie. | retry, report |
| QCM-PAR-01 | titre_refuse | Ce titre n'est pas possible, essaie-en un autre. | retry |
| QCM-PAR-02 | questions_non_partageables | Certaines questions ne peuvent pas être partagées. Choisis-en d'autres. | retry |
| QCM-PAR-03 | plafond_partages | Tu as atteint la limite de liens de partage. Supprime un lien ou reviens demain. | home |
| QCM-PAR-04 | lien_indisponible | Ce lien ne marche plus. Demande-en un nouveau à la personne qui te l'a envoyé. |  |
| QCM-PSE-01 | pseudo_refuse | Ce surnom n'est pas possible, essaie-en un autre. | retry |
| QCM-PSE-02 | pseudo_pris | Ce surnom est déjà pris dans ta famille, essaie-en un autre. | retry |
| QCM-QUI-01 | aucune_question | Il n'y a pas encore de question pour ça. Scanne ou lis un cours d'abord. | home |
| QCM-REQ-01 | requete_invalide | Ça n'a pas marché. Vérifie ce que tu as écrit et réessaie. | retry, report |
| QCM-SES-01 | HTTP 401 | Ta session est terminée. Reconnecte-toi pour continuer. | login |
| QCM-SRV-01 | erreur_interne | Un problème est arrivé chez nous, ce n'est pas ta faute. Réessaie dans un instant. | retry, home, report |
| QCM-SRV-01 | indisponible | Un problème est arrivé chez nous, ce n'est pas ta faute. Réessaie dans un instant. | retry, home, report |
| QCM-SRV-02 | HTTP 502/503/504 | QCMonster est très occupé. Attends un peu et réessaie. | retry, report |
| QCM-VAL-01 | rien_a_valider | Il n'y a rien à valider ici pour le moment. | reload |
| QCM-VAL-02 | affirmation_contredite | Des sources disent le contraire de cette phrase : tu ne peux pas la valider. Relis ton cours ou demande à ton professeur. | home |
| QCM-VAL-03 | plafond_validation | Tu as déjà demandé assez de questions aujourd'hui pour tes phrases validées. Reviens demain. | home |
