import express from 'express';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as cfg from './lib/config.js';
import * as sql from './lib/mysql.js';
import * as mongo from './lib/mongo.js';
import { PRESETS } from './lib/seed.js';
import { buildPlan } from './lib/planner.js';
import { startMigration, getJob } from './lib/migrator.js';
import { runBenchmarks, runFlex } from './lib/demo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    const message = e.status ? e.message : sql.friendlyError(e);
    res.status(e.status || 500).json({ error: message });
  });

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

const connectMongo = () => mongo.connect().catch((e) => { throw badRequest(mongo.friendlyError(e)); });

app.get('/api/config', wrap(async (_req, res) => res.json(cfg.getPublicConfig())));

app.post('/api/config', wrap(async (req, res) => {
  cfg.saveConfig(req.body);
  res.json(cfg.getPublicConfig());
}));

app.post('/api/test', wrap(async (req, res) => {
  const merged = cfg.mergeIncoming(req.body);
  const [my, mo] = await Promise.all([sql.testConnection(merged.mysql), mongo.testConnection(merged.mongo)]);
  res.json({ mysql: my, mongo: mo });
}));

app.get('/api/status', wrap(async (_req, res) => {
  const out = {};
  try { out.mysql = await sql.status(); } catch (e) { out.mysql = { ok: false, message: sql.friendlyError(e), tables: [] }; }
  try {
    await mongo.connect();
    out.mongo = { ok: true, collections: await mongo.listCollections() };
  } catch (e) {
    out.mongo = { ok: false, message: mongo.friendlyError(e), collections: [] };
  }
  res.json(out);
}));

app.post('/api/mysql/setup', wrap(async (req, res) => {
  const preset = req.body?.preset || 'pequeno';
  if (!PRESETS[preset]) throw badRequest('Preset inválido.');
  const stats = await sql.setupDatabase(preset);
  res.json({ ok: true, stats });
}));

app.get('/api/mysql/tables', wrap(async (_req, res) => {
  const schema = await sql.introspect();
  res.json(Object.values(schema.tables));
}));

app.get('/api/mysql/rows', wrap(async (req, res) => {
  res.json(await sql.browseRows(String(req.query.table || ''), Math.min(Number(req.query.limit) || 20, 200), Number(req.query.offset) || 0));
}));

app.post('/api/plan', wrap(async (req, res) => {
  const schema = await sql.introspect();
  const embedLimit = Number(req.body?.embedLimit) > 0 ? Number(req.body.embedLimit) : 100;
  res.json({ embedLimit, plan: buildPlan(schema, { embedLimit, overrides: req.body?.overrides || {} }) });
}));

app.post('/api/migrate', wrap(async (req, res) => {
  const schema = await sql.introspect();
  if (!Object.keys(schema.tables).length) throw badRequest('Não há tabelas no MySQL. Crie e popule o banco primeiro.');
  const embedLimit = Number(req.body?.embedLimit) > 0 ? Number(req.body.embedLimit) : 100;
  const plan = buildPlan(schema, { embedLimit, overrides: req.body?.overrides || {} });
  await connectMongo();
  const id = startMigration({ plan, clear: req.body?.clear !== false });
  res.status(202).json({ id });
}));

app.get('/api/migrate/status', wrap(async (_req, res) => res.json(getJob())));

app.get('/api/mongo/collections', wrap(async (_req, res) => {
  await connectMongo();
  res.json(await mongo.listCollections());
}));

app.get('/api/mongo/docs', wrap(async (req, res) => {
  await connectMongo();
  const name = String(req.query.collection || '');
  const known = (await mongo.listCollections()).map((c) => c.name);
  if (!known.includes(name)) throw badRequest(`Coleção desconhecida: ${name}`);
  res.json(await mongo.findDocs(name, { limit: Math.min(Number(req.query.limit) || 3, 20), skip: Number(req.query.skip) || 0 }));
}));

app.post('/api/bench', wrap(async (_req, res) => res.json(await runBenchmarks())));
app.post('/api/flex', wrap(async (req, res) => res.json(await runFlex(req.body || {}))));

const server = app.listen(PORT, HOST, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n  RotaViva · Ponte SQL → NoSQL\n  Painel em ${url}\n  (Ctrl+C para encerrar)\n`);
  if (!process.env.NO_OPEN) openBrowser(url);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`A porta ${PORT} já está em uso. Feche o outro programa ou defina PORT=3001 no arquivo .env.`);
  else console.error(e.message);
  process.exit(1);
});

function openBrowser(url) {
  try {
    const [cmd, args] =
      process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin' ? ['open', [url]]
      : ['xdg-open', [url]];
    spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch {  }
}
