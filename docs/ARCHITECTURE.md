# REVÊTEMENT — Architecture Technique & Migration Supabase

## 1. Déploiement actuel (plateforme web full-stack)
Cette instance exécute un backend Express + base SQLite transactionnelle (`node:sqlite`, mode WAL, clés étrangères activées) couplé à une interface React 19 / Vite / Tailwind CSS v4.

- **ERP Bureau** : les 11 modules complets (Tableau de bord, Projets & Chantiers, Planning & Tâches, CRM, Finance HT/TVA/TTC, Stock & Achats, RH, Véhicules & Équipements, Documents & Archives, Rapports & Analyses, Administration).
- **Compagnon Mobile** : 6 domaines ciblés (Notifications, Agenda, Tâches, Approbations, Synthèse entreprise selon le rôle, Notes) avec file d’attente hors ligne et clés d’idempotence.

## 2. Portabilité vers Supabase Cloud & Supabase Local (auto-hébergé)
Toute la configuration d’infrastructure est centralisée côté serveur dans des variables d’environnement (`.env.example`) et n’est jamais exposée aux utilisateurs finaux :

1. Exécuter les migrations `supabase/migrations/001_revetement_schema.sql`, `002_rls_policies.sql` et `003_storage_and_functions.sql`.
2. Renseigner `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` exclusivement côté serveur (jamais dans les binaires Windows/Android).
3. Pour une migration ultérieure vers **Supabase Local**, seule la valeur `SUPABASE_URL` et les clés locales changent — le contrat API et le modèle de données restent identiques.

## 3. Règles d’intégrité et de sécurité
- **Montants financiers** : unités entières exactes (`centimes`, `BIGINT` en PostgreSQL / `INTEGER` en SQLite), arrondi half-up documenté.
- **Authentification** : mots de passe hachés via `scrypt` avec sel aléatoire et comparaison à temps constant ; jetons de session stockés sous forme d’empreinte `SHA-256` ; révocation immédiate par appareil.
- **RBAC côté serveur** : chaque route vérifie le rôle et les permissions métier (`src/domain/rbac.ts`).
- **Hors ligne / Synchronisation** : les tâches, notes et événements acceptent la mise en file locale (`Idempotency-Key`). Les approbations, paiements et mouvements de stock exigent une confirmation serveur.
