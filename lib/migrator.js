import fs from 'node:fs';
import path from 'node:path';
import { getPool } from './mysql.js';
import * as mg from './mongo.js';
import { transformRow } from './transformers.js';
import { DATA_DIR } from './config.js';

const BATCH = 1000;
const LAST_PLAN_FILE = path.join(DATA_DIR, 'last-plan.json');

let job = { status: 'idle', progress: 0, log: [], result: null };

export const getJob = () => ({ ...job, log: job.log.slice(-500) });

export function readLastPlan() {
  try {
    return JSON.parse(fs.readFileSync(LAST_PLAN_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export function locate(table) {
  const p = readLastPlan();
  const e = p?.find((t) => t.name === table);
  return e ? { collection: e.collection, path: e.path, mode: e.mode } : null;
}

export function startMigration({ plan, clear = true }) {
  if (job.status === 'running') {
    const err = new Error('Já existe uma migração em andamento.');
    err.status = 409;
    throw err;
  }
  job = {
    id: Date.now(),
    status: 'running',
    startedAt: Date.now(),
    finishedAt: null,
    progress: 0,
    processed: 0,
    log: [],
    result: null,
  };
  const current = job;
  run(current, plan, clear)
    .then((result) => {
      current.result = result;
      current.status = 'done';
      current.progress = 100;
      current.finishedAt = Date.now();
    })
    .catch((e) => {
      log(current, `ERRO: ${e.message}`);
      current.status = 'error';
      current.error = e.message;
      current.finishedAt = Date.now();
    });
  return current.id;
}

function log(j, msg) {
  j.log.push(`${new Date().toLocaleTimeString('pt-BR')}  ${msg}`);
}

async function run(j, plan, clear) {
  const t0 = Date.now();
  const pool = await getPool();
  await mg.connect();

  const byName = Object.fromEntries(plan.map((t) => [t.name, t]));
  const collections = plan.filter((t) => t.mode === 'collection');
  const children = {};
  for (const t of plan) if (t.mode === 'embed') (children[t.parent] ||= []).push(t);
  const total = plan.reduce((s, t) => s + t.rows, 0) || 1;
  const bump = (n) => {
    j.processed += n;
    j.progress = Math.min(99, Math.round((j.processed / total) * 100));
  };

  log(j, `Plano: ${collections.length} coleção(ões) de destino, ${plan.length - collections.length} tabela(s) embutida(s).`);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LAST_PLAN_FILE, JSON.stringify(plan, null, 2));

  if (clear) {
    await mg.dropCollections(collections.map((c) => c.name));
    log(j, 'Coleções de destino limpas.');
  }

  async function attach(parentName, rows) {
    const kids = children[parentName] || [];
    if (!kids.length || !rows.length) return;
    const parentPk = byName[parentName].pk;
    const ids = rows.map((r) => r[parentPk]);
    for (const k of kids) {
      const [kr] = await pool.query('SELECT * FROM ?? WHERE ?? IN (?) ORDER BY ??', [k.name, k.fkColumn, ids, k.pk || k.fkColumn]);
      bump(kr.length);
      await attach(k.name, kr);
      const groups = new Map();
      for (const r of kr) {
        const owner = r[k.fkColumn];
        delete r[k.fkColumn];
        const item = transformRow(k.name, r);
        if (!groups.has(owner)) groups.set(owner, []);
        groups.get(owner).push(item);
      }
      for (const p of rows) p[k.name] = groups.get(p[parentPk]) || [];
    }
  }

  for (const t of collections) {
    const start = Date.now();
    log(j, `Migrando "${t.name}" (${t.rows} linhas)…`);
    let last = null;
    let offset = 0;
    let written = 0;
    for (;;) {
      let rows;
      if (t.pk) {
        [rows] = last === null
          ? await pool.query('SELECT * FROM ?? ORDER BY ?? LIMIT ?', [t.name, t.pk, BATCH])
          : await pool.query('SELECT * FROM ?? WHERE ?? > ? ORDER BY ?? LIMIT ?', [t.name, t.pk, last, t.pk, BATCH]);
      } else {
        [rows] = await pool.query('SELECT * FROM ?? LIMIT ? OFFSET ?', [t.name, BATCH, offset]);
      }
      if (!rows.length) break;
      bump(rows.length);
      await attach(t.name, rows);
      if (t.pk) last = rows[rows.length - 1][t.pk];
      offset += rows.length;

      const docs = rows.map((row) => {
        const r = transformRow(t.name, row);
        if (!t.pk) return r;
        const { [t.pk]: id, ...rest } = r;
        return { _id: id, ...rest };
      });
      await mg.writeDocs(t.name, docs);
      written += docs.length;
      if (rows.length < BATCH) break;
    }
    const kids = (children[t.name] || []).map((k) => k.name);
    log(j, `  ✓ ${written} documento(s) em "${t.name}"` + (kids.length ? ` com ${kids.join(', ')} embutido(s)` : '') + ` — ${((Date.now() - start) / 1000).toFixed(1)}s`);
  }

  log(j, 'Validando contagens entre MySQL e MongoDB…');
  const validation = [];
  for (const t of plan) {
    const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM ??', [t.name]);
    const sql = Number(r.n);
    const mongo = t.mode === 'collection' ? await mg.countDocs(t.name) : await mg.countNested(t.collection, t.path);
    validation.push({
      table: t.name,
      destino: t.mode === 'collection' ? t.name : `${t.collection}.${t.path.join('.')}`,
      mode: t.mode,
      sql,
      mongo,
      ok: sql === mongo,
    });
  }
  const bad = validation.filter((v) => !v.ok);
  log(j, bad.length ? `⚠ ${bad.length} tabela(s) com contagem diferente (linhas com FK nula não são embutidas).` : '✓ Todas as contagens batem.');
  const durationMs = Date.now() - t0;
  log(j, `Concluído em ${(durationMs / 1000).toFixed(1)}s.`);
  return { durationMs, validation };
}
