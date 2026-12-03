const prisma = require('../../lib/prisma');
const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');

const UPLOADS_DIR = path.join(__dirname, '../../../uploads');

// Prisma model name → MySQL table name (PascalCase)
const TABLE_MAP = [
  ['role',                'Role'],
  ['module',              'Module'],
  ['companySettings',     'CompanySettings'],
  ['permission',          'Permission'],
  ['user',                'User'],
  ['rolePermission',      'RolePermission'],
  ['customer',            'Customer'],
  ['broker',              'Broker'],
  ['project',             'Project'],
  ['purchase',            'Purchase'],
  ['inventory',           'Inventory'],
  ['sale',                'Sale'],
  ['saleBooking',         'SaleBooking'],
  ['installment',         'Installment'],
  ['installmentPartial',  'installment_partials'],
  ['purchaseInstallment', 'PurchaseInstallment'],
  ['purchaseInstallmentPartial', 'purchase_installment_partials'],
  ['instalmentMode',      'instalment_modes'],
  ['saleCharge',          'sale_charges'],
  ['purchaseCharge',      'purchase_charges'],
  ['purchaseLayout',      'PurchaseLayout'],
  ['document',            'Document'],
  ['note',                'Note'],
  ['passwordResetToken',  'PasswordResetToken'],
  ['auditLog',            'AuditLog'],
];

// Tables and columns that actually exist in the connected database (names lower-cased; MySQL on Windows
// lower-cases table names). Lets backup/restore work when the database is a version behind or ahead.
async function getSchema(client) {
  const rows = await client.$queryRawUnsafe(
    'SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()');
  const schema = new Map();
  for (const { t, c } of rows) {
    const key = String(t).toLowerCase();
    if (!schema.has(key)) schema.set(key, new Set());
    schema.get(key).add(String(c).toLowerCase());
  }
  return schema;
}

// Raw SQL results contain BigInt (IDs) and Buffer (BIT/TINYINT booleans).
// Convert them so JSON.stringify works correctly.
function cleanExportRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined)  out[k] = null;
    else if (typeof v === 'bigint')     out[k] = Number(v);
    else if (Buffer.isBuffer(v))        out[k] = v[0] === 1; // BIT(1) → boolean
    else                                out[k] = v;
  }
  return out;
}

// JSON strings that look like ISO dates need to become Date objects for MySQL.
function cleanRestoreRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined) { out[k] = null; }
    else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(v)) {
      out[k] = new Date(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

// Builds the full backup object (all tables + company logo). Used by the download and by automatic email backups.
async function buildBackup() {
  const backup = {
    version:     '1.0',
    app:         'AMS',
    exported_at: new Date().toISOString(),
    tables:      {},
  };

  // Raw SQL bypasses Prisma enum validation — handles stale enum values (e.g. action='')
  const schema = await getSchema(prisma);
  for (const [key, tableName] of TABLE_MAP) {
    if (!schema.has(tableName.toLowerCase())) continue; // table not in this database yet — leave it out
    const rows = await prisma.$queryRawUnsafe(`SELECT * FROM \`${tableName}\``);
    backup.tables[key] = rows.map(cleanExportRow);
  }

  // ── Include logo file if one is set ────────────────────────────────────────
  backup.files = {};
  const settings = backup.tables.companySettings?.[0];
  if (settings?.company_logo) {
    // company_logo is stored as "/uploads/logos/logo-xxx.ext"
    const logoAbs = path.join(__dirname, '../../../', settings.company_logo);
    if (fs.existsSync(logoAbs)) {
      const ext = path.extname(settings.company_logo).slice(1).toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
      backup.files.logo = {
        relativePath: settings.company_logo, // e.g. /uploads/logos/logo-123.jpg
        mimetype:     mime,
        data:         fs.readFileSync(logoAbs).toString('base64'),
      };
    }
  }
  return backup;
}

async function exportBackup(req, res) {
  const backup = await buildBackup();
  const filename = `ams-backup-${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'application/json');
  res.send(JSON.stringify(backup, null, 2));
}

async function restoreBackup(req, res) {
  if (!req.file) return res.status(400).json({ message: 'No backup file uploaded' });

  let backup;
  try {
    // Emailed backups are gzip-compressed (.json.gz); downloaded ones are plain .json
    const buf = req.file.buffer;
    const raw = buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf) : buf;
    backup = JSON.parse(raw.toString('utf8'));
  } catch {
    return res.status(400).json({ message: 'Invalid backup file — could not read it' });
  }

  if (!backup.tables || backup.app !== 'AMS') {
    return res.status(400).json({ message: 'Invalid backup file — wrong format or app mismatch' });
  }

  const skippedTables = [], skippedColumns = new Set();
  try {
    // $transaction pins all operations to a SINGLE MySQL connection.
    // This is critical: SET FOREIGN_KEY_CHECKS and SET sql_mode are session-level
    // variables. Without a transaction, Prisma's connection pool can route each
    // statement to a different connection where those settings were never applied —
    // DELETEs clear the data, INSERTs fail halfway, DB ends up mostly empty.
    await prisma.$transaction(async (tx) => {

      // Keep everything on this one connection
      await tx.$executeRaw`SET FOREIGN_KEY_CHECKS = 0`;
      // Allow stale enum values (e.g. Permission.action='') to be reinserted as-is
      await tx.$executeRaw`SET sql_mode = ''`;

      // Only tables present in the file are replaced, so restoring an older backup (made before a table
      // existed, e.g. notes) leaves that table's current data alone instead of emptying it.
      // Tables or columns this database doesn't have (it's on an older version) are skipped and reported.
      const schema = await getSchema(tx);
      const included = TABLE_MAP.filter(([key, tableName]) => {
        if (!Array.isArray(backup.tables[key])) return false;
        if (schema.has(tableName.toLowerCase())) return true;
        if (backup.tables[key].length) skippedTables.push(`${tableName} (${backup.tables[key].length} rows)`);
        return false;
      });

      // ── 1. Clear the included tables in reverse FK order ──────────────────
      for (const [, tableName] of [...included].reverse()) {
        await tx.$executeRawUnsafe(`DELETE FROM \`${tableName}\``);
      }

      // ── 2. Reinsert from backup in forward FK order ───────────────────────
      for (const [key, tableName] of included) {
        const rows = backup.tables[key];
        if (!rows || rows.length === 0) continue;

        const knownCols = schema.get(tableName.toLowerCase());
        for (const row of rows) {
          const clean        = cleanRestoreRow(row);
          for (const k of Object.keys(clean)) {
            if (!knownCols.has(k.toLowerCase())) { delete clean[k]; skippedColumns.add(`${tableName}.${k}`); }
          }
          const cols         = Object.keys(clean).map(c => `\`${c}\``).join(', ');
          const vals         = Object.values(clean);
          const placeholders = vals.map(() => '?').join(', ');
          await tx.$executeRawUnsafe(
            `INSERT INTO \`${tableName}\` (${cols}) VALUES (${placeholders})`,
            ...vals,
          );
        }
      }

      // Restore session variables before this connection returns to the pool
      await tx.$executeRaw`SET FOREIGN_KEY_CHECKS = 1`;
      await tx.$executeRaw`SET sql_mode = DEFAULT`;

    }, { timeout: 120000 }); // 2-minute cap for large databases

    // ── Restore logo file if included in backup ─────────────────────────────
    if (backup.files?.logo) {
      try {
        const { relativePath, data } = backup.files.logo;
        // relativePath is like /uploads/logos/logo-123.jpg
        const dest = path.join(__dirname, '../../../', relativePath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.from(data, 'base64'));
      } catch (logoErr) {
        console.warn('Logo restore warning:', logoErr.message);
        // Non-fatal — DB is restored even if logo write fails
      }
    }

    const counts = {};
    for (const [key, rows] of Object.entries(backup.tables)) {
      counts[key] = rows?.length ?? 0;
    }

    // The current user's session was wiped and re-created from backup.
    // Tell the frontend to clear the token and redirect to login.
    const skipped = [...skippedTables, ...skippedColumns];
    if (skipped.length) console.warn('[Restore] skipped (not in this database):', skipped.join(', '));
    res.json({ message: 'Backup restored successfully', counts, requireRelogin: true, skipped });

  } catch (err) {
    console.error('Restore failed:', err);
    // If the transaction threw, Prisma automatically rolled back — the original
    // data is intact. The connection is returned to the pool; the ROLLBACK
    // also resets FOREIGN_KEY_CHECKS and sql_mode on that connection.
    res.status(500).json({ message: 'Restore failed: ' + err.message });
  }
}

module.exports = { exportBackup, restoreBackup, buildBackup };
