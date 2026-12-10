export const PRESETS = {
  pequeno: { clientes: 30, veiculos: 15, entregasPorCliente: 3, mensagensPorCliente: 2, leiturasPorVeiculo: 8 },
  medio: { clientes: 1000, veiculos: 100, entregasPorCliente: 4, mensagensPorCliente: 3, leiturasPorVeiculo: 500 },
  grande: { clientes: 5000, veiculos: 300, entregasPorCliente: 5, mensagensPorCliente: 3, leiturasPorVeiculo: 1000 },
};

function rng(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOMES = ['Maria', 'João', 'Ana', 'Carlos', 'Fernanda', 'Ricardo', 'Patrícia', 'Luiz', 'Beatriz', 'Marcos', 'Camila', 'Rafael', 'Juliana', 'Bruno', 'Larissa', 'Felipe'];
const SOBRENOMES = ['Silva', 'Pereira', 'Costa', 'Oliveira', 'Ramos', 'Santos', 'Gomes', 'Carvalho', 'Souza', 'Almeida', 'Lima', 'Rocha', 'Barros', 'Moura'];
const CIDADES = ['São Paulo', 'Curitiba', 'Florianópolis', 'Lages', 'Porto Alegre', 'Belo Horizonte', 'Campinas', 'Joinville'];
const RUAS = ['Rua das Flores', 'Av. Brasil', 'Rua XV de Novembro', 'Av. Paulista', 'Rua do Comércio', 'Rua Sete de Setembro', 'Av. Central'];
const MODELOS = [['Fiorino', 'Fiat'], ['Sprinter', 'Mercedes'], ['Ducato', 'Fiat'], ['Master', 'Renault'], ['HR', 'Hyundai'], ['Daily', 'Iveco'], ['Kangoo', 'Renault'], ['Partner', 'Peugeot'], ['Transit', 'Ford'], ['S10', 'Chevrolet']];
const STATUS_VEICULO = ['ativo', 'ativo', 'ativo', 'ativo', 'manutenção', 'inativo'];
const STATUS_ENTREGA = ['pendente', 'em_rota', 'concluído', 'concluído', 'concluído', 'cancelado'];
const TIPOS_COMPROVANTE = [['foto', 'jpg'], ['assinatura', 'png'], ['documento', 'pdf']];
const TIPOS_MSG = ['texto', 'texto', 'áudio'];
const RESUMOS = ['Solicitando atualização da entrega', 'Cliente enviou instruções adicionais', 'Confirmação de recebimento', 'Reclamação sobre atraso', 'Endereço corrigido', 'Pedido de remarcação', 'Agradecimento pelo serviço', 'Dúvida sobre horário', 'Solicitação de nota fiscal'];
const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

async function insertChunks(pool, table, cols, rows, size = 2000) {
  for (let i = 0; i < rows.length; i += size) {
    await pool.query('INSERT INTO ?? (??) VALUES ?', [table, cols, rows.slice(i, i + size)]);
  }
}

export async function seedDatabase(pool, presetName = 'pequeno') {
  const p = PRESETS[presetName];
  if (!p) throw new Error(`Preset desconhecido: ${presetName}`);
  const rand = rng(42);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
  const now = Date.now();
  const diasAtras = (max) => new Date(now - Math.floor(rand() * max * 86400000));

  const clientes = [];
  for (let i = 1; i <= p.clientes; i++) {
    const nome = `${pick(NOMES)} ${pick(SOBRENOMES)}`;
    clientes.push([nome, `${nome.toLowerCase().replace(/[^a-z]+/g, '.')}.${i}@exemplo.com`, pick(CIDADES), diasAtras(365)]);
  }

  const veiculos = [];
  for (let i = 0; i < p.veiculos; i++) {
    const [modelo, marca] = pick(MODELOS);
    const placa = `${LETRAS[i % 26]}${LETRAS[Math.floor(i / 26) % 26]}${LETRAS[Math.floor(i / 676) % 26]}${i % 10}${LETRAS[int(0, 25)]}${String(int(0, 99)).padStart(2, '0')}`;
    veiculos.push([placa, modelo, marca, int(2014, 2024), pick(STATUS_VEICULO), diasAtras(900)]);
  }

  const entregas = [];
  const comprovantes = [];
  const mensagens = [];
  for (let c = 1; c <= p.clientes; c++) {
    const nEntregas = int(Math.max(1, p.entregasPorCliente - 2), p.entregasPorCliente + 2);
    for (let k = 0; k < nEntregas; k++) {
      const status = pick(STATUS_ENTREGA);
      const veiculoId = rand() < 0.1 ? null : int(1, p.veiculos);
      const data = new Date(now - int(-10, 120) * 86400000);
      entregas.push([c, veiculoId, data, status, `${pick(RUAS)}, ${int(10, 2500)}`, (int(1500, 30000) / 100), diasAtras(120)]);
      const entregaId = entregas.length;
      const nComp = status === 'concluído' ? int(1, 2) : int(0, 1);
      for (let q = 0; q < nComp; q++) {
        const [tipo, ext] = pick(TIPOS_COMPROVANTE);
        comprovantes.push([entregaId, tipo, `comp_${entregaId}_${q + 1}.${ext}`, diasAtras(60)]);
      }
    }
    const nMsg = int(Math.max(0, p.mensagensPorCliente - 2), p.mensagensPorCliente + 2);
    for (let k = 0; k < nMsg; k++) mensagens.push([c, pick(TIPOS_MSG), pick(RESUMOS), diasAtras(120)]);
  }

  const leituras = [];
  for (let v = 1; v <= p.veiculos; v++) {
    for (let k = 0; k < p.leiturasPorVeiculo; k++) {
      const t = int(0, 4);
      let tipo, valor;
      if (t === 0) { tipo = 'temperatura'; valor = `${(int(200, 450) / 10).toFixed(1)}°C`; }
      else if (t === 1) { tipo = 'vibração'; valor = `${(int(1, 25) / 10).toFixed(1)}g`; }
      else if (t === 2) { tipo = 'umidade'; valor = `${int(30, 90)}%`; }
      else if (t === 3) { tipo = 'localização'; valor = `${(-23 - rand()).toFixed(2)},${(-46 - rand()).toFixed(2)}`; }
      else { tipo = 'nivel_combustivel'; valor = `${int(5, 100)}%`; }
      leituras.push([v, new Date(now - int(0, 30 * 86400)* 1000), tipo, valor]);
    }
  }

  await insertChunks(pool, 'clientes', ['nome', 'email', 'cidade', 'criado_em'], clientes);
  await insertChunks(pool, 'veiculos', ['placa', 'modelo', 'marca', 'ano', 'status', 'criado_em'], veiculos);
  await insertChunks(pool, 'entregas', ['cliente_id', 'veiculo_id', 'data_entrega', 'status', 'endereco', 'valor_frete', 'criado_em'], entregas);
  await insertChunks(pool, 'comprovantes', ['entrega_id', 'tipo', 'nome_arquivo', 'criado_em'], comprovantes);
  await insertChunks(pool, 'mensagens_clientes', ['cliente_id', 'tipo', 'resumo', 'criado_em'], mensagens);
  await insertChunks(pool, 'leituras_sensores', ['veiculo_id', 'registrado_em', 'tipo_dado', 'valor'], leituras, 5000);

  return {
    preset: presetName,
    clientes: clientes.length,
    veiculos: veiculos.length,
    entregas: entregas.length,
    comprovantes: comprovantes.length,
    mensagens_clientes: mensagens.length,
    leituras_sensores: leituras.length,
  };
}
