import mysql from 'mysql2/promise';
import { getPool } from './mysql.js';
import * as mg from './mongo.js';
import { locate } from './migrator.js';

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function timeIt(fn, reps = 5) {
  await fn();
  const times = [];
  for (let i = 0; i < reps; i++) {
    const s = process.hrtime.bigint();
    await fn();
    times.push(Number(process.hrtime.bigint() - s) / 1e6);
  }
  return median(times);
}

const connectMongo = () => mg.connect().catch((e) => { throw httpError(400, mg.friendlyError(e)); });

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

export async function runBenchmarks() {
  const pool = await getPool();
  await connectMongo();
  const results = [];

  const [idRows] = await pool.query('SELECT id FROM clientes ORDER BY RAND() LIMIT 25');
  if (!idRows.length) throw httpError(400, 'A tabela "clientes" está vazia. Crie e popule o banco MySQL primeiro.');
  const ids = idRows.map((r) => r.id);
  const sqlMs = await timeIt(async () => {
    for (const id of ids) {
      await pool.query(
        'SELECT c.id, c.nome, e.id AS entrega_id, e.status, e.endereco, cp.id AS comprovante_id, cp.tipo FROM clientes c LEFT JOIN entregas e ON e.cliente_id = c.id LEFT JOIN comprovantes cp ON cp.entrega_id = e.id WHERE c.id = ?',
        [id],
      );
      await pool.query('SELECT id, tipo, resumo FROM mensagens_clientes WHERE cliente_id = ?', [id]);
    }
  }, 3);
  const sample = await mg.findById('clientes', ids[0]);
  const perfil = {
    titulo: 'Perfil completo do cliente (entregas + comprovantes + mensagens)',
    detalhe: `${ids.length} clientes sorteados; tempo médio por perfil.`,
    sql: { ms: sqlMs / ids.length, nota: '2 consultas, com 2 JOINs' },
  };
  if (Array.isArray(sample?.entregas)) {
    const mongoMs = await timeIt(async () => {
      for (const id of ids) await mg.findById('clientes', id);
    }, 3);
    perfil.mongo = { ms: mongoMs / ids.length, nota: '1 leitura de documento (tudo embutido)' };
  } else {
    perfil.mongo = { indisponivel: true, nota: 'As entregas não estão embutidas em "clientes". Rode a migração com embutimento para comparar.' };
  }
  results.push(perfil);

  const sqlQuery = 'SELECT status, COUNT(*) AS total FROM entregas GROUP BY status ORDER BY status';
  const sqlAgg = await timeIt(() => pool.query(sqlQuery), 5);
  const [sqlRows] = await pool.query(sqlQuery);
  const agg = {
    titulo: 'Agregação: entregas por status',
    detalhe: 'Mesma pergunta, nas duas bases.',
    sql: { ms: sqlAgg, nota: 'GROUP BY', amostra: sqlRows },
  };
  const loc = locate('entregas');
  if (loc) {
    const pathStr = loc.path.join('.');
    const pipeline = [];
    let prefix = '';
    for (const k of loc.path) {
      prefix = prefix ? `${prefix}.${k}` : k;
      pipeline.push({ $unwind: `$${prefix}` });
    }
    const field = pathStr ? `$${pathStr}.status` : '$status';
    pipeline.push({ $group: { _id: field, total: { $sum: 1 } } }, { $sort: { _id: 1 } });
    const mongoAgg = await timeIt(() => mg.aggregate(loc.collection, pipeline), 5);
    const rows = await mg.aggregate(loc.collection, pipeline);
    agg.mongo = {
      ms: mongoAgg,
      nota: loc.mode === 'collection' ? '$group na coleção "entregas"' : `$unwind + $group em "${loc.collection}.${pathStr}"`,
      amostra: rows.map((r) => ({ status: r._id, total: r.total })),
    };
  } else {
    agg.mongo = { indisponivel: true, nota: 'Rode a migração primeiro.' };
  }
  results.push(agg);
  return results;
}

export async function runFlex({ veiculo_id, campos }) {
  const id = Number(veiculo_id);
  if (!Number.isInteger(id) || id < 1) throw httpError(400, 'Informe um ID de veículo válido.');
  if (!campos || typeof campos !== 'object' || Array.isArray(campos)) throw httpError(400, 'Os campos precisam ser um objeto JSON.');
  const doc = { ...campos, registrado_em: new Date() };
  const out = { mongo: null, mysql: null };

  const loc = locate('leituras_sensores');
  try {
    await mg.connect();
    if (!loc) throw new Error('Rode a migração antes de testar o MongoDB.');
    if (loc.mode === 'embed') {
      const r = await mg.pushToArray(loc.collection, id, loc.path.join('.'), doc);
      if (!r.matchedCount) throw new Error(`Veículo ${id} não existe na coleção "${loc.collection}".`);
      out.mongo = { ok: true, message: `Inserido em ${loc.collection}.${loc.path.join('.')} do veículo ${id}, sem alterar nenhum esquema.` };
    } else {
      await mg.insertOne('leituras_sensores', { veiculo_id: id, ...doc });
      out.mongo = { ok: true, message: 'Inserido na coleção "leituras_sensores", sem alterar nenhum esquema.' };
    }
  } catch (e) {
    out.mongo = { ok: false, message: e.message };
  }

  const pool = await getPool();
  try {
    const [colRows] = await pool.query(
      'SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
      ['leituras_sensores'],
    );
    const known = new Set(colRows.map((r) => r.c));
    if (!known.has('atributos')) {
      throw new Error('A tabela não tem a coluna JSON "atributos" (banco criado numa versão anterior). Use "Criar banco e popular" na aba MySQL para recriá-la.');
    }
    const reservadas = new Set(['id', 'veiculo_id', 'atributos']);
    const fixos = {};
    const extras = {};
    for (const [k, v] of Object.entries(campos)) {
      if (known.has(k) && !reservadas.has(k)) fixos[k] = typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
      else extras[k] = v;
    }
    const nomes = ['veiculo_id', ...Object.keys(fixos), 'atributos'];
    const valores = [id, ...Object.values(fixos), Object.keys(extras).length ? JSON.stringify(extras) : null];
    await pool.query(`INSERT INTO leituras_sensores (${nomes.map((c) => mysql.escapeId(c)).join(', ')}) VALUES (?)`, [valores]);
    const ex = Object.keys(extras);
    out.mysql = {
      ok: true,
      message: ex.length
        ? `Inserido. Campos novos (${ex.join(', ')}) guardados na coluna JSON "atributos", sem ALTER TABLE.`
        : 'Inserido. Todos os campos já eram colunas.',
    };
  } catch (e) {
    out.mysql = { ok: false, message: e.sqlMessage || e.message };
  }
  return out;
}
