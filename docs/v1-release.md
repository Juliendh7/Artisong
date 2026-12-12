# Artisong V1 : critères de mise en production

La base de production au départ est la V0.9.2. Cette branche prépare le visuel seulement et ne remplace pas la version de production.

## Ce que contient cette branche

Accueil mobile et ordinateur selon le Figma V1 (logo Note, Plus Jakarta Sans, surfaces Liquid Glass, accent et navigation), reprise des salons réels, et récapitulatif de la dernière partie terminée de l'utilisateur. Le classement du récapitulatif utilise le même calcul que la vue de résultats et reconnaît les ex æquo. La carte des genres affiche un état honnête sans données fictives. Invitations, logique de vote, photos de profil et API de production restent en place.

## Conditions avant publication de la V1 complète

- [ ] Relier les écrans de choix de mode, salon, partie, attente et résultats à de vrais états. Confirmation des libellés, des états vides et des retours arrière sur les deux formats Figma.
- [x] Coder et tester le barème V1 validé : 3/2/1 pour les trois premiers, un point par bonne identification, somme en Mixte. Les égalités s’affichent ex æquo dans le calcul de référence ; aucun ancien score n’est recalculé.
- [ ] Relier ce calcul à la persistance et à la clôture atomique des nouveaux bulletins. Le calcul de référence de cette branche n’est pas branché aux parties actuelles.
- [ ] Pour Mystère et Mixte : séparer les données d'auteur des données de morceau pendant le vote. Les API et les permissions de lecture doivent réellement les masquer avant révélation ; les cacher par CSS ou seulement dans l'interface ne suffit pas. Le serveur valide aussi l'unicité d'un auteur attribué par bulletin, interdit l'auto-attribution et préserve les anciens votes.
- [ ] Fonder les genres sur des métadonnées fiables ; les valeurs de démonstration de Figma ne sont pas des données utilisateur.
- [ ] Vérifier sur un environnement de préproduction distinct l'invitation, la participation, le dépôt, le vote, la publication des résultats, la revanche et la conservation de l'historique, avec deux identités de test minimum. Faire également le parcours sur Safari iPhone réel avant d'annoncer ce support.
- [ ] Confirmer le commit et l'état de la préproduction, puis déployer et rejouer le parcours sans modifier de sessions réelles.
