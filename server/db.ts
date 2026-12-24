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
  ensureColumn(db, 'stock_movements', 'unit_cost_minor', 'INTEGER');
  ensureColumn(db, 'notifications', 'category', "TEXT NOT NULL DEFAULT 'GENERAL'");
  ensureColumn(db, 'notifications', 'rule_key', 'TEXT');
  ensureColumn(db, 'notifications', 'event_key', 'TEXT');
  ensureColumn(db, 'notifications', 'interval_days', 'INTEGER');
  ensureColumn(db, 'notifications', 'due_date', 'TEXT');
  ensureColumn(db, 'notifications', 'snoozed_until', 'TEXT');
  ensureColumn(db, 'notifications', 'completed_at', 'TEXT');
  ensureColumn(db, 'employees', 'version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'employees', 'updated_at', 'TEXT');
  ensureColumn(db, 'employees', 'client_record_id', 'TEXT');
  ensureColumn(db, 'tasks', 'version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'projects', 'version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'calendar_events', 'version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'calendar_events', 'updated_at', 'TEXT');
  ensureColumn(db, 'notes', 'version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'sync_operations', 'device_id', 'TEXT');
  ensureColumn(db, 'sync_operations', 'operation_version', 'INTEGER NOT NULL DEFAULT 1');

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

    CREATE TABLE IF NOT EXISTS user_notification_preferences (
      user_id TEXT PRIMARY KEY,
      desktop_enabled INTEGER NOT NULL DEFAULT 1,
      mobile_enabled INTEGER NOT NULL DEFAULT 1,
      min_priority TEXT NOT NULL DEFAULT 'LOW',
      quiet_hours_enabled INTEGER NOT NULL DEFAULT 0,
      quiet_start_hour INTEGER NOT NULL DEFAULT 22,
      quiet_end_hour INTEGER NOT NULL DEFAULT 7,
      categories_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notification_deliveries (
      id TEXT PRIMARY KEY,
      notification_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      channel TEXT NOT NULL CHECK (channel IN ('IN_APP','WINDOWS_DESKTOP','ANDROID_PUSH')),
      status TEXT NOT NULL CHECK (status IN ('DELIVERED','SKIPPED','PERMISSION_DENIED','ERROR')),
      detail TEXT NOT NULL DEFAULT '',
      attempted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monitor_runs (
      id TEXT PRIMARY KEY,
      trigger_source TEXT NOT NULL CHECK (trigger_source IN ('boot','interval','manual','catchup')),
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL,
      scanned_count INTEGER NOT NULL DEFAULT 0,
      inserted_count INTEGER NOT NULL DEFAULT 0,
      skipped_duplicates INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      gap_minutes INTEGER
    );

    CREATE TABLE IF NOT EXISTS sync_conflicts (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      record_label TEXT NOT NULL,
      user_id TEXT NOT NULL,
      device_id TEXT,
      idempotency_key TEXT,
      base_json TEXT,
      local_json TEXT NOT NULL,
      server_json TEXT NOT NULL,
      conflicting_fields_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL CHECK (status IN ('OPEN','RESOLVED_LOCAL','RESOLVED_SERVER','RESOLVED_MERGED')) DEFAULT 'OPEN',
      resolution_note TEXT,
      resolved_by TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    -- Targeted secondary indexes (additive, idempotent; avoids redundant PK/UNIQUE indexes)
    CREATE INDEX IF NOT EXISTS idx_sessions_user_last_active ON sessions(user_id, last_active_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
    CREATE INDEX IF NOT EXISTS idx_projects_manager_id ON projects(manager_id);
    CREATE INDEX IF NOT EXISTS idx_project_phases_project_seq ON project_phases(project_id, sequence_order);
    CREATE INDEX IF NOT EXISTS idx_work_logs_project_id ON work_logs(project_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee_status_due ON tasks(assignee_id, status, due_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_project_id ON invoices(project_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_status_due ON invoices(status, due_date);
    CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON payments(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_product_created ON stock_movements(product_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_documents_trashed_access ON documents(is_trashed, access_level);
    CREATE INDEX IF NOT EXISTS idx_documents_linked ON documents(linked_type, linked_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_read_created ON notifications(is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_category ON notifications(category, is_archived, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notification_deliveries_attempted ON notification_deliveries(attempted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_monitor_runs_finished ON monitor_runs(finished_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_events_entity ON audit_events(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_sync_conflicts_status_created ON sync_conflicts(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_employees_client_record_id ON employees(client_record_id);
  `);

  ensureColumn(db, 'notification_rules', 'intervals_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'notification_rules', 'overdue_enabled', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'notification_rules', 'category', "TEXT NOT NULL DEFAULT 'DEADLINE'");
  ensureColumn(db, 'user_notification_preferences', 'sound_enabled', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'user_notification_preferences', 'repeat_overdue_enabled', 'INTEGER NOT NULL DEFAULT 1');
}

function seedUpgradeDefaults(db: DatabaseSync): void {
  // Application-level monitoring defaults only; never seed company or demo records.
  const defaults: Array<[string, string, string, number, string, number, string, number[]]> = [
    ['ASSET_MAINTENANCE', 'Maintenance véhicules & matériel', 'Alerte avant l’échéance de révision ou d’entretien planifié.', 30, 'HIGH', 24, 'DEADLINE', [30, 15, 7, 3, 0]],
    ['ASSET_INSPECTION', 'Contrôle technique', 'Alerte avant expiration du contrôle technique réglementaire.', 30, 'HIGH', 24, 'DEADLINE', [30, 15, 7, 3, 0]],
    ['ASSET_INSURANCE', 'Expiration assurances', 'Alerte de renouvellement des polices d’assurance flotte et matériel.', 45, 'HIGH', 168, 'DEADLINE', [45, 30, 15, 7, 3, 0]],
    ['CONTRACT_EXPIRY', 'Échéance des contrats & accords', 'Surveille la date de fin et le délai de préavis de renouvellement.', 30, 'HIGH', 168, 'DEADLINE', [30, 15, 7, 3, 0]],
    ['EMPLOYEE_CONTRACT_EXPIRY', 'Fin de contrat collaborateurs (CDD/Mission)', 'Prévient les responsables RH avant l’échéance d’un CDD ou mission.', 30, 'HIGH', 168, 'HR', [30, 15, 7, 3, 0]],
    ['DOCUMENT_EXPIRY', 'Renouvellement de documents', 'Alerte sur les certificats, attestations et fiches avec date d’expiration.', 30, 'MEDIUM', 168, 'DEADLINE', [30, 15, 7, 3, 0]],
    ['STOCK_LOW', 'Stock minimum atteint', 'Signale tout article dont la quantité disponible atteint le seuil minimum.', 0, 'HIGH', 24, 'STOCK', [0]],
    ['STOCK_OUT', 'Rupture de stock critique', 'Signale immédiatement tout produit ou matériau épuisé (quantité ≤ 0).', 0, 'URGENT', 12, 'STOCK', [0]],
    ['INVOICE_DUE', 'Échéances & factures impayées', 'Rappelle les factures arrivant à échéance ou en retard de paiement.', 15, 'URGENT', 24, 'FINANCE', [15, 7, 3, 0]],
    ['TASK_OVERDUE', 'Tâches en retard ou imminentes', 'Suit les échéances opérationnelles des tâches non terminées.', 3, 'MEDIUM', 24, 'DEADLINE', [3, 1, 0]],
    ['PROJECT_DEADLINE', 'Échéances de chantiers', 'Alerte avant et après la date de livraison prévue d’un chantier actif.', 15, 'HIGH', 24, 'DEADLINE', [15, 7, 3, 0]],
    ['CALENDAR_EVENT', 'Rendez-vous & agenda', 'Rappelle les réunions, visites techniques et événements planifiés.', 1, 'MEDIUM', 12, 'DEADLINE', [1, 0]],
    ['LEAVE_REQUEST_PENDING', 'Demandes de congé en attente', 'Rappelle aux responsables les demandes de congé à arbitrer avant départ.', 7, 'MEDIUM', 24, 'HR', [7, 3, 0]],
  ];

  const insRule = db.prepare(
    `INSERT OR IGNORE INTO notification_rules (rule_key, label, description, days_ahead, priority, enabled, repeat_interval_hours, category, intervals_json, overdue_enabled)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 1)`
  );
  const backfillIntervals = db.prepare(
    `UPDATE notification_rules
     SET category = ?, intervals_json = ?
     WHERE rule_key = ? AND (intervals_json IS NULL OR intervals_json = '' OR intervals_json = '[]')`
  );
  for (const [key, label, desc, daysAhead, priority, repeatHours, category, intervals] of defaults) {
    const intervalsJson = JSON.stringify(intervals);
    insRule.run(key, label, desc, daysAhead, priority, repeatHours, category, intervalsJson);
    backfillIntervals.run(category, intervalsJson, key);
  }
}

function seedIfEmpty(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM company_settings').get() as { cnt: number };
  if (Number(existing.cnt) > 0) return;

  // Neutral preferences only. The owner enters the actual company identity during setup.
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO company_settings (id, company_name, legal_form, tax_id, address, phone, email, currency, default_tva_bps, default_language, offline_note_drafts, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('default', '', '', '', '', '', '', 'DZD', 1900, 'fr', 1, now);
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
  category?: string;
  ruleKey?: string | null;
  eventKey?: string | null;
  intervalDays?: number | null;
  dueDate?: string | null;
  sensitive?: boolean;
  linkedModule: string;
  linkedId?: string | null;
}): boolean {
  const db = getDb();
  const result = db.prepare(
    `INSERT OR IGNORE INTO notifications (
       id, dedupe_key, recipient_role, title, summary, priority, category, rule_key, event_key, interval_days, due_date,
       is_read, is_archived, sensitive, linked_module, linked_id, created_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
  ).run(
    `ntf-${crypto.randomUUID().slice(0, 8)}`,
    params.dedupeKey,
    params.recipientRole || 'ALL',
    params.title,
    params.summary,
    params.priority || 'MEDIUM',
    params.category || 'GENERAL',
    params.ruleKey || null,
    params.eventKey || null,
    params.intervalDays ?? null,
    params.dueDate || null,
    params.sensitive ? 1 : 0,
    params.linkedModule,
    params.linkedId || null,
    new Date().toISOString()
  );
  return Number(result.changes ?? 0) > 0;
}
