# Guide de Déploiement Serveur — Windows 11 (PC 4 Go RAM)

Ce guide explique comment installer le backend **REVÊTEMENT ERP** sur un poste Windows 11 modeste (4 Go RAM), sans service lourd ni Docker obligatoire.

## 1. Prérequis
- Windows 11 (64 bits)
- **Node.js 22 LTS** installé (`node -v` → `v22.x`)
- Compte administrateur PowerShell pour la règle de pare-feu LAN et le démarrage automatique.

## 2. Installation automatisée
Ouvrir PowerShell **en tant qu’administrateur** à la racine du projet :

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\deploy\windows\install-server.ps1 -Port 3000 -DataDir "C:\RevetementData"
```

Le script :
1. Vérifie Node.js 22 et compile l’application (`npm ci && npm run build`).
2. Crée le répertoire persistant `C:\RevetementData` (base SQLite, fichiers joints, sauvegardes).
3. Génère un fichier `.env` sécurisé avec un secret de session aléatoire (sans l’afficher dans les logs).
4. Ajoute la règle de pare-feu Windows pour le réseau local (port `3000` par défaut).
5. Enregistre une tâche planifiée Windows (**RevetementERPServer**) démarrant automatiquement au boot avec relance automatique en cas d’arrêt.

## 3. Démarrage manuel ou reprise
```powershell
.\deploy\windows\start-server.ps1
```
Vérifier la santé locale : ouvrir `http://127.0.0.1:3000/api/health`.

## 4. Accès réseau local (LAN)
Relever l’IP du PC serveur via `ipconfig` (ex. `192.168.1.50`), puis connecter l’application Windows Tauri ou le compagnon Android sur `http://192.168.1.50:3000`.

## 5. Accès distant sécurisé en HTTPS
Deux options légères recommandées :
- **Option A (domaine public) — Caddy** : installer Caddy pour Windows et utiliser `deploy/windows/Caddyfile` (certificats TLS automatiques, faible mémoire). Ajouter l’URL publique dans `REVETEMENT_ALLOWED_ORIGINS` dans `.env`.
- **Option B (réseau privé sans ouverture de port) — Tailscale ou Cloudflare Tunnel** : rediriger vers `http://127.0.0.1:3000` en HTTPS.

Ne jamais exposer directement SQLite, `SUPABASE_SERVICE_ROLE_KEY` ou les fichiers `.env` sur Internet.

## 6. Sauvegardes hors site
Planifier une exécution quotidienne du script `deploy/windows/backup-offsite.ps1` vers un disque externe ou un dossier chiffré :

```powershell
.\deploy\windows\backup-offsite.ps1 -SourceDir "C:\RevetementData\backups" -DestinationDir "D:\Backups\Revetement"
```

## 7. Consommation mémoire recommandée
En mode production (`node dist/server.mjs`), le serveur Express + SQLite intégré consomme typiquement **80 à 160 Mo de RAM**, ce qui laisse une marge confortable sur un PC de 4 Go RAM.
