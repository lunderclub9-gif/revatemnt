# REVÊTEMENT ERP v1.2.0 — Instructions d'installation (FR)

Ce document décrit l'installation et la mise à jour des trois composants :

1. le **serveur central** (Node.js + SQLite, données dans `C:\RevetementData`) ;
2. le **lanceur de bureau Windows** (`REVÊTEMENT ERP_1.2.0_x64-setup.exe`) ;
3. le **compagnon Android** (`revetement-companion-release.apk`).

> **Important :** le fichier `.exe` Windows est un **client léger** (lanceur Tauri). Il ne déploie pas le serveur. Le serveur est installé séparément sur la machine serveur (Windows 11 / Intel N100 / 4 Go RAM recommandé) avec le script `deploy/windows/install-server.ps1`.

---

## 1. Vérifier les fichiers téléchargés

Téléchargez depuis la page de la version `v1.2.0` :

- `REVÊTEMENT ERP_1.2.0_x64-setup.exe`
- `revetement-companion-release.apk`
- `INSTALLATION_FR.md`
- `SHA256SUMS.txt`

### Windows (PowerShell)

```powershell
Get-FileHash -Algorithm SHA256 -Path ".\REVÊTEMENT ERP_1.2.0_x64-setup.exe"
Get-FileHash -Algorithm SHA256 -Path ".\revetement-companion-release.apk"
Get-Content .\SHA256SUMS.txt
```

Chaque empreinte calculée doit correspondre exactement à la ligne du fichier correspondant dans `SHA256SUMS.txt`.

### Linux / macOS / Git Bash

```bash
sha256sum -c SHA256SUMS.txt
```

### Vérification de la signature Android (optionnel, avec Android SDK)

```bash
apksigner verify --verbose --print-certs revetement-companion-release.apk
```

L'empreinte SHA-256 du certificat doit être :

`BC:CD:F6:6B:AA:60:31:1B:D3:9B:80:04:C4:EF:6E:F3:51:05:B9:B6:46:F5:3A:E1:F7:10:B1:0E:B6:6B:5B:B2`

---

## 2. Serveur central (si non déjà installé)

### Prérequis

- Windows 11 64 bits (ou Linux avec Node.js 22+).
- **Node.js 22 LTS** installé (`node -v` doit afficher `v22.x` ou plus récent).
- Sources du dépôt `revatemnt` présentes sur la machine serveur (la version `v1.2.0` ou ultérieure).
- Sauvegarde préalable de `C:\RevetementData` avant toute mise à jour.

### Installation / mise à jour

Ouvrir PowerShell **en tant qu'administrateur** à la racine du dépôt :

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\deploy\windows\install-server.ps1 -Port 3000 -DataDir "C:\RevetementData" -AllowedOrigins "https://revetement-dz.shares.zrok.io"
```

Remplacez `-AllowedOrigins` par l'adresse HTTPS publique réellement utilisée (ou laissez vide si vous gérez les origines autrement).

Le script :

1. installe les dépendances avec npm 10.9.9 et compile l'application (`dist/server.mjs` + interface web) ;
2. crée `C:\RevetementData` (`backups`, `uploads`, `logs`) **sans supprimer les données existantes** ;
3. **conserve** le fichier `.env` existant (et le secret de session) ; s'il est absent, il en génère un sans afficher les secrets ;
4. n'ouvre **aucun** port public pour `TCP 3000` (écoute limitée à `127.0.0.1` en mode sécurisé) ;
5. enregistre la tâche planifiée `RevetementERPServer` (démarrage automatique et relance) puis démarre le serveur.

Vérification locale :

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/health
```

La réponse doit contenir `"service":"revetement-erp"` et `"status":"ok"`.

> **Sécurité :** ne jamais exposer `TCP 3000` sur Internet. L'accès distant passe uniquement par le reverse proxy HTTPS (Caddy) ou le tunnel zrok existant (`https://revetement-dz.shares.zrok.io`). Ne jamais placer de jeton zrok, de mot de passe ou de fichier `.env` dans le dépôt ou dans un livrable.

Pour une nouvelle machine, suivre également `docs/DEPLOYMENT_WINDOWS_FR.md` (pare-feu, HTTPS, sauvegardes).

---

## 3. Lanceur de bureau Windows

1. Vérifiez l'empreinte SHA-256 du fichier `.exe` (section 1).
2. Double-cliquez sur `REVÊTEMENT ERP_1.2.0_x64-setup.exe`.
   - L'installateur NSIS est en français et installe l'application **pour l'utilisateur courant** (aucun droit administrateur requis).
   - Si SmartScreen affiche un avertissement (installateur non signé Authenticode), cliquez sur « Informations complémentaires » puis « Exécuter quand même » après avoir vérifié l'empreinte.
   - WebView2 est installé automatiquement s'il est absent (un accès Internet peut être nécessaire pour le bootstrapper).
3. Lancez **REVÊTEMENT ERP** depuis le menu Démarrer ou le raccourci créé.
4. Sur l'écran de connexion du lanceur :
   - saisissez l'adresse du serveur, par exemple `https://revetement-dz.shares.zrok.io` (ou `http://192.168.1.50:3000` en réseau local uniquement) ;
   - cliquez sur **Tester** : le message « Connexion réussie » confirme que `/api/health` répond correctement ;
   - laissez « Se reconnecter automatiquement » coché si souhaité, puis cliquez sur **Ouvrir l'ERP**.
5. Connectez-vous avec votre compte REVÊTEMENT. La session est conservée par cookie sécurisé côté WebView.

### Mise à jour

Exécutez simplement le nouvel installateur `.exe` par-dessus la version précédente : les réglages locaux du lanceur (adresse du serveur) sont conservés et les données métier restent sur le serveur.

### Désinstallation

Paramètres Windows → Applications → Applications installées → **REVÊTEMENT ERP** → Désinstaller. Cette opération ne touche ni au serveur, ni à `C:\RevetementData`, ni aux données du compte utilisateur.

---

## 4. Compagnon Android

1. Vérifiez l'empreinte SHA-256 de `revetement-companion-release.apk` (section 1).
2. Copiez l'APK sur le téléphone ou la tablette (câble USB, partage de fichiers, etc.).
3. Ouvrez le fichier APK ; si demandé, autorisez l'installation d'applications inconnues pour l'application de fichiers ou le navigateur utilisé.
4. Installez **REVÊTEMENT Compagnon** (paquet `dz.revetement.companion`, version 1.2.0, versionCode 120).
5. Ouvrez l'application :
   - saisissez l'adresse du serveur, par exemple `https://revetement-dz.shares.zrok.io`, puis **Vérifier et enregistrer** ;
     - en réseau local, seules les adresses `localhost`, `127.0.0.1` et `10.0.2.2` acceptent HTTP ; pour toute autre adresse, utilisez HTTPS ;
   - connectez-vous avec votre compte ERP ;
   - sur Android 13 et ultérieur, acceptez la demande d'autorisation des **notifications** afin de recevoir les rappels WorkManager (vérification des alertes non lues toutes les 30 minutes).
6. Page d'accueil :
   - **Enregistrer note** : la note est mise en file hors ligne puis envoyée dès que le serveur est joignable (idempotence garantie par clé unique) ;
   - **Actualiser** : réessaie l'envoi des notes en attente puis recharge les tâches assignées et le nombre d'alertes non lues.

### Mise à jour

Installez le nouvel APK par-dessus l'ancien : il doit être signé avec la même clé de release (empreinte ci-dessus) pour être accepté. La file hors ligne et la session chiffrée sont conservées.

---

## 5. Dépannage rapide

| Symptôme | Vérification / action |
|---|---|
| « Serveur injoignable » sur Windows ou Android | Tester `https://<votre-domaine>/api/health` depuis un navigateur ou `curl.exe`. Vérifier le certificat TLS, le tunnel/reverse proxy et que le serveur local répond sur `http://127.0.0.1:3000/api/health`. |
| Erreur de certificat HTTPS | Le certificat doit être publiquement reconnu et valide (pas d'auto-signé) pour l'accès distant. |
| Session expirée | Se reconnecter ; sur Android, la session est effacée automatiquement après un HTTP 401. |
| Notifications Android absentes | Autoriser les notifications dans Paramètres Android → Applications → REVÊTEMENT Compagnon → Notifications, puis actualiser l'application. |
| Installation Android refusée par-dessus l'ancienne version | L'APK doit provenir de la même clé de signature ; désinstaller l'ancienne version de test uniquement si aucune donnée locale ne doit être conservée. |
| Serveur ne redémarre pas après mise à jour | Consulter `C:\RevetementData\logs\server.log` (ou les journaux de la tâche planifiée) et restaurer la sauvegarde si nécessaire (`docs/BACKUP_RESTORE.md`). |

---

## 6. Fichiers de référence

- `docs/ARCHITECTURE.md` — architecture technique.
- `docs/DEPLOYMENT_WINDOWS_FR.md` — déploiement serveur sécurisé et accès distant HTTPS.
- `docs/BACKUP_RESTORE.md` — sauvegarde et restauration.
- `docs/USER_GUIDE_FR.md` et `docs/ADMIN_GUIDE_FR.md` — prise en main utilisateur et administration.
