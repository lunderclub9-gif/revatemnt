# REVÊTEMENT ERP — Notes de version v1.2.0

**Date :** 23 décembre 2026  
**Version :** 1.2.0  
**Android :** package `dz.revetement.companion`, versionCode 120

## Téléchargements

- **Windows 11 x64 :** `Revetement-Setup-1.2.0.exe`
- **Android :** `Revetement-Android-1.2.0.apk`
- **Vérification :** `SHA256SUMS.txt`
- **Installation :** `INSTALLATION_FR.md`

## Architecture et fonctionnement

REVÊTEMENT utilise un serveur central Node.js + SQLite qui reste hébergé sur le PC Windows principal de l'entreprise. Le serveur et les données métier ne sont pas contenus dans les installateurs.

Le lanceur Windows est un client léger Tauri qui ouvre l'ERP hébergé sur le serveur central. Au premier démarrage, l'adresse actuellement configurée est préremplie :
`https://revetement-dz.shares.zrok.io`
Cette adresse reste modifiable dans l'écran de connexion.

Le lien distant passe par le partage zrok actif sur le PC serveur. Pour que l'accès distant fonctionne, ce PC doit être allumé, connecté à Internet, et le serveur ainsi que le partage zrok doivent fonctionner. Une coupure du PC ou d'Internet rend temporairement le serveur inaccessible depuis l'extérieur.

## Lanceur Windows

- Installateur NSIS x64 en français, installation pour l'utilisateur courant.
- WebView2 peut être installé par le bootstrapper si nécessaire.
- L'application vérifie le serveur avec `/api/health` avant d'ouvrir l'ERP.
- L'adresse du serveur est mémorisée et peut être modifiée.
- Les données métier restent sur le serveur ; le client Windows ne crée pas une deuxième base de données.
- L'installateur n'est pas signé Authenticode ; Windows SmartScreen peut afficher un avertissement. Vérifiez le SHA-256 avant de l'exécuter.

## Compagnon Android

L'APK est une application native légère pour Android 8.0 ou ultérieur. Elle fournit l'accès compagnon aux fonctions prévues dans l'application native, notamment la connexion, les tâches assignées, les notes terrain avec file d'attente hors ligne et le suivi des notifications/rappels. La permission système des notifications est demandée sur Android 13 et ultérieur.

L'application native Android n'est pas une copie intégrale de tous les modules ERP du client web. Pour accéder à l'interface mobile ERP complète (modules disponibles selon les droits du compte), ouvrez également l'adresse publique du serveur dans le navigateur du téléphone et utilisez l'option d'installation PWA si souhaité.

L'APK release doit être signé avec la clé Android officielle du projet. Les fichiers debug non signés ne sont jamais publiés comme APK officiel.

## Vérifications automatisées

Les workflows CI exécutent les vérifications TypeScript, les tests du serveur et du domaine, la compilation de production, les tests unitaires Android et la compilation Android debug. Le workflow de release reconstruit séparément l'installateur Windows NSIS et l'APK Android signé, vérifie le paquet et la signature APK, puis calcule les empreintes SHA-256 des fichiers publiés.

## Limites connues

- Le serveur reste dépendant de la disponibilité du PC Windows qui l'héberge et de sa connexion Internet.
- L'installation, la connexion et les notifications doivent encore être validées sur un appareil Android physique de l'entreprise.
- L'installation et la désinstallation du programme Windows doivent être validées sur le poste cible après téléchargement.
- La stabilité du lien zrok dépend du partage et de la disponibilité du service zrok. Si son URL change, mettez à jour l'adresse enregistrée dans les clients.

## Mise à jour

Pour mettre à jour le client Windows, exécutez le nouvel installateur. Pour Android, installez le nouvel APK par-dessus l'ancien ; l'APK doit être signé avec la même clé de release pour que la mise à jour soit acceptée.

Consultez `INSTALLATION_FR.md` avant toute installation ou mise à jour.
