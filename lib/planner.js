const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function buildPlan(schema, { embedLimit = 100, overrides = {} } = {}) {
  const T = schema.tables;
  const plan = {};

  for (const name of Object.keys(T)) {
    const t = T[name];
    const candidates = t.fks
      .filter((fk) => fk.refTable !== name && T[fk.refTable] && T[fk.refTable].pk === fk.refColumn)
      .sort((a, b) => Number(a.nullable) - Number(b.nullable));
    const parentFk = candidates[0] || null;

    let mode = 'collection';
    let reason;
    let ratio = null;
    if (!parentFk) {
      reason = t.fks.length
        ? 'FK não aponta para uma chave primária simples → coleção própria'
        : 'Tabela raiz (sem chaves estrangeiras) → coleção própria';
    } else {
      const parentRows = T[parentFk.refTable].rows;
      ratio = parentRows ? t.rows / parentRows : t.rows;
      if (ratio <= embedLimit) {
        mode = 'embed';
        reason = `média de ${fmt(ratio)} por ${parentFk.refTable} (≤ ${embedLimit}) → embutir em ${parentFk.refTable}`;
      } else {
        reason = `média de ${fmt(ratio)} por ${parentFk.refTable} (> ${embedLimit}) → coleção separada, evita documentos gigantes`;
      }
    }

    const entry = {
      name,
      rows: t.rows,
      pk: t.pk,
      parent: parentFk ? parentFk.refTable : null,
      fkColumn: parentFk ? parentFk.column : null,
      autoMode: mode,
      mode,
      reason,
      override: null,
      ratio: ratio === null ? null : Math.round(ratio * 10) / 10,
    };

    const wanted = overrides[name];
    if (wanted === 'embed' || wanted === 'collection') {
      if (wanted === 'embed' && !entry.parent) {
        entry.reason += ' (embutir indisponível: não há tabela-pai)';
      } else if (wanted !== mode) {
        entry.mode = wanted;
        entry.override = wanted;
        entry.reason =
          wanted === 'embed'
            ? `forçado pelo usuário: embutir em ${entry.parent} (média de ${fmt(entry.ratio)} por pai — atenção ao tamanho dos documentos)`
            : 'forçado pelo usuário: coleção separada com referência';
      }
    }
    plan[name] = entry;
  }

  for (const name of Object.keys(plan)) {
    const seen = new Set([name]);
    let cur = name;
    while (plan[cur].mode === 'embed') {
      cur = plan[cur].parent;
      if (seen.has(cur)) {
        plan[name].mode = 'collection';
        plan[name].reason = 'ciclo de chaves estrangeiras → coleção própria';
        break;
      }
      seen.add(cur);
    }
  }

  for (const entry of Object.values(plan)) {
    const path = [];
    let cur = entry.name;
    while (plan[cur].mode === 'embed') {
      path.unshift(cur);
      cur = plan[cur].parent;
    }
    entry.collection = cur;
    entry.path = path;

    entry.references = T[entry.name].fks
      .filter((fk) => !(entry.mode === 'embed' && fk.column === entry.fkColumn))
      .map((fk) => ({ field: fk.column, to: fk.refTable }));
  }

  return Object.values(plan).sort(
    (a, b) => Number(a.mode === 'embed') - Number(b.mode === 'embed') || a.name.localeCompare(b.name),
  );
}
