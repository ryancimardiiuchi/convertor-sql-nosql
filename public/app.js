'use strict';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtN = (n) => Number(n).toLocaleString('pt-BR');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const res = await fetch(path, opt);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

async function busy(btn, fn) {
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}

function showTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('on', p.id === `tab-${name}`));
  if (name === 'mysql') loadMysqlTables();
  if (name === 'migracao') loadPlan();
  if (name === 'mongo') loadMongoCollections();
}
$('tabs').addEventListener('click', (e) => { if (e.target.dataset.tab) showTab(e.target.dataset.tab); });

async function loadConfig() {
  const c = await api('/api/config');
  $('my-host').value = c.mysql.host;
  $('my-port').value = c.mysql.port;
  $('my-user').value = c.mysql.user;
  $('my-password').value = '';
  $('my-password').placeholder = c.mysql.hasPassword ? '•••••• (mantida)' : '(sem senha)';
  $('my-database').value = c.mysql.database;
  $('mo-uri').value = c.mongo.uri;
  $('mo-database').value = c.mongo.database;
}

function readForm() {
  const mysql = {
    host: $('my-host').value.trim(),
    port: Number($('my-port').value) || 3306,
    user: $('my-user').value.trim(),
    database: $('my-database').value.trim(),
  };
  if ($('my-password').value) mysql.password = $('my-password').value;
  return { mysql, mongo: { uri: $('mo-uri').value.trim(), database: $('mo-database').value.trim() } };
}

function connLine(label, r) {
  return `<div class="row"><span class="${r.ok ? 'ok' : 'bad'}">${r.ok ? '✓' : '✗'}</span><span><b>${label}:</b> ${esc(r.message)}</span></div>`;
}

$('btn-test').onclick = () => busy($('btn-test'), async () => {
  $('test-result').innerHTML = '<span class="msg">Testando…</span>';
  try {
    const r = await api('/api/test', readForm());
    $('test-result').innerHTML = connLine('MySQL', r.mysql) + connLine('MongoDB', r.mongo);
  } catch (e) { $('test-result').innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
});

$('btn-save').onclick = () => busy($('btn-save'), async () => {
  try {
    await api('/api/config', readForm());
    await loadConfig();
    toast('Conexões salvas.');
    refreshStatus();
  } catch (e) { toast(e.message); }
});

let lastStatus = null;
async function refreshStatus() {
  try {
    lastStatus = await api('/api/status');
    $('chip-mysql').className = `chip ${lastStatus.mysql.ok ? 'ok' : 'bad'}`;
    $('chip-mysql').title = lastStatus.mysql.message || '';
    $('chip-mongo').className = `chip ${lastStatus.mongo.ok ? 'ok' : 'bad'}`;
    $('chip-mongo').title = lastStatus.mongo.message || '';
  } catch {  }
}

function setStep(name, state) {
  const li = document.querySelector(`#auto-steps li[data-step="${name}"]`);
  if (li) li.className = state;
}

$('btn-auto').onclick = () => busy($('btn-auto'), async () => {
  const out = $('auto-result');
  out.innerHTML = '';
  document.querySelectorAll('#auto-steps li').forEach((li) => (li.className = ''));
  let step = 'save';
  try {
    setStep('save', 'run');
    await api('/api/config', readForm());
    await loadConfig();
    setStep('save', 'done');

    step = 'test'; setStep(step, 'run');
    const t = await api('/api/test', readForm());
    if (!t.mysql.ok) throw new Error(`MySQL: ${t.mysql.message}`);
    if (!t.mongo.ok) throw new Error(`MongoDB: ${t.mongo.message}`);
    setStep(step, 'done');

    step = 'setup'; setStep(step, 'run');
    const s = await api('/api/mysql/setup', { preset: $('auto-preset').value });
    setStep(step, 'done');

    step = 'plan'; setStep(step, 'run');
    const p = await api('/api/plan', { embedLimit: Number($('embed-limit').value) || 100, overrides: {} });
    setStep(step, 'done');

    step = 'migrate'; setStep(step, 'run');
    await api('/api/migrate', { embedLimit: Number($('embed-limit').value) || 100, overrides: {}, clear: true });
    const job = await watchMigration();
    if (job.status === 'error') throw new Error(job.error);
    setStep(step, 'done');

    step = 'validate'; setStep(step, 'run');
    const bad = job.result.validation.filter((v) => !v.ok);
    setStep(step, bad.length ? 'fail' : 'done');

    const embed = p.plan.filter((x) => x.mode === 'embed').length;
    out.innerHTML = `<div class="${bad.length ? 'warn' : 'ok'}"><b>${bad.length ? 'Concluído com divergências.' : 'Tudo certo.'}</b></div>
      <div>${fmtN(s.stats.clientes)} clientes, ${fmtN(s.stats.entregas)} entregas e ${fmtN(s.stats.leituras_sensores)} leituras no MySQL → ${p.plan.length - embed} coleções no MongoDB (${embed} tabelas embutidas) em ${(job.result.durationMs / 1000).toFixed(1)}s.</div>
      <div class="msg">Veja o detalhe em <a href="#" data-go="migracao">Migração</a>, <a href="#" data-go="mongo">MongoDB</a> e <a href="#" data-go="comparar">Comparar</a>.</div>`;
    refreshStatus();
  } catch (e) {
    setStep(step, 'fail');
    out.innerHTML = `<span class="bad">${esc(e.message)}</span>`;
    refreshStatus();
  }
});

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { e.preventDefault(); showTab(go.dataset.go); }
});

$('btn-setup').onclick = () => {
  const db = $('my-database').value || 'o banco configurado';
  if (!confirm(`Recriar as tabelas de exemplo em "${db}"? Dados existentes nessas tabelas serão apagados.`)) return;
  busy($('btn-setup'), async () => {
    $('setup-msg').textContent = 'Criando e populando… (volumes grandes levam alguns segundos)';
    try {
      await api('/api/config', readForm());
      const r = await api('/api/mysql/setup', { preset: $('my-preset').value });
      $('setup-msg').innerHTML = `<span class="ok">✓ Pronto: ${fmtN(r.stats.entregas)} entregas, ${fmtN(r.stats.leituras_sensores)} leituras.</span>`;
      loadMysqlTables();
      refreshStatus();
    } catch (e) { $('setup-msg').innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
  });
};

const my = { table: null, offset: 0, total: 0, size: 15 };

async function loadMysqlTables() {
  const box = $('my-tables');
  try {
    const tables = await api('/api/mysql/tables');
    if (!tables.length) { box.className = 'list empty'; box.textContent = 'O banco ainda não tem tabelas. Use "Criar banco e popular".'; return; }
    box.className = 'list';
    box.innerHTML = tables.map((t) => `<button data-table="${esc(t.name)}" class="${t.name === my.table ? 'on' : ''}"><span>${esc(t.name)}${t.fks.length ? `<span class="fk">→ ${t.fks.map((f) => esc(f.refTable)).join(', ')}</span>` : ''}</span><span class="n">${fmtN(t.rows)}</span></button>`).join('');
  } catch (e) { box.className = 'list empty'; box.textContent = e.message; }
}
$('my-tables').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-table]');
  if (b) { my.table = b.dataset.table; my.offset = 0; loadMysqlRows(); loadMysqlTables(); }
});

async function loadMysqlRows() {
  const box = $('my-rows');
  try {
    const d = await api(`/api/mysql/rows?table=${encodeURIComponent(my.table)}&limit=${my.size}&offset=${my.offset}`);
    my.total = d.total;
    $('my-rows-title').textContent = `${d.table} · ${fmtN(d.total)} linhas`;
    box.className = 'scroll';
    const cols = d.columns.map((c) => c.name);
    const cell = (v) => (v === null ? '<span class="msg">NULL</span>' : v instanceof Object ? esc(JSON.stringify(v)) : esc(v));
    box.innerHTML = `<table class="tbl"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${d.rows.map((r) => `<tr>${cols.map((c) => `<td>${cell(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    $('my-pager').hidden = d.total <= my.size;
    $('my-page').textContent = `${fmtN(my.offset + 1)}–${fmtN(Math.min(my.offset + my.size, d.total))} de ${fmtN(d.total)}`;
  } catch (e) { box.className = 'empty'; box.textContent = e.message; }
}
$('my-prev').onclick = () => { my.offset = Math.max(0, my.offset - my.size); loadMysqlRows(); };
$('my-next').onclick = () => { if (my.offset + my.size < my.total) { my.offset += my.size; loadMysqlRows(); } };

const overrides = {};

async function loadPlan() {
  const tbody = document.querySelector('#plan-table tbody');
  try {
    const d = await api('/api/plan', { embedLimit: Number($('embed-limit').value) || 100, overrides });
    tbody.innerHTML = d.plan.map((t) => {
      const dest = t.mode === 'collection' ? t.name : `${t.collection}.${t.path.join('.')}`;
      const refs = t.references.length ? `<div class="msg">referências: ${t.references.map((r) => `${esc(r.field)} → ${esc(r.to)}`).join(', ')}</div>` : '';
      const sel = `<select data-t="${esc(t.name)}" ${t.parent ? '' : 'disabled'}>
        <option value="" ${!t.override ? 'selected' : ''}>Automático (${t.autoMode === 'embed' ? 'embutir' : 'coleção'})</option>
        <option value="embed" ${t.override === 'embed' ? 'selected' : ''}>Embutir no pai</option>
        <option value="collection" ${t.override === 'collection' ? 'selected' : ''}>Coleção separada</option></select>`;
      return `<tr><td><b>${esc(t.name)}</b></td><td class="r">${fmtN(t.rows)}</td><td>${sel}</td><td class="mono"><span class="tag ${t.mode}">${t.mode === 'embed' ? 'embutida' : 'coleção'}</span> ${esc(dest)}${refs}</td><td>${esc(t.reason)}</td></tr>`;
    }).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty">${esc(e.message)} — crie o banco na aba MySQL ou use o fluxo automático.</td></tr>`;
  }
}
document.querySelector('#plan-table').addEventListener('change', (e) => {
  const t = e.target.dataset.t;
  if (!t) return;
  if (e.target.value) overrides[t] = e.target.value; else delete overrides[t];
  loadPlan();
});
$('btn-plan').onclick = loadPlan;
$('embed-limit').onchange = loadPlan;

function renderJob(j) {
  $('progress-card').hidden = false;
  $('bar-fill').style.width = `${j.progress || 0}%`;
  $('bar-label').textContent = j.status === 'running' ? `Migrando… ${j.progress || 0}%` : j.status === 'done' ? 'Concluída' : j.status === 'error' ? 'Falhou' : '';
  const log = $('log');
  const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
  log.textContent = j.log.join('\n');
  if (atEnd) log.scrollTop = log.scrollHeight;
  if (j.status === 'done' && j.result) {
    $('validation').innerHTML = `<h3>Validação: linhas no MySQL × documentos no MongoDB</h3><table class="tbl"><thead><tr><th>Tabela</th><th>Destino</th><th class="r">MySQL</th><th class="r">MongoDB</th><th></th></tr></thead><tbody>${
      j.result.validation.map((v) => `<tr><td>${esc(v.table)}</td><td class="mono">${esc(v.destino)}</td><td class="r">${fmtN(v.sql)}</td><td class="r">${fmtN(v.mongo)}</td><td class="${v.ok ? 'ok' : 'bad'}">${v.ok ? '✓' : '✗ diferente'}</td></tr>`).join('')
    }</tbody></table>`;
  } else if (j.status === 'error') {
    $('validation').innerHTML = `<span class="bad">${esc(j.error)}</span>`;
  } else {
    $('validation').innerHTML = '';
  }
}

async function watchMigration() {
  for (;;) {
    const j = await api('/api/migrate/status');
    renderJob(j);
    if (j.status !== 'running') return j;
    await sleep(600);
  }
}

$('btn-migrate').onclick = () => busy($('btn-migrate'), async () => {
  try {
    await api('/api/migrate', { embedLimit: Number($('embed-limit').value) || 100, overrides, clear: $('clear-target').checked });
    const j = await watchMigration();
    toast(j.status === 'done' ? 'Migração concluída.' : 'A migração falhou.');
    refreshStatus();
  } catch (e) { toast(e.message); }
});

const mo = { coll: null, skip: 0, total: 0, size: 2 };

async function loadMongoCollections() {
  const box = $('mo-colls');
  try {
    const list = await api('/api/mongo/collections');
    if (!list.length) { box.className = 'list empty'; box.textContent = 'Nenhuma coleção ainda. Rode a migração.'; return; }
    box.className = 'list';
    box.innerHTML = list.map((c) => `<button data-coll="${esc(c.name)}" class="${c.name === mo.coll ? 'on' : ''}"><span>${esc(c.name)}</span><span class="n">${fmtN(c.count)}</span></button>`).join('');
  } catch (e) { box.className = 'list empty'; box.textContent = e.message; }
}
$('mo-colls').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-coll]');
  if (b) { mo.coll = b.dataset.coll; mo.skip = 0; loadMongoDocs(); loadMongoCollections(); }
});

async function loadMongoDocs() {
  const box = $('mo-docs');
  try {
    const d = await api(`/api/mongo/docs?collection=${encodeURIComponent(mo.coll)}&limit=${mo.size}&skip=${mo.skip}`);
    mo.total = d.total;
    $('mo-title').textContent = `${mo.coll} · ${fmtN(d.total)} documentos`;
    box.className = '';
    box.innerHTML = d.docs.map((x) => `<pre class="json">${esc(JSON.stringify(x, null, 2))}</pre>`).join('');
    $('mo-pager').hidden = d.total <= mo.size;
    $('mo-page').textContent = `${fmtN(mo.skip + 1)}–${fmtN(Math.min(mo.skip + mo.size, d.total))} de ${fmtN(d.total)}`;
  } catch (e) { box.className = 'empty'; box.textContent = e.message; }
}
$('mo-prev').onclick = () => { mo.skip = Math.max(0, mo.skip - mo.size); loadMongoDocs(); };
$('mo-next').onclick = () => { if (mo.skip + mo.size < mo.total) { mo.skip += mo.size; loadMongoDocs(); } };

const ms = (v) => (v < 1 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v)).toString().replace('.', ',');

function side(label, color, s, win) {
  if (s.indisponivel) return `<div class="side"><div class="who"><span class="dot ${color}"></span>${label}</div><div class="note">${esc(s.nota)}</div></div>`;
  const sample = s.amostra ? `<div class="note mono">${s.amostra.map((r) => `${esc(r.status)}: ${r.total}`).join(' · ')}</div>` : '';
  return `<div class="side ${win ? 'win' : ''}"><div class="who"><span class="dot ${color}"></span>${label}</div><div class="ms">${ms(s.ms)} <small>ms</small></div><div class="note">${esc(s.nota)}</div>${sample}</div>`;
}

$('btn-bench').onclick = () => busy($('btn-bench'), async () => {
  $('bench-msg').textContent = 'Medindo…';
  $('bench-out').innerHTML = '';
  try {
    const res = await api('/api/bench', {});
    $('bench-msg').textContent = '';
    $('bench-out').innerHTML = res.map((r) => {
      const both = !r.mongo.indisponivel;
      const sqlWins = both && r.sql.ms <= r.mongo.ms;
      return `<div class="cmp"><h3>${esc(r.titulo)}</h3><div class="sub">${esc(r.detalhe)}</div><div class="cmp-grid">${side('MySQL', 'blue', r.sql, both && sqlWins)}${side('MongoDB', 'green', r.mongo, both && !sqlWins)}</div></div>`;
    }).join('');
  } catch (e) { $('bench-msg').innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
});

$('btn-flex').onclick = () => busy($('btn-flex'), async () => {
  let campos;
  try { campos = JSON.parse($('flex-json').value); } catch { return toast('O JSON dos campos é inválido.'); }
  try {
    const r = await api('/api/flex', { veiculo_id: Number($('flex-id').value), campos });
    const box = (label, color, x) => `<div class="out"><b><span class="dot ${color}"></span>${label}</b><div class="${x.ok ? 'ok' : 'bad'}">${x.ok ? '✓' : '✗'} ${esc(x.message)}</div></div>`;
    $('flex-out').innerHTML = box('MySQL', 'blue', r.mysql) + box('MongoDB', 'green', r.mongo);
    refreshStatus();
  } catch (e) { toast(e.message); }
});

(async function init() {
  await loadConfig().catch((e) => toast(e.message));
  refreshStatus();
})();
