# Politique de confidentialité : paragraphes proposés pour le contenu validé (V1)

**Brouillon, non publié.** La politique (`politique-confidentialite.md`) n'est pas modifiée par la PR V1 : sa version (`POLICY_VERSION`) est relevée une seule fois, dans une PR dédiée prévue après la PR des erreurs et la PR V1. Cette PR dédiée reprend ces paragraphes et ouvre `VALIDATION_ENABLED` en dev.

1. **Vérification des faits** : remplacer « L'application lit la page, vérifie les faits… » par « …vérifie les faits quand c'est possible. Ce que tu valides sans qu'une source le confirme est marqué « validé, non vérifié » ».
2. **Données** : ajouter « Les validations : pour chaque phrase que tu valides, la date et une empreinte de son texte. Ton parent voit seulement combien de phrases sont validées, jamais lesquelles. Elles sont gardées avec la fiche et supprimées avec elle. Le texte des phrases validées est envoyé à Amazon Bedrock pour créer des questions, comme le reste du cours. »
3. **Durées** : la trace de validation suit la fiche (suppression de la fiche, de l'élève ou de la famille).
4. **Droits** : l'archive de l'élève contient la date de chaque validation.
