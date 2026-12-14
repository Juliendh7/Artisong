# Artisong V1

## Périmètre

- Nouveaux salons Classique (3/2/1), Mystère (+1 par bonne identification) et Mixte (somme des deux). Accueil et parcours reprennent l’identité du Figma V1.
- Salon d’attente, invitation par lien, proposition de morceau, bulletin, attente, résultats automatiques et revanche. L’identification n’attribue jamais le même auteur à deux morceaux.
- Les nouveaux salons utilisent un schéma privé et une seule fonction de jeu accessible aux comptes authentifiés. En Mystère et Mixte, les auteurs et le détail des autres bulletins ne sont pas renvoyés avant la clôture. Les scores et révélations sont calculés côté serveur. Les anciens liens et résultats utilisent toujours leur moteur historique.
- Le profil musical résume les genres confirmés par le catalogue, sans afficher de pourcentage ni inventer de genre. Une pochette indisponible affiche l’illustration de secours.

## Déploiement

1. Vérifier la prévisualisation puis appliquer `database/v10-game.sql` au projet Supabase d’Artisong. La migration est additive, ne réécrit pas les tables historiques et doit rester en place en cas de rollback Vercel.
2. Vérifier le schéma, les droits et le parcours à deux profils de test avant réutilisation par de vrais participants.
3. Déployer le commit testé vers le domaine de production et vérifier le parcours et l’historique. En cas d’échec, remettre le déploiement V0.9.2 ; ne pas supprimer les tables V1.
4. Safari iPhone réel est une vérification complémentaire ; Chromium en largeur mobile ne lui est pas équivalent.

## Vérification de développement

- `node --test tests/*.test.js` vérifie les API et les règles de référence.
- `ARTISONG_PGLITE_MODULE=/chemin/vers/pglite/dist/index.js node tests/v1-db-smoke.mjs` exécute la migration et l’intégralité des trois modes sur une base PostgreSQL isolée, sans toucher aux données de production. Les profils et morceaux du test sont fictifs.

## V1.4 — propositions secrètes

- Appliquer `database/v13-secret-proposals.sql` après v12 et avant le déploiement du client. Remplace uniquement la fonction RPC existante, sans modifier les tables ni l’historique.
- Mystère et Mixte : chaque joueur ne reçoit que son propre morceau tant que toutes les propositions ne sont pas enregistrées. Les autres morceaux sont révélés ensemble, dans l’ordre stable des UUID aléatoires, sans auteur. Les modifications de proposition sont bloquées après cette révélation pour éviter les déductions par changement de titre. Classique inchangé.
- La recette PGlite couvre les états avant/après révélation pour les trois modes, les droits et la conservation des résultats.
