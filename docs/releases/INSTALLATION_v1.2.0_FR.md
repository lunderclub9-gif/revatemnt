# REVÊTEMENT ERP v1.2.0 — Guide d'installation (FR)

## Avant de commencer

REVÊTEMENT est composé de trois éléments distincts :

1. **Serveur central** : Node.js + SQLite, installé sur le PC principal de l'entreprise. Les données sont conservées dans `C:\RevetementData`.
2. **Client Windows** : le fichier `Revetement-Setup-1.2.0.exe`. Il ouvre l'ERP hébergé par le serveur ; il n'installe pas le serveur.
3. **Compagnon Android** : le fichier `Revetement-Android-1.2.0.apk`. Il se connecte au même serveur.

Le serveur de l'installation actuelle est accessible par :
`https://revetement-dz.shares.zrok.io`

Le PC principal doit rester allumé, connecté à Internet, et le serveur ainsi que le partage zrok doivent être actifs pour permettre les connexions distantes.

## 1. Vérifier les téléchargements

Téléchargez les fichiers depuis les assets de la release :

- `Revetement-Setup-1.2.0.exe`
- `Revetement-Android-1.2.0.apk`
- `INSTALLATION_FR.md`
- `SHA256SUMS.txt`

Sur Windows, ouvrez PowerShell dans le dossier de téléchargement :

```powershell
Get-FileHash -Algorithm SHA256 .\Revetement-Setup-1.2.0.exe
Get-FileHash -Algorithm SHA256 .\Revetement-Android-1.2.0.apk
Get-Content .\SHA256SUMS.txt
```

Comparez chaque empreinte calculée à la ligne correspondante de `SHA256SUMS.txt`. N'installez pas un fichier dont l'empreinte ne correspond pas.

## 2. Installer le client Windows

1. Double-cliquez sur `Revetement-Setup-1.2.0.exe`.
2. L'installateur NSIS en français installe le client pour l'utilisateur Windows courant.
3. Si WebView2 est absent, le bootstrapper de l'installateur peut devoir le télécharger depuis Internet.
4. Ouvrez **REVÊTEMENT ERP** depuis le menu Démarrer.
5. L'écran de connexion doit proposer l'adresse par défaut :
   `https://revetement-dz.shares.zrok.io`
6. Cliquez sur **Tester**, puis sur **Ouvrir l'ERP** si le test confirme la connexion.
7. Connectez-vous avec votre compte REVÊTEMENT.

Vous pouvez remplacer l'adresse du serveur dans cet écran si le lien public change ou si vous utilisez un autre serveur HTTPS/LAN.

**Note SmartScreen :** l'installateur n'est pas signé Authenticode. Windows peut afficher un avertissement. Vérifiez impérativement le fichier avec SHA-256 avant de choisir de l'exécuter.

### Mise à jour / désinstallation

Pour mettre à jour le client, exécutez le nouvel installateur. Pour le désinstaller, utilisez **Paramètres Windows → Applications → Applications installées**. La désinstallation du client ne supprime pas les données métier du serveur dans `C:\RevetementData`.

## 3. Installer le compagnon Android

1. Transférez `Revetement-Android-1.2.0.apk` vers le téléphone Android.
2. Ouvrez le fichier APK.
3. Si Android le demande, autorisez temporairement l'installation d'applications inconnues pour le navigateur ou le gestionnaire de fichiers utilisé.
4. Installez **REVÊTEMENT Compagnon**.
5. Au premier démarrage, l'adresse `https://revetement-dz.shares.zrok.io` doit être préremplie. Vérifiez-la puis appuyez sur **Vérifier et enregistrer**.
6. Connectez-vous avec votre compte ERP.
7. Sur Android 13 ou ultérieur, autorisez les notifications pour recevoir les rappels du compagnon.

Le compagnon Android offre les fonctions natives prévues pour les tâches, notes terrain, file d'attente hors ligne et notifications. Les autres modules mobiles ERP restent accessibles par l'interface web/PWA du serveur, selon les permissions du compte.

### Mise à jour Android

Installez le nouvel APK par-dessus l'ancien. Android acceptera la mise à jour uniquement si elle est signée avec la même clé de signature que la version installée. Ne désinstallez pas l'application précédente sauf si vous acceptez de perdre ses données locales.

## 4. Dépannage

| Problème | Vérification |
|---|---|
| Serveur inaccessible | Vérifiez que le PC serveur est allumé, que son accès Internet fonctionne et que `/api/health` répond. |
| Le lien zrok ne fonctionne plus | Vérifiez que le partage zrok est actif. Si l'URL a changé, modifiez l'adresse dans le client Windows ou Android. |
| Le client affiche un serveur différent | Vérifiez l'adresse enregistrée dans l'écran de connexion. |
| Session expirée | Connectez-vous à nouveau avec votre compte. |
| Notifications Android absentes | Vérifiez l'autorisation Notifications dans les paramètres Android de l'application. |
| APK refuse une mise à jour | La nouvelle version doit être signée avec la même clé de release que l'application déjà installée. |

## 5. Sécurité des données

- Ne partagez jamais le fichier `.env`, les mots de passe ou les clés de signature.
- N'exposez pas directement le port TCP 3000 à Internet.
- Ne supprimez pas `C:\RevetementData` lors de la désinstallation du client.
- Avant toute mise à jour du serveur central, créez et vérifiez une sauvegarde.
- Les fichiers de cette release contiennent les clients uniquement, pas les données de l'entreprise ni les identifiants.

Pour les opérations serveur, sauvegarde et restauration, consultez les guides administrateur et déploiement présents dans le dépôt.
