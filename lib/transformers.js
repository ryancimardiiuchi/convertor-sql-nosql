const NUM = '-?\\d+(?:\\.\\d+)?';

export function parseMedida(valor) {
  const s = String(valor ?? '').trim();
  const coord = s.match(new RegExp(`^(${NUM})\\s*,\\s*(${NUM})$`));
  if (coord) return { lat: Number(coord[1]), lng: Number(coord[2]) };
  const num = s.match(new RegExp(`^(${NUM})\\s*(\\S*)$`));
  if (num) return { valor: Number(num[1]), unidade: num[2] || null };
  return null;
}

export const transformers = {

  leituras_sensores(row) {
    let r = row;
    if ('atributos' in r) {
      const { atributos, ...rest } = r;
      let extra = atributos;
      if (typeof extra === 'string') {
        try { extra = JSON.parse(extra); } catch { extra = null; }
      }
      r = extra && typeof extra === 'object' && !Array.isArray(extra) ? { ...extra, ...rest } : rest;
    }
    const medida = parseMedida(r.valor);
    return medida ? { ...r, medida } : r;
  },
};

export function transformRow(table, row) {
  const fn = transformers[table];
  return fn ? fn(row) : row;
}
