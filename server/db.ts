import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.REVETEMENT_DATA_DIR || './data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
export const DB_PATH = path.join(DATA_DIR, 'revetement.sqlite');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(DB_PATH, { enableForeignKeyConstraints: true });
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    dbInstance.exec('PRAGMA synchronous = NORMAL;');
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    initSchema(dbInstance);
    runMigrations(dbInstance);
    seedIfEmpty(dbInstance);
    seedUpgradeDefaults(dbInstance);
  }
  return dbInstance;
}

export function closeAndResetDbForRestore(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export interface BackupManifestFile {
  name: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupManifest {
  fileName: string;
  dbSha256: string;
  dbSizeBytes: number;
  createdAt: string;
  uploadsDirName: string | null;
  uploadedFiles: BackupManifestFile[];
}

function getBackupPaths(fileName: string) {
  const safeName = path.basename(fileName);
  const dbPath = path.resolve(BACKUP_DIR, safeName);
  const manifestPath = path.resolve(BACKUP_DIR, `${safeName}.manifest.json`);
  const filesDirName = `${safeName}.files`;
  const filesDirPath = path.resolve(BACKUP_DIR, filesDirName);
  return { safeName, dbPath, manifestPath, filesDirName, filesDirPath };
}

function sha256File(filePath: string): { sha256: string; sizeBytes: number } {
  const buf = fs.readFileSync(filePath);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    sizeBytes: buf.length,
  };
}

export async function createDatabaseBackup(
  label = 'manual'
): Promise<{ fileName: string; sizeBytes: number; sha256: string; createdAt: string; uploadedFileCount: number }> {
  const db = getDb();
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'backup';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `revetement_${safeLabel}_${stamp}.sqlite`;
  const { dbPath: targetPath, manifestPath, filesDirName, filesDirPath } = getBackupPaths(fileName);
  if (!targetPath.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Chemin de sauvegarde invalide');
  }

  await sqliteBackup(db, targetPath);
  const { sha256: dbSha256, sizeBytes: dbSizeBytes } = sha256File(targetPath);

  // Mirror uploaded documents alongside the SQLite backup with SHA-256 manifest
  const uploadedFiles: BackupManifestFile[] = [];
  if (fs.existsSync(UPLOAD_DIR)) {
    const entries = fs.readdirSync(UPLOAD_DIR, { withFileTypes: true }).filter((e) => e.isFile());
    if (entries.length > 0) {
      fs.mkdirSync(filesDirPath, { recursive: true });
      for (const entry of entries) {
        const src = path.resolve(UPLOAD_DIR, entry.name);
        const dst = path.resolve(filesDirPath, entry.name);
        if (!src.startsWith(UPLOAD_DIR + path.sep) || !dst.startsWith(filesDirPath + path.sep)) continue;
        fs.copyFileSync(src, dst);
        const meta = sha256File(dst);
        uploadedFiles.push({ name: entry.name, sizeBytes: meta.sizeBytes, sha256: meta.sha256 });
      }
    }
  }

  const createdAt = new Date().toISOString();
  const manifest: BackupManifest = {
    fileName,
    dbSha256,
    dbSizeBytes,
    createdAt,
    uploadsDirName: uploadedFiles.length > 0 ? filesDirName : null,
    uploadedFiles,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

  const totalSizeBytes = dbSizeBytes + uploadedFiles.reduce((s, f) => s + f.sizeBytes, 0);
  db.prepare(
    'INSERT INTO backup_records (file_name, size_bytes, sha256, created_at) VALUES (?, ?, ?, ?)'
  ).run(fileName, totalSizeBytes, dbSha256, createdAt);
  return { fileName, sizeBytes: totalSizeBytes, sha256: dbSha256, createdAt, uploadedFileCount: uploadedFiles.length };
}

export function verifyBackupIntegrity(fileName: string): {
  valid: boolean;
  tableCount: number;
  projectCount: number;
  sha256: string;
  uploadedFilesChecked: number;
  missingOrCorruptFiles: string[];
} {
  const { dbPath: targetPath, manifestPath, filesDirPath } = getBackupPaths(fileName);
  if (!targetPath.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(targetPath)) {
    throw new Error('Sauvegarde introuvable');
  }
  const { sha256 } = sha256File(targetPath);

  let manifestValid = true;
  let uploadedFilesChecked = 0;
  const missingOrCorruptFiles: string[] = [];

  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
      if (manifest.dbSha256 && manifest.dbSha256 !== sha256) {
        manifestValid = false;
      }
      for (const f of manifest.uploadedFiles || []) {
        uploadedFilesChecked += 1;
        const safeFile = path.resolve(filesDirPath, path.basename(f.name));
        if (!safeFile.startsWith(filesDirPath + path.sep) || !fs.existsSync(safeFile)) {
          missingOrCorruptFiles.push(f.name);
          continue;
        }
        const meta = sha256File(safeFile);
        if (meta.sha256 !== f.sha256) {
          missingOrCorruptFiles.push(f.name);
        }
      }
    } catch {
      manifestValid = false;
    }
  }

  const testDb = new DatabaseSync(targetPath, { readOnly: true });
  try {
    const check = testDb.prepare('PRAGMA integrity_check;').get() as { integrity_check: string } | undefined;
    const tableRow = testDb.prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='table'").get() as { cnt: number };
    const projRow = testDb.prepare('SELECT COUNT(*) AS cnt FROM projects').get() as { cnt: number };
    return {
      valid: check?.integrity_check === 'ok' && manifestValid && missingOrCorruptFiles.length === 0,
      tableCount: Number(tableRow?.cnt ?? 0),
      projectCount: Number(projRow?.cnt ?? 0),
      sha256,
      uploadedFilesChecked,
      missingOrCorruptFiles,
    };
  } finally {
    testDb.close();
  }
}

export async function restoreFromBackup(
  fileName: string
): Promise<{ restoredFrom: string; tableCount: number; restoredFiles: number; safetyBackup: string }> {
  const { safeName, dbPath: targetPath, manifestPath, filesDirPath } = getBackupPaths(fileName);
  if (!targetPath.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(targetPath)) {
    throw new Error('Sauvegarde introuvable');
  }
  const check = verifyBackupIntegrity(safeName);
  if (!check.valid) {
    const extra = check.missingOrCorruptFiles.length > 0 ? ` (${check.missingOrCorruptFiles.length} fichier(s) manquant(s) ou altéré(s))` : '';
    throw new Error(`Contrôle d’intégrité de la sauvegarde échoué${extra}`);
  }

  // Always take a safety snapshot BEFORE overwriting live data
  const safety = await createDatabaseBackup('pre_restore');

  closeAndResetDbForRestore();
  fs.copyFileSync(targetPath, DB_PATH);
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = DB_PATH + suffix;
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  }

  // Restore mirrored uploaded documents if present in manifest
  let restoredFiles = 0;
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    for (const f of manifest.uploadedFiles || []) {
      const src = path.resolve(filesDirPath, path.basename(f.name));
      const dst = path.resolve(UPLOAD_DIR, path.basename(f.name));
      if (src.startsWith(filesDirPath + path.sep) && dst.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(src)) {
        fs.copyFileSync(src, dst);
        restoredFiles += 1;
      }
    }
  }

  const reopened = getDb();
  // Ensure the pre_restore safety snapshot (and the restored archive itself) are registered in the reopened DB
  reopened.prepare(
    'INSERT OR IGNORE INTO backup_records (file_name, size_bytes, sha256, created_at) VALUES (?, ?, ?, ?)'
  ).run(safety.fileName, safety.sizeBytes, safety.sha256, safety.createdAt);
  reopened.prepare(
    'INSERT OR IGNORE INTO backup_records (file_name, size_bytes, sha256, created_at) VALUES (?, ?, ?, ?)'
  ).run(safeName, fs.statSync(targetPath).size, check.sha256, new Date().toISOString());
  const tableRow = reopened.prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='table'").get() as { cnt: number };
  return {
    restoredFrom: safeName,
    tableCount: Number(tableRow?.cnt ?? 0),
    restoredFiles,
    safetyBackup: safety.fileName,
  };
}

export function deleteBackup(fileName: string): { deleted: boolean; fileName: string } {
  const { safeName, dbPath, manifestPath, filesDirPath } = getBackupPaths(fileName);
  if (!dbPath.startsWith(BACKUP_DIR + path.sep) || !fs.existsSync(dbPath)) {
    throw new Error('Sauvegarde introuvable');
  }
  const db = getDb();
  const count = Number((db.prepare('SELECT COUNT(*) AS cnt FROM backup_records').get() as { cnt: number }).cnt);
  if (count <= 1) {
    throw new Error('Impossible de supprimer la dernière sauvegarde disponible.');
  }
  try { fs.unlinkSync(dbPath); } catch { /* ignore */ }
  if (fs.existsSync(manifestPath)) {
    try { fs.unlinkSync(manifestPath); } catch { /* ignore */ }
  }
  if (fs.existsSync(filesDirPath)) {
    try { fs.rmSync(filesDirPath, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  db.prepare('DELETE FROM backup_records WHERE file_name = ?').run(safeName);
  return { deleted: true, fileName: safeName };
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS company_settings (
      id TEXT PRIMARY KEY,
      company_name TEXT NOT NULL,
      legal_form TEXT NOT NULL,
      tax_id TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'DZD',
      default_tva_bps INTEGER NOT NULL DEFAULT 1900,
      default_language TEXT NOT NULL DEFAULT 'fr',
      offline_note_drafts INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      title TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      avatar_initials TEXT NOT NULL,
      password_salt TEXT,
      password_hash TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL,
      device_name TEXT NOT NULL,
      platform TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      activity_key TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      color_hex TEXT NOT NULL DEFAULT '#38BDF8',
      icon_tag TEXT NOT NULL DEFAULT 'Layers',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_archived INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 10,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS partners (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('CUSTOMER','SUPPLIER')),
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      sector TEXT NOT NULL DEFAULT '',
      contact_name TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      tax_id TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      site_address TEXT NOT NULL,
      substrate TEXT NOT NULL DEFAULT 'Béton',
      surface_m2 REAL NOT NULL DEFAULT 0,
      manager_id TEXT NOT NULL,
      status TEXT NOT NULL,
      progress_percent INTEGER NOT NULL DEFAULT 0,
      budget_minor INTEGER NOT NULL DEFAULT 0,
      actual_cost_minor INTEGER NOT NULL DEFAULT 0,
      revenue_minor INTEGER NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      cover_image TEXT,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES partners(id),
      FOREIGN KEY (manager_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS project_activities (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      activity_id TEXT NOT NULL,
      sequence_order INTEGER NOT NULL,
      allocation_percent REAL NOT NULL,
      surface_m2 REAL NOT NULL DEFAULT 0,
      estimated_cost_minor INTEGER NOT NULL DEFAULT 0,
      actual_cost_minor INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (activity_id) REFERENCES activities(id)
    );

    CREATE TABLE IF NOT EXISTS project_phases (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      activity_id TEXT,
      title TEXT NOT NULL,
      sequence_order INTEGER NOT NULL,
      start_date TEXT,
      end_date TEXT,
      progress_percent INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'TODO',
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS work_logs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      log_date TEXT NOT NULL,
      summary TEXT NOT NULL,
      hours_worked REAL NOT NULL DEFAULT 0,
      photo_url TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS inspections (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      category TEXT NOT NULL,
      label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      notes TEXT NOT NULL DEFAULT '',
      inspector_name TEXT NOT NULL DEFAULT '',
      checked_at TEXT,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bank_accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('BANK','CASH')),
      iban TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'DZD',
      balance_minor INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('QUOTE','INVOICE')),
      number TEXT UNIQUE NOT NULL,
      customer_id TEXT NOT NULL,
      project_id TEXT,
      status TEXT NOT NULL,
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'DZD',
      total_ht_minor INTEGER NOT NULL DEFAULT 0,
      total_tva_minor INTEGER NOT NULL DEFAULT 0,
      total_ttc_minor INTEGER NOT NULL DEFAULT 0,
      paid_minor INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES partners(id),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS invoice_lines (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL,
      description TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      unit_price_minor INTEGER NOT NULL,
      tva_rate_bps INTEGER NOT NULL,
      line_ht_minor INTEGER NOT NULL,
      line_tva_minor INTEGER NOT NULL,
      line_ttc_minor INTEGER NOT NULL,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      payment_date TEXT NOT NULL,
      method TEXT NOT NULL,
      account_id TEXT NOT NULL,
      reference TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES bank_accounts(id)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      project_id TEXT,
      supplier_id TEXT,
      amount_ht_minor INTEGER NOT NULL,
      tva_rate_bps INTEGER NOT NULL DEFAULT 1900,
      amount_tva_minor INTEGER NOT NULL,
      amount_ttc_minor INTEGER NOT NULL,
      expense_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_products (
      id TEXT PRIMARY KEY,
      sku TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit TEXT NOT NULL,
      warehouse TEXT NOT NULL,
      available_qty REAL NOT NULL DEFAULT 0,
      reserved_qty REAL NOT NULL DEFAULT 0,
      min_qty REAL NOT NULL DEFAULT 0,
      unit_cost_minor INTEGER NOT NULL DEFAULT 0,
      consumption_per_m2 REAL NOT NULL DEFAULT 0,
      coats_default INTEGER NOT NULL DEFAULT 1,
      supplier_id TEXT
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('IN','OUT','RESERVE','ADJUST')),
      quantity REAL NOT NULL,
      project_id TEXT,
      reason TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES stock_products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      number TEXT UNIQUE NOT NULL,
      supplier_id TEXT NOT NULL,
      project_id TEXT,
      status TEXT NOT NULL,
      total_ht_minor INTEGER NOT NULL DEFAULT 0,
      total_tva_minor INTEGER NOT NULL DEFAULT 0,
      total_ttc_minor INTEGER NOT NULL DEFAULT 0,
      order_date TEXT NOT NULL,
      expected_date TEXT NOT NULL,
      items_summary TEXT NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      FOREIGN KEY (supplier_id) REFERENCES partners(id)
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      project_id TEXT,
      assignee_id TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'MEDIUM',
      status TEXT NOT NULL DEFAULT 'TODO',
      due_date TEXT NOT NULL,
      blocker_reason TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
      FOREIGN KEY (assignee_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS task_comments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      project_id TEXT,
      participants TEXT NOT NULL DEFAULT '',
      reminder_minutes INTEGER NOT NULL DEFAULT 30,
      created_by TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS employees (
      id TEXT PRIMARY KEY,
      employee_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      department TEXT NOT NULL,
      contract_type TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      hire_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      skills TEXT NOT NULL DEFAULT '',
      assigned_project TEXT,
      attendance_rate INTEGER NOT NULL DEFAULT 96
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL,
      leave_type TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      reason TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('VEHICLE','EQUIPMENT')),
      category TEXT NOT NULL,
      condition_state TEXT NOT NULL,
      assigned_to TEXT NOT NULL DEFAULT '',
      usage_hours_or_km REAL NOT NULL DEFAULT 0,
      usage_unit TEXT NOT NULL,
      next_maintenance_date TEXT NOT NULL,
      insurance_expiry TEXT,
      total_cost_minor INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS maintenance_records (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL,
      service_date TEXT NOT NULL,
      kind TEXT NOT NULL,
      description TEXT NOT NULL,
      cost_minor INTEGER NOT NULL DEFAULT 0,
      provider TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      file_name TEXT NOT NULL,
      stored_path TEXT,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      linked_type TEXT NOT NULL,
      linked_id TEXT,
      linked_label TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      uploaded_by TEXT NOT NULL,
      access_level TEXT NOT NULL DEFAULT 'COMPANY',
      is_archived INTEGER NOT NULL DEFAULT 0,
      is_trashed INTEGER NOT NULL DEFAULT 0,
      preview_url TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      context TEXT NOT NULL,
      amount_minor INTEGER NOT NULL DEFAULT 0,
      requested_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      decision_by TEXT,
      decision_reason TEXT,
      decision_at TEXT,
      linked_type TEXT NOT NULL DEFAULT '',
      linked_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      dedupe_key TEXT UNIQUE NOT NULL,
      recipient_role TEXT NOT NULL DEFAULT 'ALL',
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'MEDIUM',
      is_read INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      sensitive INTEGER NOT NULL DEFAULT 0,
      linked_module TEXT NOT NULL,
      linked_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      visibility TEXT NOT NULL CHECK (visibility IN ('PRIVATE','SHARED')),
      linked_type TEXT NOT NULL DEFAULT 'NONE',
      linked_id TEXT,
      linked_label TEXT,
      image_url TEXT,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_operations (
      idempotency_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      method TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backup_records (
      file_name TEXT PRIMARY KEY,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

function runMigrations(db: DatabaseSync): void {
  // Safe additive column upgrades — preserves 100% of existing data
  ensureColumn(db, 'company_settings', 'auto_backup_enabled', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'company_settings', 'auto_backup_interval_hours', 'INTEGER NOT NULL DEFAULT 24');
  ensureColumn(db, 'assets', 'registration_number', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'assets', 'technical_inspection_date', 'TEXT');
  ensureColumn(db, 'employees', 'contract_end_date', 'TEXT');
  ensureColumn(db, 'documents', 'expires_at', 'TEXT');
  ensureColumn(db, 'documents', 'description', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'documents', 'tags', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'documents', 'updated_at', 'TEXT');

  db.exec(`
    CREATE TABLE IF NOT EXISTS contracts (
      id TEXT PRIMARY KEY,
      reference TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('CLIENT_CONTRACT','SUPPLIER_CONTRACT','INSURANCE','MAINTENANCE_AGREEMENT','LEASE','SUBCONTRACT','OTHER')),
      partner_id TEXT,
      project_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('DRAFT','ACTIVE','EXPIRED','TERMINATED','RENEWED')) DEFAULT 'ACTIVE',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      renewal_notice_days INTEGER NOT NULL DEFAULT 30,
      auto_renew INTEGER NOT NULL DEFAULT 0,
      value_minor INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (partner_id) REFERENCES partners(id) ON DELETE SET NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS document_versions (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      stored_path TEXT,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT NOT NULL,
      change_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notification_rules (
      rule_key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT NOT NULL,
      days_ahead INTEGER NOT NULL DEFAULT 30,
      priority TEXT NOT NULL DEFAULT 'HIGH',
      enabled INTEGER NOT NULL DEFAULT 1,
      repeat_interval_hours INTEGER NOT NULL DEFAULT 24,
      last_run_at TEXT
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY,
      dashboard_widgets_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
}

function seedUpgradeDefaults(db: DatabaseSync): void {
  const now = new Date().toISOString();

  // Seed default deterministic monitoring rules if missing
  const ruleCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM notification_rules').get() as { cnt: number }).cnt);
  if (ruleCount === 0) {
    const insRule = db.prepare(
      `INSERT OR IGNORE INTO notification_rules (rule_key, label, description, days_ahead, priority, enabled, repeat_interval_hours)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    );
    insRule.run('ASSET_MAINTENANCE', 'Maintenance véhicules & matériel', 'Alerte avant l’échéance de révision ou d’entretien planifié.', 30, 'HIGH', 24);
    insRule.run('ASSET_INSPECTION', 'Contrôle technique', 'Alerte avant expiration du contrôle technique réglementaire.', 30, 'HIGH', 24);
    insRule.run('ASSET_INSURANCE', 'Expiration assurances', 'Alerte de renouvellement des polices d’assurance flotte et matériel.', 45, 'HIGH', 168);
    insRule.run('CONTRACT_EXPIRY', 'Échéance des contrats & accords', 'Surveille la date de fin et le délai de préavis de renouvellement.', 30, 'HIGH', 168);
    insRule.run('EMPLOYEE_CONTRACT_EXPIRY', 'Fin de contrat collaborateurs (CDD/Mission)', 'Prévient les responsables RH avant l’échéance d’un CDD ou mission.', 30, 'HIGH', 168);
    insRule.run('DOCUMENT_EXPIRY', 'Renouvellement de documents', 'Alerte sur les certificats, attestations et fiches avec date d’expiration.', 30, 'MEDIUM', 168);
    insRule.run('STOCK_LOW', 'Rupture & stock minimum', 'Signale immédiatement tout article dont la quantité disponible atteint le seuil.', 0, 'HIGH', 24);
    insRule.run('INVOICE_DUE', 'Échéances & factures impayées', 'Rappelle les factures arrivant à échéance ou en retard de paiement.', 7, 'URGENT', 24);
    insRule.run('TASK_OVERDUE', 'Tâches en retard ou imminentes', 'Suit les échéances opérationnelles des tâches non terminées.', 2, 'MEDIUM', 24);
  }

  // Seed structured contracts if table is empty (safe on existing live DB!)
  const ctrCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM contracts').get() as { cnt: number }).cnt);
  if (ctrCount === 0) {
    const insCtr = db.prepare(
      `INSERT OR IGNORE INTO contracts (id, reference, title, kind, partner_id, project_id, status, start_date, end_date, renewal_notice_days, auto_renew, value_minor, notes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const hasCus1 = db.prepare('SELECT 1 FROM partners WHERE id = ?').get('cus-1');
    const hasSup1 = db.prepare('SELECT 1 FROM partners WHERE id = ?').get('sup-1');
    const hasPrj1 = db.prepare('SELECT 1 FROM projects WHERE id = ?').get('prj-1');
    const hasPrj2 = db.prepare('SELECT 1 FROM projects WHERE id = ?').get('prj-2');
    insCtr.run('ctr-1', 'CTR-2026-001', 'Contrat cadre dalles époxy LogiPort', 'CLIENT_CONTRACT', hasCus1 ? 'cus-1' : null, hasPrj1 ? 'prj-1' : null, 'ACTIVE', '2026-01-15', '2027-01-15', 30, 1, 2400000000, 'Tarifs préférentiels pour entretien annuel des entrepôts Rouiba.', now);
    insCtr.run('ctr-2', 'CTR-2026-002', 'Accord approvisionnement résines ChimieTech', 'SUPPLIER_CONTRACT', hasSup1 ? 'sup-1' : null, null, 'ACTIVE', '2026-03-01', '2027-02-28', 45, 0, 1500000000, 'Livraison sous 72h, remise volume 6%.', now);
    insCtr.run('ctr-3', 'CTR-2026-003', 'Police assurance multirisque flotte & engins', 'INSURANCE', null, null, 'ACTIVE', '2026-01-01', '2027-01-10', 30, 0, 185000000, 'Couverture véhicules utilitaires, camions et équipements chantier.', now);
    insCtr.run('ctr-4', 'CTR-2026-004', 'Contrat maintenance compresseurs AirPro', 'MAINTENANCE_AGREEMENT', null, hasPrj2 ? 'prj-2' : null, 'ACTIVE', '2026-06-01', '2027-05-31', 30, 1, 96000000, 'Visite préventive trimestrielle et dépannage prioritaire.', now);
  }

  // Non-destructive backfill for demo expiration fields so monitoring rules surface real insights
  db.prepare("UPDATE assets SET registration_number = '04821-126-16', technical_inspection_date = '2027-01-12' WHERE id = 'ast-1' AND registration_number = ''").run();
  db.prepare("UPDATE assets SET registration_number = '11904-224-16', technical_inspection_date = '2027-01-25' WHERE id = 'ast-2' AND registration_number = ''").run();
  db.prepare("UPDATE employees SET contract_end_date = '2027-01-18' WHERE id = 'emp-3' AND contract_end_date IS NULL").run();
  db.prepare("UPDATE documents SET expires_at = '2027-01-15', description = 'Contrat cadre annuel client grand compte.', tags = 'contrat,client,logiport' WHERE id = 'doc-5' AND expires_at IS NULL").run();
  db.prepare("UPDATE documents SET expires_at = '2027-06-30', description = 'Fiches de données de sécurité applicables aux ateliers.', tags = 'sécurité,fds,qualité' WHERE id = 'doc-4' AND expires_at IS NULL").run();
}

function seedIfEmpty(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM company_settings').get() as { cnt: number };
  if (Number(existing.cnt) > 0) return;

  const now = '2026-12-22T08:00:00.000Z';

  db.prepare(
    `INSERT INTO company_settings (id, company_name, legal_form, tax_id, address, phone, email, currency, default_tva_bps, default_language, offline_note_drafts, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'default',
    'REVÊTEMENT INDUSTRIE',
    'SARL',
    '002116089412563',
    'Zone Industrielle Rouiba, Lot 14, Alger',
    '+213 23 85 41 90',
    'contact@revetement-industrie.dz',
    'DZD',
    1900,
    'fr',
    1,
    now
  );

  // Team directory seeded WITHOUT plaintext passwords. Owner password is claimed on first run via /api/auth/setup.
  const insertUser = db.prepare(
    `INSERT INTO users (id, email, full_name, role, title, phone, avatar_initials, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );
  insertUser.run('u-owner', 'direction@revetement-industrie.dz', 'Karim Benali', 'OWNER', 'Directeur Général', '+213 550 12 34 01', 'KB', now);
  insertUser.run('u-admin', 'admin@revetement-industrie.dz', 'Amine Haddad', 'ADMIN', 'Administrateur SI', '+213 550 12 34 02', 'AH', now);
  insertUser.run('u-manager', 'projets@revetement-industrie.dz', 'Nadia Mansouri', 'MANAGER', 'Responsable Opérations', '+213 550 12 34 03', 'NM', now);
  insertUser.run('u-super', 'chantier@revetement-industrie.dz', 'Youssef Kaci', 'SUPERVISOR', 'Chef de Chantier', '+213 550 12 34 04', 'YK', now);
  insertUser.run('u-acc', 'finance@revetement-industrie.dz', 'Salma Bouzid', 'ACCOUNTANT', 'Responsable Comptable', '+213 550 12 34 05', 'SB', now);
  insertUser.run('u-emp', 'equipe@revetement-industrie.dz', 'Sofiane Meziane', 'EMPLOYEE', 'Technicien Applicateur', '+213 550 12 34 06', 'SM', now);

  // 5 official industrial activities (Spec Section 5.1)
  const insertAct = db.prepare(
    `INSERT INTO activities (id, activity_key, display_name, description, color_hex, icon_tag, is_active, is_archived, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)`
  );
  insertAct.run('act-resine', 'RESINE', 'Résine', 'Revêtements de sols industriels et finitions à base de résine.', '#38BDF8', 'Droplets', 1, now, now);
  insertAct.run('act-epoxy', 'EPOXY', 'Époxy', 'Systèmes époxy autolissants, multicouches et haute résistance chimique.', '#22C55E', 'Layers', 2, now, now);
  insertAct.run('act-sablage', 'SABLAGE', 'Sablage', 'Décapage abrasif et préparation mécanique des supports acier/béton.', '#F59E0B', 'Wind', 3, now, now);
  insertAct.run('act-peinture', 'PEINTURE_INDUSTRIELLE', 'Peinture industrielle', 'Protection anticorrosion et finition polyuréthane pour charpentes et cuves.', '#60A5FA', 'Paintbrush', 4, now, now);
  insertAct.run('act-poncage', 'PONCAGE', 'Ponçage', 'Grenaillage, ponçage diamant et surfaçage avant application.', '#94A3B8', 'Disc', 5, now, now);

  // Partners (Customers & Suppliers)
  const insertPartner = db.prepare(
    `INSERT INTO partners (id, kind, code, name, sector, contact_name, email, phone, address, tax_id, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertPartner.run('cus-1', 'CUSTOMER', 'CL-001', 'LogiPort Méditerranée', 'Logistique & Entrepôts', 'Mehdi Toumi', 'm.toumi@logiport.dz', '+213 21 44 10 22', 'Zone Portuaire, Alger', '001916055412001', 'Client grand compte — contrats annuels dalles entrepôts.', now);
  insertPartner.run('cus-2', 'CUSTOMER', 'CL-002', 'AgroSud Industries', 'Agroalimentaire', 'Leila Ferhat', 'l.ferhat@agrosud.dz', '+213 41 28 33 10', 'ZI Es-Sénia, Oran', '001831044918220', 'Exigences hygiène alimentaire résine époxy.', now);
  insertPartner.run('cus-3', 'CUSTOMER', 'CL-003', 'MétalEst Constructions', 'Charpente Métallique', 'Tarek Ouali', 't.ouali@metalest.dz', '+213 38 45 92 01', 'ZI El-Bouni, Annaba', '001523098114002', 'Projets sablage Sa 2.5 + peinture anticorrosion.', now);
  insertPartner.run('sup-1', 'SUPPLIER', 'FR-001', 'ChimieTech Maghreb', 'Résines & Durcisseurs', 'Rachid Amrani', 'ventes@chimietech.dz', '+213 23 80 11 45', 'Oued Smar, Alger', '001216009874115', 'Fournisseur principal résine époxy et polyuréthane.', now);
  insertPartner.run('sup-2', 'SUPPLIER', 'FR-002', 'Abrasifs Pro DZ', 'Corindon & Consommables', 'Hamza Slimani', 'contact@abrasifspro.dz', '+213 31 66 52 90', 'ZI Palma, Constantine', '001625004512338', 'Grenailles, corindon, disques diamant.', now);

  // Projects (multi-activity realistic jobs linked to generated industrial photos)
  const insertProject = db.prepare(
    `INSERT INTO projects (id, reference, name, customer_id, site_address, substrate, surface_m2, manager_id, status, progress_percent, budget_minor, actual_cost_minor, revenue_minor, start_date, due_date, cover_image, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertProject.run(
    'prj-1', 'CH-2026-014', 'Plateforme Logistique Rouiba — Sol Époxy', 'cus-1',
    'Zone Industrielle Rouiba, Hangar B2', 'Béton quartzé', 2400, 'u-manager',
    'IN_PROGRESS', 68, 840000000, 562000000, 1180000000,
    '2026-12-01', '2027-01-12', '/src/assets/images/site_epoxy_floor_1797956979166.jpg',
    'Application bicomposant autolissante 3 mm après ponçage diamant. Contrôle d’humidité < 4% validé.', now
  );
  insertProject.run(
    'prj-2', 'CH-2026-015', 'Charpente Métallique El-Bouni — Sablage & Peinture', 'cus-3',
    'ZI El-Bouni, Hall Assemblage 4', 'Acier structural S355', 1650, 'u-manager',
    'QUALITY_CHECK', 90, 620000000, 515000000, 895000000,
    '2026-11-18', '2026-12-28', '/src/assets/images/site_sandblasting_steel_1797956977912.jpg',
    'Sablage intégral Sa 2.5 suivi d’une couche primaire époxy-zinc et finition polyuréthane.', now
  );
  insertProject.run(
    'prj-3', 'CH-2026-016', 'Parc de Cuves AgroSud — Protection Polyuréthane', 'cus-2',
    'ZI Es-Sénia, Unité Stockage Nord', 'Acier carbone', 980, 'u-super',
    'PLANNED', 18, 410000000, 92000000, 585000000,
    '2027-01-05', '2027-02-02', '/src/assets/images/site_industrial_painting_1797956978451.jpg',
    'Intervention planifiée hors production. Consignation sécurité en cours de validation.', now
  );
  insertProject.run(
    'prj-4', 'CH-2026-017', 'Atelier Maintenance Portuaire — Résine Antidérapante', 'cus-1',
    'Quai 7, Port d’Alger', 'Béton ancien fissuré', 850, 'u-manager',
    'APPROVED', 10, 320000000, 34000000, 445000000,
    '2027-01-15', '2027-02-10', '/src/assets/images/site_epoxy_floor_1797956979166.jpg',
    'Reprise des joints et application résine antidérapante zone humide.', now
  );

  // Multi-activity allocations (sum = 100% per project, non-double-counted!)
  const insertPA = db.prepare(
    `INSERT INTO project_activities (id, project_id, activity_id, sequence_order, allocation_percent, surface_m2, estimated_cost_minor, actual_cost_minor, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertPA.run('pa-1', 'prj-1', 'act-poncage', 1, 25, 2400, 190000000, 165000000, 'DONE');
  insertPA.run('pa-2', 'prj-1', 'act-epoxy', 2, 75, 2400, 650000000, 397000000, 'IN_PROGRESS');
  insertPA.run('pa-3', 'prj-2', 'act-sablage', 1, 45, 1650, 275000000, 248000000, 'DONE');
  insertPA.run('pa-4', 'prj-2', 'act-peinture', 2, 55, 1650, 345000000, 267000000, 'IN_PROGRESS');
  insertPA.run('pa-5', 'prj-3', 'act-sablage', 1, 30, 980, 120000000, 35000000, 'PENDING');
  insertPA.run('pa-6', 'prj-3', 'act-peinture', 2, 70, 980, 290000000, 57000000, 'PENDING');
  insertPA.run('pa-7', 'prj-4', 'act-resine', 1, 100, 850, 320000000, 34000000, 'PENDING');

  // Project Phases
  const insertPhase = db.prepare(
    `INSERT INTO project_phases (id, project_id, activity_id, title, sequence_order, start_date, end_date, progress_percent, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertPhase.run('ph-1', 'prj-1', 'act-poncage', 'Inspection & ponçage diamant', 1, '2026-12-01', '2026-12-08', 100, 'DONE');
  insertPhase.run('ph-2', 'prj-1', 'act-epoxy', 'Primaire d’accrochage époxy', 2, '2026-12-09', '2026-12-16', 100, 'DONE');
  insertPhase.run('ph-3', 'prj-1', 'act-epoxy', 'Couche autolissante 3 mm', 3, '2026-12-17', '2027-01-04', 55, 'IN_PROGRESS');
  insertPhase.run('ph-4', 'prj-1', 'act-epoxy', 'Séchage & contrôle final', 4, '2027-01-05', '2027-01-12', 0, 'TODO');
  insertPhase.run('ph-5', 'prj-2', 'act-sablage', 'Sablage intégral Sa 2.5', 1, '2026-11-18', '2026-12-02', 100, 'DONE');
  insertPhase.run('ph-6', 'prj-2', 'act-peinture', 'Primaire époxy-zinc', 2, '2026-12-03', '2026-12-12', 100, 'DONE');
  insertPhase.run('ph-7', 'prj-2', 'act-peinture', 'Finition polyuréthane & mesure DFT', 3, '2026-12-13', '2026-12-28', 70, 'IN_PROGRESS');

  // Work logs
  const insertLog = db.prepare(
    `INSERT INTO work_logs (id, project_id, author_name, log_date, summary, hours_worked, photo_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertLog.run('wl-1', 'prj-1', 'Youssef Kaci', '2026-12-21', 'Couverture de 420 m² en zone centrale. Température ambiante 19°C, hygrométrie 54%.', 8.5, '/src/assets/images/site_epoxy_floor_1797956979166.jpg', now);
  insertLog.run('wl-2', 'prj-2', 'Nadia Mansouri', '2026-12-20', 'Contrôle d’épaisseur de film sec (DFT) sur portiques 1 à 6 : moyenne 182 µm conforme.', 6, '/src/assets/images/site_sandblasting_steel_1797956977912.jpg', now);

  // Quality & safety inspections (Spec 5.6)
  const insertInsp = db.prepare(
    `INSERT INTO inspections (id, project_id, category, label, status, notes, inspector_name, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertInsp.run('ins-1', 'prj-1', 'SUBSTRATE', 'Taux d’humidité support béton (< 4% selon fiche fabricant)', 'PASS', 'Mesure moyenne 3.2% sur 12 points.', 'Youssef Kaci', '2026-12-05');
  insertInsp.run('ins-2', 'prj-1', 'PREPARATION', 'Aspiration et dépoussiérage intégral après ponçage', 'PASS', 'Support propre et mat.', 'Youssef Kaci', '2026-12-08');
  insertInsp.run('ins-3', 'prj-1', 'ENVIRONMENT', 'Température support et point de rosée vérifiés', 'PENDING', 'Contrôle continu matin/après-midi.', 'Youssef Kaci', null);
  insertInsp.run('ins-4', 'prj-2', 'FINAL', 'Conformité épaisseur sèche (DFT) et aspect visuel', 'PASS', '182 µm moyen mesuré.', 'Nadia Mansouri', '2026-12-20');

  // Bank & Cash Accounts
  const insertAcc = db.prepare(
    `INSERT INTO bank_accounts (id, name, kind, iban, currency, balance_minor)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insertAcc.run('acc-1', 'Compte BEA Entreprise', 'BANK', '002 00045 0045012988 64', 'DZD', 1425000000);
  insertAcc.run('acc-2', 'Compte BNA Exploitation', 'BANK', '001 00612 0300145871 22', 'DZD', 684000000);
  insertAcc.run('acc-3', 'Caisse Chantier Alger', 'CASH', 'CAISSE-ALG-01', 'DZD', 128000000);

  // Invoices & Quotes (exact integer minor units: centimes de DA)
  const insertInv = db.prepare(
    `INSERT INTO invoices (id, type, number, customer_id, project_id, status, issue_date, due_date, currency, total_ht_minor, total_tva_minor, total_ttc_minor, paid_minor, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DZD', ?, ?, ?, ?, ?, ?)`
  );
  const insertLine = db.prepare(
    `INSERT INTO invoice_lines (id, invoice_id, description, quantity, unit, unit_price_minor, tva_rate_bps, line_ht_minor, line_tva_minor, line_ttc_minor)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // Invoice 1: Partial payment (600M centimes = 6M DA paid out of 14.042M DA TTC)
  insertInv.run('inv-1', 'INVOICE', 'FAC-2026-041', 'cus-1', 'prj-1', 'PARTIAL', '2026-12-05', '2027-01-05', 1180000000, 224200000, 1404200000, 600000000, 'Acompte de démarrage versé par virement BEA.', now);
  insertLine.run('il-1', 'inv-1', 'Ponçage diamant & préparation support béton', 2400, 'm²', 115000, 1900, 276000000, 52440000, 328440000);
  insertLine.run('il-2', 'inv-1', 'Fourniture & application résine époxy autolissante 3 mm', 2400, 'm²', 376667, 1900, 904000000, 171760000, 1075760000);

  // Invoice 2: Overdue
  insertInv.run('inv-2', 'INVOICE', 'FAC-2026-038', 'cus-3', 'prj-2', 'OVERDUE', '2026-11-10', '2026-12-10', 895000000, 170050000, 1065050000, 0, 'Relance commerciale prévue avec MétalEst.', now);
  insertLine.run('il-3', 'inv-2', 'Sablage abrasif Sa 2.5 charpente acier', 1650, 'm²', 235000, 1900, 387750000, 73672500, 461422500);
  insertLine.run('il-4', 'inv-2', 'Système peinture anticorrosion polyuréthane', 1650, 'm²', 307424, 1900, 507250000, 96377500, 603627500);

  // Quotation 3: Sent
  insertInv.run('inv-3', 'QUOTE', 'DEV-2026-089', 'cus-2', 'prj-3', 'SENT', '2026-12-15', '2027-01-15', 585000000, 111150000, 696150000, 0, 'Validité du devis : 30 jours.', now);
  insertLine.run('il-5', 'inv-3', 'Traitement complet cuves de stockage 980 m²', 980, 'm²', 596939, 1900, 585000000, 111150000, 696150000);

  // Payment recorded against inv-1
  db.prepare(
    `INSERT INTO payments (id, invoice_id, amount_minor, payment_date, method, account_id, reference, notes, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('pay-1', 'inv-1', 600000000, '2026-12-08', 'BANK_TRANSFER', 'acc-1', 'VIR-BEA-88412', 'Acompte 42% chantier Rouiba', 'Salma Bouzid', now);

  // Expenses
  const insertExp = db.prepare(
    `INSERT INTO expenses (id, reference, category, description, project_id, supplier_id, amount_ht_minor, tva_rate_bps, amount_tva_minor, amount_ttc_minor, expense_date, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertExp.run('exp-1', 'DEP-2026-112', 'Matières premières', 'Achat résine époxy bicomposant lot #42', 'prj-1', 'sup-1', 185000000, 1900, 35150000, 220150000, '2026-12-06', 'PAID', 'Salma Bouzid');
  insertExp.run('exp-2', 'DEP-2026-115', 'Logistique & carburant', 'Transport compresseur chantier Annaba', 'prj-2', null, 48000000, 1900, 9120000, 57120000, '2026-12-14', 'APPROVED', 'Nadia Mansouri');
  insertExp.run('exp-3', 'DEP-2026-118', 'Équipement de protection', 'Cartouches filtrantes et combinaisons sablage', 'prj-2', 'sup-2', 32000000, 1900, 6080000, 38080000, '2026-12-20', 'PENDING', 'Youssef Kaci');

  // Stock Products (with configurable consumption_per_m2 — never hardcoded!)
  const insertProd = db.prepare(
    `INSERT INTO stock_products (id, sku, name, category, unit, warehouse, available_qty, reserved_qty, min_qty, unit_cost_minor, consumption_per_m2, coats_default, supplier_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertProd.run('prd-1', 'RES-EPX-20K', 'Résine Époxy Autolissante (Kit 20 kg)', 'Résines', 'kit', 'Dépôt Rouiba', 84, 30, 40, 1650000, 0.14, 2, 'sup-1');
  insertProd.run('prd-2', 'PRI-ZNC-15L', 'Primaire Époxy-Zinc Anticorrosion (15 L)', 'Primaires', 'bidon', 'Dépôt Rouiba', 18, 12, 25, 1920000, 0.08, 1, 'sup-1');
  insertProd.run('prd-3', 'FIN-PUR-20L', 'Finition Polyuréthane Satinée RAL 7016 (20 L)', 'Peintures', 'bidon', 'Dépôt Rouiba', 42, 10, 20, 2480000, 0.09, 2, 'sup-1');
  insertProd.run('prd-4', 'ABR-COR-25K', 'Corindon Brun Abrasif 0.5-1.0 mm (Sac 25 kg)', 'Abrasifs', 'sac', 'Dépôt Annaba', 65, 20, 80, 285000, 0.45, 1, 'sup-2');
  insertProd.run('prd-5', 'DIS-DIA-250', 'Disque Diamant Surfaçage 250 mm', 'Consommables', 'unité', 'Dépôt Rouiba', 14, 4, 8, 940000, 0.01, 1, 'sup-2');

  db.prepare(
    `INSERT INTO stock_movements (id, product_id, kind, quantity, project_id, reason, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('mv-1', 'prd-1', 'OUT', 26, 'prj-1', 'Sortie lot application zone centrale Rouiba', 'Youssef Kaci', now);
  db.prepare(
    `INSERT INTO stock_movements (id, product_id, kind, quantity, project_id, reason, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('mv-2', 'prd-4', 'IN', 120, null, 'Réception fournisseur Abrasifs Pro DZ', 'Nadia Mansouri', now);

  // Purchase Orders
  const insertPO = db.prepare(
    `INSERT INTO purchase_orders (id, number, supplier_id, project_id, status, total_ht_minor, total_tva_minor, total_ttc_minor, order_date, expected_date, items_summary, items_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertPO.run('po-1', 'BC-2026-024', 'sup-2', 'prj-2', 'ORDERED', 171000000, 32490000, 203490000, '2026-12-19', '2026-12-26', '60 sacs Corindon Brun 25 kg', JSON.stringify([{ productId: 'prd-4', productName: 'Corindon Brun Abrasif 0.5-1.0 mm (Sac 25 kg)', quantity: 60, unitCostMinor: 285000 }]));
  insertPO.run('po-2', 'BC-2026-025', 'sup-1', 'prj-3', 'REQUESTED', 384000000, 72960000, 456960000, '2026-12-21', '2027-01-03', '20 bidons Primaire Époxy-Zinc 15 L', JSON.stringify([{ productId: 'prd-2', productName: 'Primaire Époxy-Zinc Anticorrosion (15 L)', quantity: 20, unitCostMinor: 1920000 }]));

  // Tasks
  const insertTask = db.prepare(
    `INSERT INTO tasks (id, title, description, project_id, assignee_id, priority, status, due_date, blocker_reason, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertTask.run('tsk-1', 'Terminer la passe autolissante zone Est', 'Vérifier le temps ouvert du lot #42 et respecter la fiche technique fabricant.', 'prj-1', 'u-emp', 'HIGH', 'IN_PROGRESS', '2026-12-24', null, now);
  insertTask.run('tsk-2', 'Valider le rapport DFT charpente Hall 4', 'Consigner les relevés de jauge magnétique sur les portiques 7 à 10.', 'prj-2', 'u-manager', 'URGENT', 'TODO', '2026-12-23', null, now);
  insertTask.run('tsk-3', 'Contrôler le stock corindon dépôt Annaba', 'Réceptionner le BC-2026-024 avant la prochaine phase de sablage.', 'prj-2', 'u-super', 'MEDIUM', 'BLOCKED', '2026-12-22', 'En attente de livraison transporteur Abrasifs Pro DZ.', now);
  insertTask.run('tsk-4', 'Préparer la consignation sécurité cuves AgroSud', 'Collecter les permis feu et fiches de données de sécurité applicables.', 'prj-3', 'u-super', 'HIGH', 'TODO', '2026-12-29', null, now);
  insertTask.run('tsk-5', 'Émettre la relance facture FAC-2026-038', 'Contacter la direction financière de MétalEst pour échéancier.', 'prj-2', 'u-acc', 'HIGH', 'IN_PROGRESS', '2026-12-23', null, now);

  db.prepare(
    `INSERT INTO task_comments (id, task_id, author_name, body, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run('tc-1', 'tsk-1', 'Youssef Kaci', 'Zone centrale terminée sans bulles, passe Est démarrée à 07h30.', now);

  // Calendar events
  const insertEv = db.prepare(
    `INSERT INTO calendar_events (id, title, description, start_at, end_at, location, project_id, participants, reminder_minutes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertEv.run('ev-1', 'Visite de chantier Rouiba — Réception intermédiaire', 'Point d’avancement avec le responsable LogiPort.', '2026-12-23T09:30:00', '2026-12-23T11:00:00', 'ZI Rouiba, Hangar B2', 'prj-1', 'Karim Benali, Nadia Mansouri, Mehdi Toumi', 30, 'Nadia Mansouri');
  insertEv.run('ev-2', 'Contrôle qualité final El-Bouni', 'Relevés finaux peinture polyuréthane avec le client.', '2026-12-26T10:00:00', '2026-12-26T12:00:00', 'ZI El-Bouni, Annaba', 'prj-2', 'Nadia Mansouri, Youssef Kaci', 60, 'Karim Benali');
  insertEv.run('ev-3', 'Réunion préparation intervention AgroSud', 'Planification équipe et consignes sécurité.', '2026-12-29T14:00:00', '2026-12-29T15:30:00', 'Siège Rouiba — Salle A', 'prj-3', 'Karim Benali, Youssef Kaci, Salma Bouzid', 15, 'Nadia Mansouri');

  // Employees
  const insertEmp = db.prepare(
    `INSERT INTO employees (id, employee_code, full_name, role_title, department, contract_type, phone, email, hire_date, status, skills, assigned_project, attendance_rate)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertEmp.run('emp-1', 'EMP-001', 'Youssef Kaci', 'Chef de Chantier Senior', 'Opérations', 'CDI', '+213 550 12 34 04', 'chantier@revetement-industrie.dz', '2021-03-14', 'ACTIVE', 'Sablage Sa 2.5, Époxy, Contrôle DFT', 'CH-2026-014', 98);
  insertEmp.run('emp-2', 'EMP-002', 'Sofiane Meziane', 'Technicien Applicateur', 'Opérations', 'CDI', '+213 550 12 34 06', 'equipe@revetement-industrie.dz', '2022-09-01', 'ACTIVE', 'Résine autolissante, Ponçage diamant', 'CH-2026-014', 96);
  insertEmp.run('emp-3', 'EMP-003', 'Rami Taleb', 'Opérateur Sablage & Airless', 'Opérations', 'CDD', '+213 550 98 44 12', 'r.taleb@revetement-industrie.dz', '2024-05-10', 'ACTIVE', 'Sablage, Peinture industrielle', 'CH-2026-015', 94);
  insertEmp.run('emp-4', 'EMP-004', 'Salma Bouzid', 'Responsable Comptable', 'Finance', 'CDI', '+213 550 12 34 05', 'finance@revetement-industrie.dz', '2020-11-02', 'ACTIVE', 'Facturation HT/TVA/TTC, Trésorerie', null, 99);
  insertEmp.run('emp-5', 'EMP-005', 'Bilal Cherif', 'Conducteur Poids Lourd', 'Logistique', 'CDI', '+213 550 41 19 88', 'b.cherif@revetement-industrie.dz', '2023-02-15', 'ON_LEAVE', 'Transport matériel, CACES', 'CH-2026-015', 92);

  db.prepare(
    `INSERT INTO leave_requests (id, employee_id, leave_type, start_date, end_date, status, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run('lv-1', 'emp-5', 'ANNUAL', '2026-12-20', '2026-12-27', 'APPROVED', 'Congé annuel fin d’année');

  // Assets (Vehicles & Equipment)
  const insertAsset = db.prepare(
    `INSERT INTO assets (id, code, name, kind, category, condition_state, assigned_to, usage_hours_or_km, usage_unit, next_maintenance_date, insurance_expiry, total_cost_minor, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertAsset.run('ast-1', 'VEH-001', 'Renault Master Utilitaire L3H2', 'VEHICLE', 'Fourgon Chantier', 'GOOD', 'Youssef Kaci', 84210, 'km', '2027-01-18', '2027-06-30', 64000000, 'Révision 85 000 km à planifier.');
  insertAsset.run('ast-2', 'VEH-002', 'Isuzu NPR Plateau 6T', 'VEHICLE', 'Camion Transport', 'GOOD', 'Bilal Cherif', 112450, 'km', '2027-02-05', '2027-04-15', 92000000, 'Equipé hayon hydraulique pour palettes résine.');
  insertAsset.run('ast-3', 'EQP-011', 'Ponceuse Diamant Planétaire 650 mm', 'EQUIPMENT', 'Préparation Béton', 'EXCELLENT', 'Sofiane Meziane', 412, 'h', '2027-01-30', null, 18500000, 'Segmentations vérifiées avant Rouiba.');
  insertAsset.run('ast-4', 'EQP-014', 'Compresseur Sablage Atlas 7 bars', 'EQUIPMENT', 'Sablage', 'MAINTENANCE', 'Rami Taleb', 1295, 'h', '2026-12-28', null, 41200000, 'Remplacement filtre séparateur air/huile en cours.');

  db.prepare(
    `INSERT INTO maintenance_records (id, asset_id, service_date, kind, description, cost_minor, provider)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run('mnt-1', 'ast-4', '2026-12-18', 'PREVENTIVE', 'Vidange compresseur & inspection soupapes de sécurité', 14500000, 'Atelier AirPro Alger');

  // Documents & Archive
  const insertDoc = db.prepare(
    `INSERT INTO documents (id, title, category, file_name, mime_type, size_bytes, linked_type, linked_id, linked_label, version, uploaded_by, access_level, is_archived, is_trashed, preview_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
  );
  insertDoc.run('doc-1', 'Photo avancement Zone Centrale Rouiba', 'SITE_PHOTO', 'rouiba_epoxy_zone_centrale.jpg', 'image/jpeg', 2480000, 'PROJECT', 'prj-1', 'CH-2026-014', 1, 'Youssef Kaci', 'COMPANY', '/src/assets/images/site_epoxy_floor_1797956979166.jpg', now);
  insertDoc.run('doc-2', 'Photo sablage portiques Hall 4', 'SITE_PHOTO', 'annaba_sablage_sa25.jpg', 'image/jpeg', 2150000, 'PROJECT', 'prj-2', 'CH-2026-015', 1, 'Nadia Mansouri', 'COMPANY', '/src/assets/images/site_sandblasting_steel_1797956977912.jpg', now);
  insertDoc.run('doc-3', 'Vue protection polyuréthane cuves', 'SITE_PHOTO', 'agrosud_cuves_polyurethane.jpg', 'image/jpeg', 1980000, 'PROJECT', 'prj-3', 'CH-2026-016', 1, 'Nadia Mansouri', 'COMPANY', '/src/assets/images/site_industrial_painting_1797956978451.jpg', now);
  insertDoc.run('doc-4', 'Fiche sécurité — Procédure chantier (référence fabricant)', 'SAFETY', 'fds_reference_chantier_v2.pdf', 'application/pdf', 412000, 'GENERAL', null, 'Bibliothèque Qualité', 2, 'Amine Haddad', 'COMPANY', null, now);
  insertDoc.run('doc-5', 'Contrat cadre LogiPort 2026–2027', 'CONTRACT', 'contrat_logiport_2026.pdf', 'application/pdf', 895000, 'CUSTOMER', 'cus-1', 'LogiPort Méditerranée', 1, 'Karim Benali', 'MANAGEMENT', null, now);

  // Approvals
  const insertAppr = db.prepare(
    `INSERT INTO approvals (id, reference, kind, title, context, amount_minor, requested_by, status, linked_type, linked_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`
  );
  insertAppr.run('apr-1', 'VAL-2026-031', 'PURCHASE_ORDER', 'Validation commande Primaire Époxy-Zinc (20 bidons)', 'Approvisionnement nécessaire avant démarrage cuves AgroSud le 5 janvier.', 456960000, 'Nadia Mansouri', 'PURCHASE_ORDER', 'po-2', now);
  insertAppr.run('apr-2', 'VAL-2026-032', 'EXPENSE', 'Équipements de protection sablage Hall 4', 'Remplacement cartouches filtrantes et combinaisons opérateurs.', 38080000, 'Youssef Kaci', 'EXPENSE', 'exp-3', now);

  // Notifications
  const insertNotif = db.prepare(
    `INSERT INTO notifications (id, dedupe_key, recipient_role, title, summary, priority, is_read, is_archived, sensitive, linked_module, linked_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
  );
  insertNotif.run('ntf-1', 'APPROVAL:apr-1:ALL', 'MANAGER', 'Approbation requise : BC-2026-025', 'Commande ChimieTech Maghreb (4 569 600,00 DA TTC) en attente de décision.', 'HIGH', 1, 'approvals', 'apr-1', now);
  insertNotif.run('ntf-2', 'INVOICE_OVERDUE:inv-2:ALL', 'ACCOUNTANT', 'Facture échue : FAC-2026-038', 'MétalEst Constructions présente un retard de 12 jours.', 'URGENT', 1, 'finance', 'inv-2', now);
  insertNotif.run('ntf-3', 'TASK_BLOCKED:tsk-3:ALL', 'ALL', 'Tâche bloquée — Dépôt Annaba', 'Réception corindon en attente de confirmation transporteur.', 'MEDIUM', 0, 'planning', 'tsk-3', now);
  insertNotif.run('ntf-4', 'STOCK_LOW:prd-4:ALL', 'ALL', 'Alerte stock bas : Corindon Brun', '65 sacs disponibles (seuil minimum : 80 sacs).', 'HIGH', 0, 'stock', 'prd-4', now);

  // Notes (shared & private)
  const insertNote = db.prepare(
    `INSERT INTO notes (id, title, body, visibility, linked_type, linked_id, linked_label, image_url, author_id, author_name, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertNote.run('note-1', 'Observation humidité dalle B2', 'Prévoir un contrôle supplémentaire près du portail Nord avant fermeture du joint périphérique.', 'SHARED', 'PROJECT', 'prj-1', 'CH-2026-014', null, 'u-super', 'Youssef Kaci', now);
  insertNote.run('note-2', 'Point logistique livraison Annaba', 'Confirmer le créneau de déchargement avec le magasinier lundi à 08h00.', 'SHARED', 'PROJECT', 'prj-2', 'CH-2026-015', null, 'u-manager', 'Nadia Mansouri', now);

  // Initial Audit Event
  db.prepare(
    `INSERT INTO audit_events (id, actor_name, actor_role, action, entity_type, entity_id, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('aud-1', 'Système', 'SYSTEM', 'DATABASE_INIT', 'company', 'default', 'Initialisation de l’espace REVÊTEMENT INDUSTRIE et des cinq activités métier.', now);
}

export function logAudit(
  actorName: string,
  actorRole: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO audit_events (id, actor_name, actor_role, action, entity_type, entity_id, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(`aud-${crypto.randomUUID().slice(0, 8)}`, actorName, actorRole, action, entityType, entityId, summary, new Date().toISOString());
}

export function createNotification(params: {
  dedupeKey: string;
  recipientRole?: string;
  title: string;
  summary: string;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  sensitive?: boolean;
  linkedModule: string;
  linkedId?: string | null;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO notifications (id, dedupe_key, recipient_role, title, summary, priority, is_read, is_archived, sensitive, linked_module, linked_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
  ).run(
    `ntf-${crypto.randomUUID().slice(0, 8)}`,
    params.dedupeKey,
    params.recipientRole || 'ALL',
    params.title,
    params.summary,
    params.priority || 'MEDIUM',
    params.sensitive ? 1 : 0,
    params.linkedModule,
    params.linkedId || null,
    new Date().toISOString()
  );
}
