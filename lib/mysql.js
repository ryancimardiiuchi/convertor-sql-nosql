import mysql from 'mysql2/promise';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from './config.js';
import { seedDatabase } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let pool = null;
let poolKey = '';

const baseOpts = (c) => ({
  host: c.host,
  port: Number(c.port) || 3306,
  user: c.user,
  password: c.password,
  charset: 'utf8mb4',
  timezone: 'Z',
  decimalNumbers: true,
  connectTimeout: 5000,
});

export function friendlyError(e) {
  const c = getConfig().mysql;
  if (e.code === 'ECONNREFUSED' || e.code === 'ETIMEDOUT' || e.code === 'ENOTFOUND') {
    return `Não foi possível conectar em ${c.host}:${c.port}. O MySQL está ligado?`;
  }
  if (e.code === 'ER_ACCESS_DENIED_ERROR') return 'Usuário ou senha do MySQL incorretos.';
  return e.message;
}

export async function getPool() {
  const c = getConfig().mysql;
  const key = JSON.stringify(c);
  if (pool && key === poolKey) return pool;
  if (pool) await pool.end().catch(() => {});
  pool = mysql.createPool({ ...baseOpts(c), database: c.database, waitForConnections: true, connectionLimit: 8 });
  poolKey = key;
  return pool;
}

async function resetPool() {
  if (pool) await pool.end().catch(() => {});
  pool = null;
  poolKey = '';
}

const adminConn = (c = getConfig().mysql, multi = false) =>
  mysql.createConnection({ ...baseOpts(c), multipleStatements: multi });

export async function testConnection(c = getConfig().mysql) {
  let conn;
  try {
    conn = await adminConn(c);
    const [[v]] = await conn.query('SELECT VERSION() AS v');
    const [dbs] = await conn.query('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [c.database]);
    const dbExists = dbs.length > 0;
    return {
      ok: true,
      version: v.v,
      dbExists,
      message: `Conectado (${v.v})` + (dbExists ? '' : ` — o banco "${c.database}" ainda não existe e será criado`),
    };
  } catch (e) {
    return { ok: false, message: friendlyError(e) };
  } finally {
    await conn?.end().catch(() => {});
  }
}

export async function introspect() {
  const p = await getPool();
  const db = getConfig().mysql.database;
  const [tabs] = await p.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
    [db],
  );
  const [cols] = await p.query(
    'SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col, COLUMN_TYPE AS ctype, IS_NULLABLE AS nullable, COLUMN_KEY AS ckey FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION',
    [db],
  );
  const [fkRows] = await p.query(
    'SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col, CONSTRAINT_NAME AS cname, REFERENCED_TABLE_NAME AS reftbl, REFERENCED_COLUMN_NAME AS refcol FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION',
    [db],
  );

  const tables = {};
  for (const { name } of tabs) tables[name] = { name, columns: [], pk: null, fks: [], rows: 0 };
  const pkCount = {};
  for (const c of cols) {
    const t = tables[c.tbl];
    if (!t) continue;
    t.columns.push({ name: c.col, type: c.ctype, nullable: c.nullable === 'YES' });
    if (c.ckey === 'PRI') {
      pkCount[c.tbl] = (pkCount[c.tbl] || 0) + 1;
      t.pk = c.col;
    }
  }
  for (const [name, n] of Object.entries(pkCount)) if (n > 1) tables[name].pk = null;

  const byConstraint = {};
  for (const f of fkRows) (byConstraint[`${f.tbl}::${f.cname}`] ||= []).push(f);
  for (const group of Object.values(byConstraint)) {
    if (group.length !== 1) continue;
    const f = group[0];
    const t = tables[f.tbl];
    if (!t) continue;
    const colInfo = t.columns.find((c) => c.name === f.col);
    t.fks.push({ column: f.col, refTable: f.reftbl, refColumn: f.refcol, nullable: Boolean(colInfo?.nullable) });
  }

  for (const t of Object.values(tables)) {
    const [[r]] = await p.query('SELECT COUNT(*) AS n FROM ??', [t.name]);
    t.rows = Number(r.n);
  }
  return { database: db, tables };
}

export async function status() {
  const t = await testConnection();
  if (!t.ok || !t.dbExists) return { ...t, tables: [] };
  const schema = await introspect();
  return { ...t, tables: Object.values(schema.tables).map((x) => ({ name: x.name, rows: x.rows })) };
}

export async function setupDatabase(preset) {
  const c = getConfig().mysql;
  const conn = await adminConn(c, true);
  try {
    const db = mysql.escapeId(c.database);
    await conn.query(`CREATE DATABASE IF NOT EXISTS ${db} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE ${db}`);
    await conn.query(fs.readFileSync(path.join(__dirname, '..', 'sql', 'schema.sql'), 'utf8'));
  } finally {
    await conn.end().catch(() => {});
  }
  await resetPool();
  const p = await getPool();
  return seedDatabase(p, preset);
}

export async function browseRows(table, limit = 20, offset = 0) {
  const schema = await introspect();
  if (!schema.tables[table]) {
    const err = new Error(`Tabela desconhecida: ${table}`);
    err.status = 400;
    throw err;
  }
  const p = await getPool();
  const [rows] = await p.query('SELECT * FROM ?? LIMIT ? OFFSET ?', [table, Number(limit), Number(offset)]);
  const t = schema.tables[table];
  return { table, total: t.rows, columns: t.columns, fks: t.fks, pk: t.pk, rows };
}
