# Procédure de Sauvegarde et Restauration

1. Ouvrir **Administration → Sauvegardes**.
2. Cliquer sur **Créer une sauvegarde** : le serveur exécute une sauvegarde SQLite en ligne cohérente (`node:sqlite` `backup()`), puis enregistre sa taille et son empreinte **SHA-256**.
3. Cliquer sur **Vérifier l’intégrité** : le fichier de sauvegarde est ouvert en lecture seule et validé via `PRAGMA integrity_check;` avec comptage des tables et des chantiers.
4. En cas de sinistre, la restauration ferme la base active, vérifie l’empreinte et l’intégrité du fichier choisi, remplace `data/revetement.sqlite` et rouvre la connexion proprement.
5. **Recommandation** : copier régulièrement le répertoire `data/backups` vers un stockage externe chiffré.
