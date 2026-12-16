# Politique de confidentialité : paragraphes à ajouter pour #169 (version de travail)

**Ce fichier n'est PAS publié.** `web/src/screens/Policy.tsx` affiche `politique-confidentialite.md` tel quel : ces paragraphes y seront copiés dans la PR de la hausse unique de `POLICY_VERSION`, avec ceux des autres fonctions. `REPORTFIX_ENABLED` reste fermé jusque-là.

## Corriger ou retirer une phrase après un signalement

- Quand un élève signale une erreur sur une phrase de son cours, **le parent peut demander de corriger la phrase ou de la retirer**. Pour décider, le parent voit **cette seule phrase** et le commentaire de l'élève (il ne voit pas le reste du cours).
- La phrase et le commentaire sont envoyés à un modèle d'IA (Amazon Bedrock, dans l'Union européenne) qui propose une correction. Le commentaire n'est jamais une consigne pour l'IA. Le parent peut modifier la proposition ou choisir l'autre action. **Rien ne change sans son accord.**
- La phrase corrigée est ensuite vérifiée dans des sources comme toute phrase lue. Les questions de l'ancienne phrase sont retirées ; de nouvelles peuvent être créées.
- L'application garde **l'ancien texte de la phrase, la date et le compte du parent** qui a décidé, pour pouvoir annuler. Ces données sont supprimées avec la fiche.

Aussi à relire dans la politique : la ligne « Qui voit les données ? » (le parent ne voit pas le texte du cours : exception d'une phrase par signalement), la liste des données (trace de correction) et la durée de conservation (avec la fiche).
