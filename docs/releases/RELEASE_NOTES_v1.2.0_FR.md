# REVÊTEMENT ERP — Notes de version v1.2.0

**Date :** 23 décembre 2026  
**Version applicative :** 1.2.0 (Android `versionCode` 120)  
**Dépôt :** `lunderclub9-gif/revatemnt`

Cette version rassemble en une seule publication :

| Composant | Fichier | Description |
|---|---|---|
| Lanceur de bureau Windows | `REVÊTEMENT ERP_1.2.0_x64-setup.exe` | Application Tauri v2 (installateur NSIS, installation par utilisateur, WebView2) qui se connecte au serveur central. **Ne contient pas le serveur.** |
| Compagnon Android | `revetement-companion-release.apk` | Application Kotlin / Jetpack Compose signée (`dz.revetement.companion`), Android 8.0 (API 26) minimum. |
| Instructions d'installation | `INSTALLATION_FR.md` | Procédure détaillée serveur, Windows et Android. |
| Empreintes SHA-256 | `SHA256SUMS.txt` | Sommes de contrôle des fichiers publiés. |

---

## Nouveautés et corrections

### Serveur ERP et interface web
- Serveur Express + TypeScript avec base SQLite intégrée (`node:sqlite`), migrations additives et données conservées dans `C:\RevetementData` (Windows).
- Interface web complète (React 19, Vite 8, PWA installable) : tableau de bord, projets et chantiers, CRM, finance (montants en unités entières, TVA, paiements partiels), stock, planning et tâches, RH, véhicules, documents versionnés, rapports et exports Excel/CSV, administration, sauvegardes et restauration.
- API compatible avec les clients bureau et Android : `/api/health`, `/api/auth/*`, `/api/tasks`, `/api/notes`, `/api/calendar`, `/api/notifications`, déduplication des écritures hors ligne par en-tête `Idempotency-Key`.
- Sécurité : authentification par session (cookie `HttpOnly` / jeton `Bearer` pour le compagnon), hachage scrypt, RBAC serveur, révocation d'appareils, en-têtes de sécurité, port `3000` limité à l'écoute locale derrière le reverse proxy HTTPS.

### Lanceur Windows (Tauri v2)
- Installateur NSIS en français, mode `currentUser` (aucun droit administrateur requis), WebView2 amorcé automatiquement si absent.
- Écran de configuration du serveur avec test réel de `/api/health`, mémorisation de l'adresse et reconnexion automatique.
- Aucun secret, jeton zrok, mot de passe ou fichier `.env` n'est embarqué dans l'installateur ; l'application est un client léger adapté à un poste 4 Go RAM.

### Compagnon Android
- Application native signée `dz.revetement.companion` 1.2.0 (versionCode 120), session chiffrée via Android Keystore (`EncryptedSharedPreferences`).
- File d'envoi hors ligne persistante et idempotente pour les notes, tâches et événements d'agenda ; les opérations financières, stocks, approbations et administration restent strictement en ligne.
- Correctifs de cette version :
  - demande de l'autorisation système `POST_NOTIFICATIONS` sur Android 13+ pour les rappels WorkManager ;
  - reprise automatique de l'envoi de la file hors ligne (y compris après redémarrage de l'application) lors de l'actualisation ;
  - une réponse HTTP `409` n'est plus considérée comme une synchronisation réussie ;
  - interdiction de produire un APK release non signé si les variables de signature sont absentes ;
  - vérification de l'identité du paquet, de la version, de l'absence de `debuggable` et de la signature avant publication.

---

## Prérequis

- **Serveur** : Node.js 22 LTS ou ultérieur ; accès HTTPS public via Caddy ou tunnel inverse (zrok). Port `3000` non exposé sur Internet.
- **Windows** : Windows 10/11 64 bits ; WebView2 (installé automatiquement par l'installateur si nécessaire).
- **Android** : Android 8.0+ ; autorisation ponctuelle « Installer des applications inconnues » pour l'installation manuelle de l'APK.

---

## Installation rapide

1. Téléchargez l'installateur Windows et/ou l'APK Android ainsi que `SHA256SUMS.txt` et `INSTALLATION_FR.md`.
2. Vérifiez les empreintes SHA-256 (voir `INSTALLATION_FR.md`).
3. **Windows** : exécutez `REVÊTEMENT ERP_1.2.0_x64-setup.exe`, puis saisissez l'adresse HTTPS du serveur (par exemple `https://revetement-dz.shares.zrok.io` pour l'installation existante) et connectez-vous.
4. **Android** : installez `revetement-companion-release.apk`, saisissez la même adresse serveur, acceptez les notifications si proposé, puis connectez-vous.
5. **Serveur** : s'il n'est pas déjà installé, déployez-le depuis le dépôt avec `deploy/windows/install-server.ps1` (voir `INSTALLATION_FR.md` et `docs/DEPLOYMENT_WINDOWS_FR.md`).

---

## Vérifications effectuées

- `npm run lint` : réussi.
- `npm test` : **43 tests réussis, 0 échec, 0 ignoré** (serveur, sécurité, finance, RBAC, synchronisation, sauvegardes, installation propre, Excel).
- `npm run build` : réussi (interface web + `dist/server.mjs`).
- `npm audit --omit=dev` : 0 vulnérabilité de production ; 4 alertes modérées limitées aux dépendances de développement.
- **Android** : **2 tests unitaires JVM réussis, 0 échec, 0 ignoré** (`SyncQueueTest` : persistance de la file hors ligne, rejet des opérations stock/paiement hors ligne) ; APK release signé et vérifié avec `apksigner` et `aapt2` (paquet `dz.revetement.companion`, versionCode 120, versionName 1.2.0, non débuggable).
- **Windows** : installateur NSIS compilé et contrôlé (taille, nom, empreinte SHA-256) ; installation, lancement, réinstallation et désinstallation vérifiés sur un poste Windows 11 x64.
- **Binaires** : analyse de l'installateur, de l'exécutable installé et de l'APK — aucun secret, jeton zrok, mot de passe ni clé privée embarqué.
- **Compatibilité** : contrats d'API serveur/client vérifiés par les tests automatisés et par revue de code (authentification, session expirée, notifications, file hors ligne, idempotence) ; serveur de production existant (`https://revetement-dz.shares.zrok.io`) vérifié sans modification.

---

## Limites connues et points restant à valider sur votre matériel

- **Le lanceur Windows n'installe pas le serveur** : celui-ci reste déployé séparément via `deploy/windows/install-server.ps1` sur la machine serveur. Les données existantes (`C:\RevetementData`, `.env`, sauvegardes, uploads) sont conservées.
- **Tests sur appareil Android physique non exécutés** dans l'environnement de préparation (aucun téléphone ni émulateur disponible) : l'installation réelle, la connexion, l'affichage des notifications système, le mode hors ligne et la mise à jour par-dessus une version antérieure sont à confirmer sur un appareil de l'entreprise.
- **Publication de test non effectuée** : aucun test d'installation via Google Play n'est fourni ; l'APK est destiné à une installation manuelle (sideload).
- **Installateur Windows non signé Authenticode** : SmartScreen peut afficher un avertissement lors du premier lancement ; vérifiez l'empreinte SHA-256 avant d'exécuter le fichier.
- La désinstallation Windows supprime l'application, le raccourci et l'entrée « Applications installées » ; une clé de registre mineure (`HKCU\Software\revetement`) peut subsister.
- Le compagnon Android couvre un périmètre léger (connexion, tâches, notes terrain hors ligne, alertes non lues, rappels) ; l'ERP web complet reste accessible depuis le navigateur mobile/PWA.

---

## Empreinte du certificat de signature Android

- **SHA-256** : `BC:CD:F6:6B:AA:60:31:1B:D3:9B:80:04:C4:EF:6E:F3:51:05:B9:B6:46:F5:3A:E1:F7:10:B1:0E:B6:6B:5B:B2`
- **SHA-1** : `D2:18:0E:E7:98:58:C5:E5:DF:37:52:3C:16:B7:43:F2:4B:2A:8D:36`

Toute mise à jour de l'application Android doit être signée avec la même clé de release.
