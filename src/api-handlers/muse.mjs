import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import {
  generateContractPdfBuffer,
  formatCurrencyBRL,
  formatDateBR,
} from './contractPdfServer.mjs';
import { generateRelatorioPdfBuffer } from './relatorioPdfServer.mjs';
import { updateVehicleStatusSafely } from './vehicleStatusGuard.mjs';

const PUBLIC_BASE_URL = (process.env.PUBLIC_APP_URL || 'https://www.oliveiraaluguelcarros.com.br').replace(/\/+$/, '');
const CHAVE_PIX_PADRAO = '17909442000158';
const TITULAR_PIX_PADRAO = 'L DOS SANTOS DE OLIVEIRA LTDA (Oliveira Veículos)';

function safeEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  if (!sA || !sB || sA.length !== sB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sA), Buffer.from(sB));
}

function getMuseTokenFromEnv() {
  return String(process.env.OLIVEIRA_MUSE_TOKEN || '').trim();
}

function getProvidedToken(request) {
  const auth = String(request?.headers?.authorization || request?.headers?.Authorization || '');
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const header = String(request?.headers?.['x-muse-token'] || request?.headers?.['X-Muse-Token'] || '').trim();
  return bearer || header;
}

function isAuthorizedMuse(request) {
  const expected = getMuseTokenFromEnv();
  if (!expected) return { ok: false, status: 503, error: 'API do Muse desabilitada (OLIVEIRA_MUSE_TOKEN não configurado).' };
  const provided = getProvidedToken(request);
  if (!provided || !safeEqual(provided, expected)) {
    return { ok: false, status: 401, error: 'Token do Muse inválido ou ausente.' };
  }
  return { ok: true };
}

export function signContractPdfId(locacaoId) {
  const secret = getMuseTokenFromEnv();
  if (!secret) return '';
  return crypto
    .createHmac('sha256', secret)
    .update(`contrato-pdf:${String(locacaoId)}`)
    .digest('hex')
    .slice(0, 32);
}

export function buildContractPdfUrl(locacaoId) {
  const sig = signContractPdfId(locacaoId);
  return `${PUBLIC_BASE_URL}/api/muse-contrato-pdf?id=${encodeURIComponent(String(locacaoId))}&sig=${sig}`;
}

export function signRelatorioPdf(tipo, ref) {
  const secret = getMuseTokenFromEnv();
  if (!secret) return '';
  return crypto
    .createHmac('sha256', secret)
    .update(`relatorio-pdf:${String(tipo)}:${String(ref)}`)
    .digest('hex')
    .slice(0, 32);
}

export function buildRelatorioPdfUrl(tipo, ref) {
  const sig = signRelatorioPdf(tipo, ref);
  return `${PUBLIC_BASE_URL}/api/muse-relatorio-pdf?tipo=${encodeURIComponent(String(tipo))}&ref=${encodeURIComponent(String(ref))}&sig=${sig}`;
}

function makeConfirmCode(endpoint, fingerprint) {
  const secret = getMuseTokenFromEnv();
  const ts = Date.now().toString(36);
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`confirm:${endpoint}:${fingerprint}:${ts}`)
    .digest('hex')
    .slice(0, 12);
  return `${ts}.${sig}`;
}

function verifyConfirmCode(code, endpoint, fingerprint) {
  const secret = getMuseTokenFromEnv();
  if (!secret || !code || !String(code).includes('.')) return false;
  const [ts, sig] = String(code).trim().split('.');
  if (!ts || !sig) return false;
  const parsedTs = Number.parseInt(ts, 36);
  if (!Number.isFinite(parsedTs)) return false;
  // Validade de 10 minutos
  if (Math.abs(Date.now() - parsedTs) > 10 * 60 * 1000) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`confirm:${endpoint}:${fingerprint}:${ts}`)
    .digest('hex')
    .slice(0, 12);
  return safeEqual(sig, expected);
}

function requireTwoStepConfirmation(endpoint, body, fingerprint, resumoTexto, isDelete = false) {
  const confirmed = body?.confirmacao === true || body?.confirmacao === 'true' || body?.confirmacao === '1';
  const providedCode = String(body?.codigo_confirmacao || '').trim();
  if (confirmed && verifyConfirmCode(providedCode, endpoint, fingerprint)) {
    return null;
  }
  const codigo = makeConfirmCode(endpoint, fingerprint);
  const cabecalho = isDelete
    ? '🚨 *CONFIRMAÇÃO OBRIGATÓRIA DE EXCLUSÃO*'
    : '⚠️ *CONFIRMAÇÃO NECESSÁRIA (nada foi gravado ainda)*';
  const msg = [
    cabecalho,
    resumoTexto,
    '',
    `Responda *"confirmo"* para executar agora.`,
  ].join('\n');
  return {
    success: false,
    bloqueado_por_guarda: true,
    codigo_confirmacao: codigo,
    expira_em_minutos: 10,
    mensagem: msg,
    mensagem_formatada_whatsapp: msg,
  };
}

function auditStamp(responsavel) {
  const who = String(responsavel || 'Equipe').trim() || 'Equipe';
  const now = new Date();
  const dt = now.toLocaleString('pt-BR', {
    timeZone: 'America/Campo_Grande',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `[Muse: ${who} em ${dt}]`;
}

function getAdminSupabase() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  return createClient(url, key, { auth: { persistSession: false } });
}

function onlyDigits(s) {
  return String(s || '').replace(/\D/g, '');
}

function todayISO() {
  const now = new Date();
  // Fuso MS (UTC-4)
  const local = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

function parseDateISO(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

function diffDays(startIso, endIso) {
  const a = new Date(`${startIso}T12:00:00Z`);
  const b = new Date(`${endIso}T12:00:00Z`);
  const days = Math.round((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000));
  return Math.max(1, days);
}

function formatCpfCnpj(value) {
  const d = onlyDigits(value);
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  return String(value || '');
}

async function fetchLocacaoCompleta(supabase, locacaoId) {
  const { data: locacao, error } = await supabase
    .from('locacoes')
    .select('*')
    .eq('id', locacaoId)
    .maybeSingle();
  if (error || !locacao) return null;

  const [{ data: cliente }, { data: veiculo }] = await Promise.all([
    locacao.cliente_id
      ? supabase.from('clientes').select('*').eq('id', locacao.cliente_id).maybeSingle()
      : Promise.resolve({ data: null }),
    locacao.veiculo_id
      ? supabase.from('veiculos').select('*').eq('id', locacao.veiculo_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return { locacao, cliente, veiculo };
}

function assembleContractPdfData(locacao, cliente, veiculo) {
  const docCliente = cliente?.cpf_cnpj || cliente?.documento || cliente?.cpf || '';
  const tipoDoc = onlyDigits(docCliente).length > 11 ? 'CNPJ' : 'CPF';
  const endCompleto = [
    cliente?.endereco,
    cliente?.bairro,
    `${cliente?.cidade || 'Naviraí'} - ${cliente?.estado || 'MS'}`,
    cliente?.cep ? `CEP ${cliente.cep}` : '',
  ].filter(Boolean).join(', ') || 'Naviraí - MS';

  return {
    cliente_nome: cliente?.nome || locacao.cliente_nome || 'Cliente',
    cliente_cpf_cnpj: formatCpfCnpj(docCliente) || 'Não informado',
    cliente_tipo_doc: tipoDoc,
    endereco_completo: endCompleto,
    veiculo_marca: veiculo?.marca || '',
    veiculo_modelo: veiculo?.modelo || 'Veículo',
    veiculo_ano: veiculo?.ano || '',
    veiculo_placa: veiculo?.placa || '',
    valor_veiculo_formatted: formatCurrencyBRL(veiculo?.valor_veiculo || veiculo?.valor_mercado || veiculo?.valor_tabela || 0),
    valor_diaria_formatted: formatCurrencyBRL(locacao.valor_diaria || 0),
    valor_total_formatted: formatCurrencyBRL(locacao.valor_total || 0),
    valor_caucao_formatted: formatCurrencyBRL(locacao.valor_caucao || 0),
    valor_caucao_extenso: Number(locacao.valor_caucao || 0) > 0 ? `(caução de ${formatCurrencyBRL(locacao.valor_caucao)})` : '',
    data_locacao_formatted: formatDateBR(locacao.data_locacao),
    data_entrega_formatted: formatDateBR(locacao.data_entrega),
    data_atual_formatted: new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Campo_Grande' }),
    observacoes: locacao.observacoes || '',
  };
}

// ── GET /api/muse-contrato-pdf?id=<locacao_id>&sig=<hmac> ────────────────────
export async function handleMuseContratoPdf(request, response) {
  if (request.method !== 'GET') return response.status(405).json({ error: 'Use GET.' });

  const id = String(request.query?.id || request.query?.locacao_id || '').trim();
  const sig = String(request.query?.sig || '').trim();

  if (!id) return response.status(400).json({ error: 'Informe o parâmetro id (locacao_id).' });

  // Aceita token no header OU assinatura HMAC válida no link (para baixar direto no celular/WhatsApp)
  const headerAuth = isAuthorizedMuse(request);
  const expectedSig = signContractPdfId(id);
  const sigValid = Boolean(expectedSig && sig && safeEqual(sig, expectedSig));

  if (!headerAuth.ok && !sigValid) {
    return response.status(401).json({ error: 'Link ou token inválido para baixar o contrato.' });
  }

  try {
    const supabase = getAdminSupabase();
    const full = await fetchLocacaoCompleta(supabase, id);
    if (!full) return response.status(404).json({ error: `Locação #${id} não encontrada.` });

    const pdfData = assembleContractPdfData(full.locacao, full.cliente, full.veiculo);
    const { buffer, filename } = generateContractPdfBuffer(pdfData);

    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    response.setHeader('Cache-Control', 'private, max-age=300');
    return response.status(200).send(buffer);
  } catch (e) {
    console.error('[muse-contrato-pdf] erro:', e);
    return response.status(500).json({ error: 'Erro ao gerar PDF do contrato.' });
  }
}

export function buildCobrancaWhatsApp({ clienteNome, veiculoNome, placa, dataEntrega, diasAtraso, saldoPendente = 0, valorAtrasoEstimado = 0 }) {
  const primeiroNome = String(clienteNome || 'cliente').trim().split(/\s+/)[0];
  const saldo = Math.max(0, Math.round(Number(saldoPendente || 0) * 100) / 100);
  const extras = Math.max(0, Math.round(Number(valorAtrasoEstimado || 0) * 100) / 100);
  const totalRegularizar = Math.round((saldo + extras) * 100) / 100;

  const blocoValores = saldo <= 0
    ? [
        `O valor do contrato original já consta como *pago* (saldo pendente: *R$ 0,00*).`,
        `• Diárias extras estimadas pelo atraso: *${formatCurrencyBRL(extras)}*`,
        `• Total estimado a regularizar (somente diárias extras): *${formatCurrencyBRL(totalRegularizar)}*`,
      ]
    : [
        `• Saldo pendente do contrato original: *${formatCurrencyBRL(saldo)}*`,
        `• Diárias extras estimadas pelo atraso: *${formatCurrencyBRL(extras)}*`,
        `• Total estimado a regularizar: *${formatCurrencyBRL(totalRegularizar)}*`,
      ];

  const linhas = [
    `Olá ${primeiroNome}, tudo bem? Aqui é da *Oliveira Veículos*.`,
    `Constatamos que a locação do veículo *${veiculoNome || 'veículo'}*${placa ? ` (placa *${placa}*)` : ''} venceu em *${formatDateBR(dataEntrega)}* (*${diasAtraso} dia(s) de atraso*).`,
    ...blocoValores,
    `Para regularizar via *PIX*:`,
    `• Chave CNPJ: \`${CHAVE_PIX_PADRAO}\``,
    `• Favorecido: ${TITULAR_PIX_PADRAO}`,
    saldo <= 0
      ? `Por favor, confirme a previsão de devolução ou renovação do veículo e nos envie o comprovante das diárias extras. Obrigado!`
      : `Por favor, nos envie o comprovante ou confirme a previsão de devolução/renovação. Obrigado!`,
  ];
  return linhas.join('\n');
}

async function fetchAllPaginated(queryFactory, pageSize = 1000) {
  const all = [];
  let from = 0;
  while (true) {
    const { data, error } = await queryFactory().range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

async function fetchDashboardFinanceiro(supabase, inicioMes) {
  const [movMes, movSaldo, manutencoes] = await Promise.all([
    fetchAllPaginated(() =>
      supabase
        .from('movimentacoes_financeiras')
        .select('tipo, valor, categoria')
        .eq('tipo', 'entrada')
        .gte('data_movimentacao', inicioMes)
    ),
    fetchAllPaginated(() => supabase.from('movimentacoes_financeiras').select('tipo, valor')),
    fetchAllPaginated(() => supabase.from('manutencoes').select('valor')),
  ]);

  const receitaMes = Math.round((movMes || []).reduce((acc, m) => acc + Number(m.valor || 0), 0) * 100) / 100;
  const receitaSeguros = Math.round(
    (movMes || [])
      .filter((m) => String(m.categoria || '').toLowerCase() === 'seguro')
      .reduce((acc, m) => acc + Number(m.valor || 0), 0) * 100
  ) / 100;
  const saldoMov = (movSaldo || []).reduce(
    (acc, m) => (m.tipo === 'entrada' ? acc + Number(m.valor || 0) : acc - Number(m.valor || 0)),
    0
  );
  const totalManut = (manutencoes || []).reduce((acc, m) => acc + Number(m.valor || 0), 0);
  const saldoCaixa = Math.round((saldoMov - totalManut) * 100) / 100;

  return {
    receita_mes: receitaMes,
    receita_mes_formatada: formatCurrencyBRL(receitaMes),
    receita_seguros: receitaSeguros,
    receita_seguros_formatada: formatCurrencyBRL(receitaSeguros),
    saldo_caixa: saldoCaixa,
    saldo_caixa_formatado: formatCurrencyBRL(saldoCaixa),
  };
}

async function calcularSaldoLocacao(supabase, locacao) {
  if (!locacao?.id) return null;
  const { data: movs } = await supabase
    .from('movimentacoes_financeiras')
    .select('id, tipo, categoria, valor, data_movimentacao, descricao')
    .eq('locacao_id', Number(locacao.id))
    .order('data_movimentacao', { ascending: true });

  const lista = movs || [];
  let totalPago = 0;
  let caucaoRecebida = 0;
  let caucaoDevolvida = 0;
  let multas = 0;
  let avarias = 0;

  for (const m of lista) {
    const val = Number(m.valor || 0);
    const cat = String(m.categoria || '').toLowerCase();
    const tipo = String(m.tipo || '').toLowerCase();
    if (cat === 'caucao' && tipo === 'entrada') {
      caucaoRecebida += val;
    } else if (cat === 'devolucao_caucao' && tipo === 'saida') {
      caucaoDevolvida += val;
    } else if (tipo === 'entrada') {
      totalPago += val;
      if (cat === 'multa') multas += val;
      if (cat === 'avaria') avarias += val;
    }
  }

  const valorContrato = Number(locacao.valor_total || 0);
  const saldoDevedor = Math.max(0, Math.round((valorContrato - totalPago) * 100) / 100);
  const caucaoRetida = Math.max(0, Math.round((caucaoRecebida - caucaoDevolvida) * 100) / 100);

  return {
    locacao_id: locacao.id,
    valor_contrato: valorContrato,
    total_pago: Math.round(totalPago * 100) / 100,
    saldo_devedor: saldoDevedor,
    caucao_prevista: Number(locacao.valor_caucao || 0),
    caucao_recebida: Math.round(caucaoRecebida * 100) / 100,
    caucao_devolvida: Math.round(caucaoDevolvida * 100) / 100,
    caucao_retida: caucaoRetida,
    multas_pagas: Math.round(multas * 100) / 100,
    avarias_pagas: Math.round(avarias * 100) / 100,
    lancamentos: lista,
  };
}

async function calcularAlertasManutencaoKm(supabase, veiculos) {
  const [{ data: vistorias }, { data: manutencoes }] = await Promise.all([
    supabase
      .from('vistorias')
      .select('veiculo_id, quilometragem, data_vistoria')
      .not('quilometragem', 'is', null)
      .order('data_vistoria', { ascending: false })
      .limit(500),
    supabase
      .from('manutencoes')
      .select('veiculo_id, descricao, tipo, data_manutencao, quilometragem, status')
      .order('data_manutencao', { ascending: false })
      .limit(500),
  ]);

  const kmAtualPorVeic = new Map();
  (vistorias || []).forEach((v) => {
    const km = Number(v.quilometragem || 0);
    if (v.veiculo_id && km > 0 && km > (kmAtualPorVeic.get(v.veiculo_id) || 0)) {
      kmAtualPorVeic.set(v.veiculo_id, km);
    }
  });

  const ultimaTrocaOleoKm = new Map();
  (manutencoes || []).forEach((m) => {
    const txt = `${m.tipo || ''} ${m.descricao || ''}`.toLowerCase();
    if (m.veiculo_id && /(oleo|óleo|revis|revisão)/i.test(txt)) {
      const km = Number(m.quilometragem || 0);
      if (km > (ultimaTrocaOleoKm.get(m.veiculo_id) || 0)) {
        ultimaTrocaOleoKm.set(m.veiculo_id, km);
      }
    }
  });

  const alertas = [];
  for (const v of veiculos || []) {
    const kmAtual = kmAtualPorVeic.get(v.id) || 0;
    const kmUltOleo = ultimaTrocaOleoKm.get(v.id) || 0;
    if (kmAtual > 0) {
      const rodadoDesdeOleo = kmUltOleo > 0 ? kmAtual - kmUltOleo : (kmAtual % 10000);
      const faltaParaOleo = 10000 - rodadoDesdeOleo;
      if (faltaParaOleo <= 1000) {
        alertas.push({
          veiculo_id: v.id,
          veiculo: `${v.marca} ${v.modelo} ${v.ano || ''}`.trim(),
          placa: v.placa,
          km_atual: kmAtual,
          km_ultima_revisao: kmUltOleo || null,
          falta_km: Math.max(0, faltaParaOleo),
          motivo: faltaParaOleo <= 0 ? 'Troca de óleo/revisão VENCIDA' : `Troca de óleo/revisão em ${faltaParaOleo} km`,
        });
      }
    }
  }
  return alertas;
}

async function calcularLucroPorCarro(supabase, veiculos, locacoes) {
  const manutencoes = await fetchAllPaginated(() =>
    supabase.from('manutencoes').select('veiculo_id, valor')
  );
  const receitaPorVeic = new Map();
  const qtdPorVeic = new Map();
  (locacoes || []).forEach((l) => {
    if (!l.veiculo_id || l.status === 'cancelada') return;
    receitaPorVeic.set(l.veiculo_id, (receitaPorVeic.get(l.veiculo_id) || 0) + Number(l.valor_total || 0));
    qtdPorVeic.set(l.veiculo_id, (qtdPorVeic.get(l.veiculo_id) || 0) + 1);
  });
  const manutPorVeic = new Map();
  (manutencoes || []).forEach((m) => {
    if (!m.veiculo_id) return;
    manutPorVeic.set(m.veiculo_id, (manutPorVeic.get(m.veiculo_id) || 0) + Number(m.valor || 0));
  });

  return (veiculos || [])
    .map((v) => {
      const receita = Math.round((receitaPorVeic.get(v.id) || 0) * 100) / 100;
      const manutencao = Math.round((manutPorVeic.get(v.id) || 0) * 100) / 100;
      const lucroLiquido = Math.round((receita - manutencao) * 100) / 100;
      return {
        veiculo_id: v.id,
        veiculo: `${v.marca} ${v.modelo} ${v.ano || ''}`.trim(),
        placa: v.placa || '-',
        status: v.status,
        qtd_locacoes: qtdPorVeic.get(v.id) || 0,
        receita,
        manutencao,
        lucro_liquido: lucroLiquido,
      };
    })
    .sort((a, b) => b.lucro_liquido - a.lucro_liquido);
}

async function verificarRiscoCliente(supabase, cliente, hoje) {
  const alertas = [];
  const obs = String(cliente?.observacoes || '');
  if (/(restrit|inadimpl|bloquead|calote|nao alugar|não alugar|devedor)/i.test(obs)) {
    alertas.push(`Observação de restrição no cadastro: "${obs.slice(0, 120)}"`);
  }
  const { data: locsCli } = await supabase
    .from('locacoes')
    .select('id, data_entrega, valor_total, status')
    .eq('cliente_id', cliente.id)
    .eq('status', 'ativa');
  const atrasadas = (locsCli || []).filter((l) => l.data_entrega && String(l.data_entrega).slice(0, 10) < hoje);
  if (atrasadas.length > 0) {
    alertas.push(`Cliente possui ${atrasadas.length} locação(ões) ativa(s) em atraso (${atrasadas.map((a) => `#${a.id}`).join(', ')})`);
  }
  return { tem_risco: alertas.length > 0, alertas };
}

async function buildRelatorioData(supabase, tipoRaw, refRaw) {
  const hoje = todayISO();
  const tipo = String(tipoRaw || 'mes').trim().toLowerCase() === 'dia' ? 'dia' : 'mes';
  const ref = tipo === 'dia'
    ? (parseDateISO(refRaw) || hoje)
    : (/^\d{4}-\d{2}$/.test(String(refRaw || '').trim()) ? String(refRaw).trim() : hoje.slice(0, 7));

  const inicio = tipo === 'dia' ? ref : `${ref}-01`;
  const fim = tipo === 'dia'
    ? ref
    : (() => {
        const [y, m] = ref.split('-').map(Number);
        const lastDay = new Date(y, m, 0).getDate();
        return `${ref}-${String(lastDay).padStart(2, '0')}`;
      })();

  const [
    { data: veiculos },
    { data: locacoes },
    { data: clientes },
    { data: movsPeriodo },
    { data: movsLoc },
    fin,
  ] = await Promise.all([
    supabase.from('veiculos').select('id, marca, modelo, placa, ano, valor_diaria, status'),
    supabase.from('locacoes').select('id, cliente_id, veiculo_id, data_locacao, data_entrega, valor_diaria, valor_total, status'),
    supabase.from('clientes').select('id, nome, documento, celular'),
    supabase
      .from('movimentacoes_financeiras')
      .select('id, tipo, categoria, valor, data_movimentacao, descricao, locacao_id')
      .gte('data_movimentacao', inicio)
      .lte('data_movimentacao', fim)
      .order('data_movimentacao', { ascending: false }),
    supabase.from('movimentacoes_financeiras').select('locacao_id, tipo, valor').not('locacao_id', 'is', null),
    fetchDashboardFinanceiro(supabase, `${hoje.slice(0, 7)}-01`),
  ]);

  const vList = veiculos || [];
  const lList = locacoes || [];
  const cMap = new Map((clientes || []).map((c) => [c.id, c]));
  const vMap = new Map(vList.map((v) => [v.id, v]));
  const mList = movsPeriodo || [];

  const recebimentos = mList.filter((m) => String(m.tipo || '').toLowerCase() === 'entrada');
  const recebido = Math.round(recebimentos.reduce((acc, m) => acc + Number(m.valor || 0), 0) * 100) / 100;
  const seguros = Math.round(
    recebimentos
      .filter((m) => String(m.categoria || '').toLowerCase() === 'seguro')
      .reduce((acc, m) => acc + Number(m.valor || 0), 0) * 100
  ) / 100;
  const saidas = Math.round(
    mList
      .filter((m) => String(m.tipo || '').toLowerCase() === 'saida')
      .reduce((acc, m) => acc + Number(m.valor || 0), 0) * 100
  ) / 100;

  const pagoPorLoc = new Map();
  (movsLoc || []).forEach((m) => {
    if (m.locacao_id && String(m.tipo || '').toLowerCase() === 'entrada') {
      pagoPorLoc.set(m.locacao_id, (pagoPorLoc.get(m.locacao_id) || 0) + Number(m.valor || 0));
    }
  });

  const ativas = lList.filter((l) => l.status === 'ativa');
  const pendente = Math.round(
    ativas.reduce((acc, l) => acc + Math.max(0, Number(l.valor_total || 0) - (pagoPorLoc.get(l.id) || 0)), 0) * 100
  ) / 100;

  const atrasadas = ativas
    .filter((l) => l.data_entrega && String(l.data_entrega).slice(0, 10) < hoje)
    .map((l) => {
      const c = cMap.get(l.cliente_id);
      const v = vMap.get(l.veiculo_id);
      return {
        id: l.id,
        cliente_nome: c?.nome || 'Cliente',
        cliente_celular: c?.celular || null,
        veiculo_placa: v?.placa || null,
        data_entrega: formatDateBR(l.data_entrega),
        dias_atraso: diffDays(String(l.data_entrega).slice(0, 10), hoje),
        valor_total: Number(l.valor_total || 0),
      };
    });
  const valorAtrasado = Math.round(atrasadas.reduce((acc, a) => acc + a.valor_total, 0) * 100) / 100;

  const locacoesPeriodo = lList.filter((l) => {
    const dt = String(l.data_locacao || '').slice(0, 10);
    return dt >= inicio && dt <= fim;
  });

  // Ranking de carros mais locados no período (ou geral se dia vazio)
  const baseRanking = locacoesPeriodo.length > 0 ? locacoesPeriodo : lList;
  const statsCarros = new Map();
  baseRanking.forEach((l) => {
    const v = vMap.get(l.veiculo_id);
    if (!v) return;
    const prev = statsCarros.get(v.id) || {
      veiculo: `${v.marca} ${v.modelo} ${v.ano || ''}`.trim(),
      placa: v.placa || '-',
      qtd: 0,
      faturado: 0,
    };
    prev.qtd += 1;
    prev.faturado = Math.round((prev.faturado + Number(l.valor_total || 0)) * 100) / 100;
    statsCarros.set(v.id, prev);
  });
  const maisLocados = [...statsCarros.values()].sort((a, b) => b.qtd - a.qtd || b.faturado - a.faturado).slice(0, 8);

  const carrosParados = vList
    .filter((v) => v.status === 'disponivel' || v.status === 'manutencao')
    .map((v) => ({
      veiculo: `${v.marca} ${v.modelo} ${v.ano || ''}`.trim(),
      placa: v.placa || '-',
      status: v.status,
      diaria: Number(v.valor_diaria || 0),
    }));

  const lucroPorCarro = await calcularLucroPorCarro(supabase, vList, lList);

  const periodoLabel = tipo === 'dia' ? formatDateBR(ref) : `${ref.slice(5, 7)}/${ref.slice(0, 4)}`;
  return {
    tipo,
    ref,
    periodoLabel,
    periodoSlug: `${tipo}_${ref}`,
    titulo: tipo === 'dia' ? 'Fechamento Diário — Oliveira Veículos' : 'Fechamento Mensal — Oliveira Veículos',
    geradoEm: new Date().toLocaleString('pt-BR', { timeZone: 'America/Campo_Grande', dateStyle: 'short', timeStyle: 'short' }),
    recebido,
    seguros,
    saidas,
    pendente,
    saldoCaixa: fin.saldo_caixa,
    qtdLocacoesPeriodo: locacoesPeriodo.length,
    qtdAtrasadas: atrasadas.length,
    valorAtrasado,
    frota: {
      total: vList.length,
      disponiveis: vList.filter((v) => v.status === 'disponivel').length,
      locados: vList.filter((v) => v.status === 'locado').length,
      manutencao: vList.filter((v) => v.status === 'manutencao').length,
    },
    atrasadas,
    maisLocados,
    carrosParados,
    recebimentos,
    lucroPorCarro,
  };
}

// ── GET /api/muse-relatorio-pdf?tipo=dia|mes&ref=...&sig=<hmac> ──────────────
export async function handleMuseRelatorioPdf(request, response) {
  if (request.method !== 'GET') return response.status(405).json({ error: 'Use GET.' });
  const tipo = String(request.query?.tipo || 'mes').trim().toLowerCase() === 'dia' ? 'dia' : 'mes';
  const ref = String(request.query?.ref || (tipo === 'dia' ? todayISO() : todayISO().slice(0, 7))).trim();
  const sig = String(request.query?.sig || '').trim();

  const headerAuth = isAuthorizedMuse(request);
  const expectedSig = signRelatorioPdf(tipo, ref);
  const sigValid = Boolean(expectedSig && sig && safeEqual(sig, expectedSig));
  if (!headerAuth.ok && !sigValid) {
    return response.status(401).json({ error: 'Link ou token inválido para baixar o relatório.' });
  }

  try {
    const supabase = getAdminSupabase();
    const data = await buildRelatorioData(supabase, tipo, ref);
    const { buffer, filename } = generateRelatorioPdfBuffer(data);

    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    response.setHeader('Cache-Control', 'private, max-age=180');
    return response.status(200).send(buffer);
  } catch (e) {
    console.error('[muse-relatorio-pdf] erro:', e?.message || e);
    return response.status(500).json({ error: 'Erro ao gerar relatório PDF.' });
  }
}

// ── Roteador principal das rotas muse-* ──────────────────────────────────────
export default async function museRouter(endpoint, request, response) {
  if (endpoint === 'muse-contrato-pdf') {
    return handleMuseContratoPdf(request, response);
  }
  if (endpoint === 'muse-relatorio-pdf') {
    return handleMuseRelatorioPdf(request, response);
  }

  const auth = isAuthorizedMuse(request);
  if (!auth.ok) {
    return response.status(auth.status).json({ success: false, error: auth.error });
  }

  const supabase = getAdminSupabase();
  const body = request.body && typeof request.body === 'object' ? request.body : {};
  const query = request.query || {};

  try {
    // 1. GET /api/muse-resumo — painel do dia/mês (mesmo cálculo exato do Dashboard)
    if (endpoint === 'muse-resumo') {
      const hoje = todayISO();
      const inicioMes = `${hoje.slice(0, 7)}-01`;
      const [{ data: veiculos }, { data: locacoes }, { data: clientes }, { data: movsLoc }, fin] = await Promise.all([
        supabase.from('veiculos').select('id, marca, modelo, placa, ano, valor_diaria, status'),
        supabase.from('locacoes').select('id, cliente_id, veiculo_id, data_locacao, data_entrega, valor_diaria, valor_total, valor_caucao, status'),
        supabase.from('clientes').select('id, nome, documento, celular'),
        supabase.from('movimentacoes_financeiras').select('locacao_id, tipo, valor').not('locacao_id', 'is', null),
        fetchDashboardFinanceiro(supabase, inicioMes),
      ]);

      const vList = veiculos || [];
      const lList = locacoes || [];
      const cMap = new Map((clientes || []).map((c) => [c.id, c]));
      const vMap = new Map(vList.map((v) => [v.id, v]));
      const pagoPorLocResumo = new Map();
      (movsLoc || []).forEach((m) => {
        if (m.locacao_id && String(m.tipo || '').toLowerCase() === 'entrada') {
          pagoPorLocResumo.set(m.locacao_id, (pagoPorLocResumo.get(m.locacao_id) || 0) + Number(m.valor || 0));
        }
      });

      const ativas = lList.filter((l) => l.status === 'ativa');
      const atrasadas = ativas.filter((l) => l.data_entrega && String(l.data_entrega).slice(0, 10) < hoje);
      const devolucaoHoje = ativas.filter((l) => l.data_entrega && String(l.data_entrega).slice(0, 10) === hoje);

      const carrosLivresList = vList
        .filter((v) => v.status === 'disponivel')
        .map((v) => ({ id: v.id, veiculo: `${v.marca} ${v.modelo} ${v.ano || ''}`.trim(), placa: v.placa, diaria: Number(v.valor_diaria || 0) }));

      const resumoFormatado = [
        `📋 *Resumo Oliveira Veículos — ${formatDateBR(hoje)}*`,
        '',
        `💰 *Financeiro (${hoje.slice(5, 7)}/${hoje.slice(0, 4)})*`,
        `• Receita do mês: *${fin.receita_mes_formatada}*`,
        `• Receita seguros: *${fin.receita_seguros_formatada}*`,
        `• Saldo do caixa: *${fin.saldo_caixa_formatado}*`,
        '',
        `🚗 *Frota (${vList.length} veículos)*`,
        `• ✅ Livres: *${carrosLivresList.length}* | 🔑 Locados: *${vList.filter((v) => v.status === 'locado').length}* | 🔧 Manutenção: *${vList.filter((v) => v.status === 'manutencao').length}*`,
        `• 📄 Locações ativas: *${ativas.length}* | ⏰ Devolvem hoje: *${devolucaoHoje.length}* | 🚨 Atrasadas: *${atrasadas.length}*`,
        ...(carrosLivresList.length > 0
          ? ['', '🚘 *Carros livres agora:*', ...carrosLivresList.map((c) => `• ${c.veiculo} (${c.placa}) — ${formatCurrencyBRL(c.diaria)}/dia`)]
          : []),
      ].join('\n');

      return response.json({
        success: true,
        data_referencia: hoje,
        frota: {
          total: vList.length,
          disponiveis: carrosLivresList.length,
          locados: vList.filter((v) => v.status === 'locado').length,
          manutencao: vList.filter((v) => v.status === 'manutencao').length,
          carros_livres: carrosLivresList,
        },
        locacoes: {
          ativas: ativas.length,
          devolucao_hoje: devolucaoHoje.length,
          atrasadas: atrasadas.length,
          lista_atrasadas: atrasadas.map((l) => {
            const c = cMap.get(l.cliente_id);
            const v = vMap.get(l.veiculo_id);
            const entregaIso = String(l.data_entrega).slice(0, 10);
            const diasAtraso = diffDays(entregaIso, hoje);
            const valorAtrasoEstimado = Math.round(diasAtraso * Number(l.valor_diaria || 0) * 100) / 100;
            const veiculoNome = v ? `${v.marca} ${v.modelo} ${v.ano || ''}`.trim() : 'Veículo';
            const valorTotal = Number(l.valor_total || 0);
            const valorPago = Math.round((pagoPorLocResumo.get(l.id) || 0) * 100) / 100;
            const saldoPendente = Math.max(0, Math.round((valorTotal - valorPago) * 100) / 100);
            const totalEstimadoRegularizar = Math.round((saldoPendente + valorAtrasoEstimado) * 100) / 100;
            return {
              id: l.id,
              cliente_nome: c?.nome || null,
              cliente_celular: c?.celular || null,
              veiculo_id: l.veiculo_id,
              veiculo_nome: veiculoNome,
              veiculo_placa: v?.placa || null,
              data_entrega: formatDateBR(l.data_entrega),
              dias_atraso: diasAtraso,
              valor_total: valorTotal,
              valor_pago: valorPago,
              saldo_pendente: saldoPendente,
              valor_atraso_estimado: valorAtrasoEstimado,
              total_estimado_regularizar: totalEstimadoRegularizar,
              contrato_pdf_url: buildContractPdfUrl(l.id),
              mensagem_cobranca_whatsapp: buildCobrancaWhatsApp({
                clienteNome: c?.nome,
                veiculoNome,
                placa: v?.placa,
                dataEntrega: l.data_entrega,
                diasAtraso,
                saldoPendente,
                valorAtrasoEstimado,
              }),
            };
          }),
        },
        financeiro_mes: {
          mes_referencia: hoje.slice(0, 7),
          receita_mes: fin.receita_mes,
          receita_mes_formatada: fin.receita_mes_formatada,
          receita_seguros: fin.receita_seguros,
          receita_seguros_formatada: fin.receita_seguros_formatada,
          saldo_caixa: fin.saldo_caixa,
          saldo_caixa_formatado: fin.saldo_caixa_formatado,
          total_recebido_mes: fin.receita_mes,
          total_recebido_formatado: fin.receita_mes_formatada,
        },
        mensagem_formatada_whatsapp: resumoFormatado,
      });
    }

    // 1B. GET /api/muse-alertas — aviso da manhã: devoluções hoje, atrasadas com cobrança Pix, pendentes e carros livres
    if (endpoint === 'muse-alertas') {
      const hoje = todayISO();
      const inicioMes = `${hoje.slice(0, 7)}-01`;
      const [{ data: veiculos }, { data: locacoes }, { data: clientes }, { data: movsLoc }, fin] = await Promise.all([
        supabase.from('veiculos').select('id, marca, modelo, placa, ano, valor_diaria, status'),
        supabase.from('locacoes').select('id, cliente_id, veiculo_id, data_locacao, data_entrega, valor_diaria, valor_total, valor_caucao, status').order('data_entrega', { ascending: true }),
        supabase.from('clientes').select('id, nome, documento, celular'),
        supabase.from('movimentacoes_financeiras').select('locacao_id, tipo, valor').not('locacao_id', 'is', null),
        fetchDashboardFinanceiro(supabase, inicioMes),
      ]);

      const vList = veiculos || [];
      const lList = locacoes || [];
      const cMap = new Map((clientes || []).map((c) => [c.id, c]));
      const vMap = new Map(vList.map((v) => [v.id, v]));

      // Soma pagamentos recebidos por locacao_id
      const pagoPorLocacao = new Map();
      (movsLoc || []).forEach((m) => {
        if (m.locacao_id && m.tipo === 'entrada') {
          pagoPorLocacao.set(m.locacao_id, (pagoPorLocacao.get(m.locacao_id) || 0) + Number(m.valor || 0));
        }
      });

      const enrich = (l) => {
        const c = cMap.get(l.cliente_id);
        const v = vMap.get(l.veiculo_id);
        const entregaIso = String(l.data_entrega || '').slice(0, 10);
        const diasAtraso = entregaIso && entregaIso < hoje ? diffDays(entregaIso, hoje) : 0;
        const valorTotal = Number(l.valor_total || 0);
        const valorPago = Math.round((pagoPorLocacao.get(l.id) || 0) * 100) / 100;
        const saldoPendente = Math.max(0, Math.round((valorTotal - valorPago) * 100) / 100);
        const valorAtrasoEstimado = Math.round(diasAtraso * Number(l.valor_diaria || 0) * 100) / 100;
        const veiculoNome = v ? `${v.marca} ${v.modelo} ${v.ano || ''}`.trim() : 'Veículo';
        const base = {
          id: l.id,
          cliente_nome: c?.nome || 'Cliente',
          cliente_celular: c?.celular || null,
          veiculo_nome: veiculoNome,
          veiculo_placa: v?.placa || null,
          data_locacao: formatDateBR(l.data_locacao),
          data_entrega: formatDateBR(l.data_entrega),
          valor_total: valorTotal,
          valor_pago: valorPago,
          saldo_pendente: saldoPendente,
          contrato_pdf_url: buildContractPdfUrl(l.id),
        };
        if (diasAtraso > 0) {
          const totalEstimadoRegularizar = Math.round((saldoPendente + valorAtrasoEstimado) * 100) / 100;
          base.dias_atraso = diasAtraso;
          base.valor_atraso_estimado = valorAtrasoEstimado;
          base.total_estimado_regularizar = totalEstimadoRegularizar;
          base.chave_pix = CHAVE_PIX_PADRAO;
          base.mensagem_cobranca_whatsapp = buildCobrancaWhatsApp({
            clienteNome: c?.nome,
            veiculoNome,
            placa: v?.placa,
            dataEntrega: l.data_entrega,
            diasAtraso,
            saldoPendente,
            valorAtrasoEstimado,
          });
        }
        return base;
      };

      const ativas = lList.filter((l) => l.status === 'ativa');
      const devolucoesHoje = ativas.filter((l) => String(l.data_entrega || '').slice(0, 10) === hoje).map(enrich);
      const atrasadas = ativas.filter((l) => l.data_entrega && String(l.data_entrega).slice(0, 10) < hoje).map(enrich);
      const pagamentosPendentes = ativas
        .map(enrich)
        .filter((l) => l.saldo_pendente > 0);
      const carrosLivres = vList
        .filter((v) => v.status === 'disponivel')
        .map((v) => ({
          id: v.id,
          veiculo: `${v.marca} ${v.modelo} ${v.ano || ''}`.trim(),
          placa: v.placa,
          diaria: Number(v.valor_diaria || 0),
        }));

      const alertasManutencao = await calcularAlertasManutencaoKm(supabase, vList);

      const alertasFormatado = [
        `🔔 *Alertas do Dia — Oliveira Veículos (${formatDateBR(hoje)})*`,
        '',
        `⏰ *Devoluções hoje (${devolucoesHoje.length}):*`,
        ...(devolucoesHoje.length > 0
          ? devolucoesHoje.map((l) => `• #${l.id} *${l.cliente_nome}* (${l.cliente_celular || 'sem cel'}) — ${l.veiculo_nome} (${l.veiculo_placa}) — ${formatCurrencyBRL(l.valor_total)}`)
          : ['• Nenhuma devolução prevista para hoje.']),
        '',
        `🚨 *Atrasadas (${atrasadas.length}):*`,
        ...(atrasadas.length > 0
          ? atrasadas.map((l) => `• #${l.id} *${l.cliente_nome}* (${l.cliente_celular || 'sem cel'}) — ${l.veiculo_placa} — venceu ${l.data_entrega} (*${l.dias_atraso}d atraso*) — ${formatCurrencyBRL(l.valor_total)}`)
          : ['• Nenhuma locação atrasada! ✅']),
        ...(alertasManutencao.length > 0
          ? ['', `🔧 *Alertas de óleo/revisão por KM (${alertasManutencao.length}):*`, ...alertasManutencao.map((m) => `• ${m.veiculo} (${m.placa}) — KM ${m.km_atual} — *${m.motivo}*`)]
          : []),
        '',
        `🚘 *Carros livres (${carrosLivres.length}):*`,
        ...(carrosLivres.length > 0
          ? carrosLivres.map((c) => `• ${c.veiculo} (${c.placa}) — ${formatCurrencyBRL(c.diaria)}/dia`)
          : ['• Todos os carros estão locados/manutenção.']),
        '',
        `💰 *Caixa:* Receita mês *${fin.receita_mes_formatada}* | Seguros *${fin.receita_seguros_formatada}* | Saldo *${fin.saldo_caixa_formatado}*`,
      ].join('\n');

      return response.json({
        success: true,
        data_referencia: hoje,
        chave_pix: CHAVE_PIX_PADRAO,
        resumo_financeiro: fin,
        contadores: {
          devolucoes_hoje: devolucoesHoje.length,
          atrasadas: atrasadas.length,
          pagamentos_pendentes: pagamentosPendentes.length,
          alertas_manutencao_km: alertasManutencao.length,
          carros_livres: carrosLivres.length,
        },
        devolucoes_hoje: devolucoesHoje,
        atrasadas,
        pagamentos_pendentes: pagamentosPendentes,
        alertas_manutencao_km: alertasManutencao,
        carros_livres: carrosLivres,
        mensagem_formatada_whatsapp: alertasFormatado,
      });
    }

    // 2. GET /api/muse-veiculos
    if (endpoint === 'muse-veiculos') {
      let reqDb = supabase
        .from('veiculos')
        .select('id, marca, modelo, ano, placa, cor, valor_diaria, valor_veiculo, status, tipo_operacao')
        .order('status', { ascending: true })
        .order('modelo', { ascending: true });

      if (query.status) reqDb = reqDb.eq('status', String(query.status).toLowerCase());
      const { data, error } = await reqDb;
      if (error) throw error;

      const busca = String(query.busca || '').trim().toLowerCase();
      const filtered = busca
        ? (data || []).filter((v) =>
            `${v.marca} ${v.modelo} ${v.placa} ${v.cor}`.toLowerCase().includes(busca)
          )
        : (data || []);

      return response.json({ success: true, total: filtered.length, veiculos: filtered });
    }

    // 3. GET /api/muse-clientes
    if (endpoint === 'muse-clientes') {
      const busca = String(query.busca || query.nome || query.cpf || '').trim();
      const { data, error } = await supabase
        .from('clientes')
        .select('id, nome, tipo_documento, documento, celular, endereco, bairro, cidade, estado, cep, email, observacoes')
        .order('id', { ascending: false })
        .limit(500);
      if (error) throw error;

      const normText = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const bNorm = normText(busca);
      const bDigits = onlyDigits(busca);
      const filtered = busca
        ? (data || []).filter((c) => {
            const matchNome = normText(c.nome).includes(bNorm);
            const matchDoc = bDigits && onlyDigits(c.documento).includes(bDigits);
            const matchTel = bDigits && onlyDigits(c.celular).includes(bDigits);
            return matchNome || matchDoc || matchTel;
          })
        : (data || []).slice(0, 30);

      const clientes = filtered.map((c) => ({ ...c, cpf_cnpj: c.documento }));
      return response.json({ success: true, total: clientes.length, clientes });
    }

    // 4. POST /api/muse-cadastrar-cliente — valida campos faltantes e bloqueia duplicidade!
    if (endpoint === 'muse-cadastrar-cliente') {
      if (request.method !== 'POST') return response.status(405).json({ error: 'Use POST.' });

      const nome = String(body.nome || '').trim();
      const cpfRaw = String(body.cpf_cnpj || body.cpf || body.documento || '').trim();
      const cpfDigits = onlyDigits(cpfRaw);
      const celular = String(body.celular || body.telefone || body.whatsapp || '').trim();
      const endereco = String(body.endereco || '').trim();

      const camposFaltantes = [];
      if (!nome) camposFaltantes.push('nome completo');
      if (cpfDigits.length !== 11 && cpfDigits.length !== 14) camposFaltantes.push('CPF (11 dígitos) ou CNPJ (14 dígitos)');
      if (onlyDigits(celular).length < 10) camposFaltantes.push('celular/WhatsApp com DDD');
      if (!endereco) camposFaltantes.push('endereço completo (rua e número)');

      if (camposFaltantes.length > 0) {
        const msgFalta = [
          `⚠️ *Faltam dados para cadastrar o cliente:*`,
          ...camposFaltantes.map((c) => `• ${c}`),
          '',
          `Me envie os dados que faltaram para concluir o cadastro.`,
        ].join('\n');
        return response.status(400).json({
          success: false,
          incompleto: true,
          campos_faltantes: camposFaltantes,
          mensagem: `Faltam dados obrigatórios para cadastrar o cliente: ${camposFaltantes.join(', ')}. Peça esses dados antes de cadastrar.`,
          mensagem_formatada_whatsapp: msgFalta,
        });
      }

      // Verifica se já existe no banco (por CPF/CNPJ ou por nome completo igual) para nunca duplicar
      const { data: existentes, error: errExist } = await supabase
        .from('clientes')
        .select('id, nome, tipo_documento, documento, celular, endereco, bairro, cidade, estado, cep, email, observacoes')
        .limit(2000);
      if (errExist) throw errExist;

      const normNome = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      const nomeAlvo = normNome(nome);
      const jaExistePorDoc = (existentes || []).find((c) => onlyDigits(c.documento) === cpfDigits);
      const jaExistePorNome = !jaExistePorDoc
        ? (existentes || []).find((c) => normNome(c.nome) === nomeAlvo)
        : null;
      const jaExiste = jaExistePorDoc || jaExistePorNome;

      if (jaExiste && !body.atualizar_se_existir) {
        const motivo = jaExistePorDoc ? 'mesmo CPF/CNPJ' : 'mesmo nome completo';
        const msgDup = [
          `ℹ️ *Cliente já cadastrado (${motivo})*`,
          `👤 Nome: *${jaExiste.nome}* (ID #${jaExiste.id})`,
          `🪪 Documento: ${jaExiste.documento || 'não informado'}`,
          `📱 Celular: ${jaExiste.celular || 'não informado'}`,
          `✅ Não foi criado cadastro duplicado.`,
        ].join('\n');
        return response.json({
          success: true,
          ja_cadastrado: true,
          motivo_duplicidade: motivo,
          cliente: { ...jaExiste, cpf_cnpj: jaExiste.documento },
          mensagem: `Cliente já cadastrado (${motivo}): ${jaExiste.nome} (ID ${jaExiste.id}, ${jaExiste.documento || 'sem doc'}). Não foi criado duplicado.`,
          mensagem_formatada_whatsapp: msgDup,
        });
      }

      const obsParts = [];
      if (body.observacoes) obsParts.push(String(body.observacoes).trim());
      if (body.cnh_numero) obsParts.push(`CNH: ${String(body.cnh_numero).trim()}`);
      if (body.foto_cnh_url) obsParts.push(`Foto CNH: ${String(body.foto_cnh_url).trim()}`);
      obsParts.push(auditStamp(body.responsavel));

      const guard = requireTwoStepConfirmation(
        'muse-cadastrar-cliente',
        body,
        `${cpfDigits}:${nome.toLowerCase()}`,
        `👤 *${jaExiste ? 'Atualizar' : 'Cadastrar'} cliente:* ${nome}\n🪪 ${cpfDigits.length === 14 ? 'CNPJ' : 'CPF'}: ${formatCpfCnpj(cpfDigits)}\n📱 Celular: ${celular}\n📍 Endereço: ${endereco}`
      );
      if (guard) return response.status(200).json(guard);

      const payload = {
        nome,
        tipo_documento: cpfDigits.length === 14 ? 'CNPJ' : 'CPF',
        documento: formatCpfCnpj(cpfDigits),
        celular,
        endereco,
        bairro: String(body.bairro || '').trim() || null,
        cidade: String(body.cidade || 'Naviraí').trim(),
        estado: String(body.estado || 'MS').trim().toUpperCase().slice(0, 2),
        cep: String(body.cep || '').trim() || null,
        email: String(body.email || '').trim() || '',
        observacoes: obsParts.join(' | ') || null,
      };

      const { data: saved, error } = jaExiste
        ? await supabase.from('clientes').update(payload).eq('id', jaExiste.id).select().single()
        : await supabase.from('clientes').insert(payload).select().single();

      if (error) throw error;

      const msgCad = [
        `✅ *Cliente ${jaExiste ? 'Atualizado' : 'Cadastrado'} — Oliveira Veículos*`,
        `👤 Nome: *${saved.nome}* (ID #${saved.id})`,
        `🪪 ${saved.tipo_documento || 'CPF'}: ${saved.documento || '-'}`,
        `📱 Celular: ${saved.celular || '-'}`,
        `📍 Endereço: ${saved.endereco || '-'}${saved.cidade ? `, ${saved.cidade}/${saved.estado || 'MS'}` : ''}`,
      ].join('\n');

      return response.status(jaExiste ? 200 : 201).json({
        success: true,
        atualizado: Boolean(jaExiste),
        cliente: { ...saved, cpf_cnpj: saved.documento },
        mensagem: jaExiste
          ? `Cadastro do cliente ${saved.nome} (ID ${saved.id}) atualizado com sucesso.`
          : `Cliente ${saved.nome} cadastrado com sucesso (ID ${saved.id}).`,
        mensagem_formatada_whatsapp: msgCad,
      });
    }

    // 5. GET /api/muse-locacoes
    if (endpoint === 'muse-locacoes') {
      const hoje = todayISO();
      let reqDb = supabase
        .from('locacoes')
        .select('id, cliente_id, veiculo_id, data_locacao, data_entrega, valor_diaria, valor_total, valor_caucao, valor_seguro, status, observacoes, created_at')
        .order('id', { ascending: false })
        .limit(50);

      if (query.status) reqDb = reqDb.eq('status', String(query.status).toLowerCase());
      const { data: locacoes, error } = await reqDb;
      if (error) throw error;

      const [{ data: clientes }, { data: veiculos }] = await Promise.all([
        supabase.from('clientes').select('id, nome, documento, celular'),
        supabase.from('veiculos').select('id, marca, modelo, placa, ano'),
      ]);

      const cMap = new Map((clientes || []).map((c) => [c.id, c]));
      const vMap = new Map((veiculos || []).map((v) => [v.id, v]));

      let list = (locacoes || []).map((l) => {
        const c = cMap.get(l.cliente_id);
        const v = vMap.get(l.veiculo_id);
        const entregaIso = String(l.data_entrega || '').slice(0, 10);
        const atrasada = l.status === 'ativa' && entregaIso && entregaIso < hoje;
        return {
          ...l,
          cliente_nome: c?.nome || null,
          cliente_celular: c?.celular || null,
          veiculo_nome: v ? `${v.marca} ${v.modelo} ${v.ano || ''}`.trim() : null,
          veiculo_placa: v?.placa || null,
          atrasada,
          contrato_pdf_url: buildContractPdfUrl(l.id),
        };
      });

      if (query.atrasadas === 'true') list = list.filter((l) => l.atrasada);
      if (query.hoje === 'true') list = list.filter((l) => String(l.data_entrega || '').slice(0, 10) === hoje);
      if (query.busca) {
        const b = String(query.busca).toLowerCase();
        list = list.filter((l) =>
          `${l.cliente_nome || ''} ${l.veiculo_nome || ''} ${l.veiculo_placa || ''}`.toLowerCase().includes(b)
        );
      }

      return response.json({ success: true, total: list.length, locacoes: list });
    }

    // 6. POST /api/muse-criar-locacao — cria locação + retorna link do PDF do contrato
    if (endpoint === 'muse-criar-locacao') {
      if (request.method !== 'POST') return response.status(405).json({ error: 'Use POST.' });

      const dataLocacao = parseDateISO(body.data_locacao || todayISO());
      const dataEntrega = parseDateISO(body.data_entrega);
      const faltando = [];

      // Resolve cliente por id, cpf ou nome
      let cliente = null;
      if (body.cliente_id) {
        const { data } = await supabase.from('clientes').select('*').eq('id', body.cliente_id).maybeSingle();
        cliente = data;
      } else if (body.cliente_cpf_cnpj || body.cliente_cpf || body.cliente_nome) {
        const { data: todos } = await supabase.from('clientes').select('*').limit(500);
        const cpfD = onlyDigits(body.cliente_cpf_cnpj || body.cliente_cpf);
        const nomeB = String(body.cliente_nome || '').trim().toLowerCase();
        cliente = (todos || []).find((c) =>
          (cpfD && onlyDigits(c.documento || c.cpf_cnpj) === cpfD) ||
          (nomeB && String(c.nome || '').toLowerCase().includes(nomeB))
        );
      }
      if (!cliente) faltando.push('cliente cadastrado (informe cliente_id, CPF ou cadastre primeiro)');

      // Resolve veículo por id ou placa/modelo
      let veiculo = null;
      if (body.veiculo_id) {
        const { data } = await supabase.from('veiculos').select('*').eq('id', body.veiculo_id).maybeSingle();
        veiculo = data;
      } else if (body.placa || body.veiculo) {
        const { data: todosV } = await supabase
          .from('veiculos')
          .select('id, marca, modelo, ano, placa, cor, valor_diaria, valor_veiculo, status')
          .limit(200);
        const placaClean = String(body.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const buscaV = String(body.veiculo || '').trim().toLowerCase();
        veiculo = (todosV || []).find((v) =>
          (placaClean && String(v.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === placaClean) ||
          (buscaV && `${v.marca} ${v.modelo} ${v.placa}`.toLowerCase().includes(buscaV))
        );
      }
      if (!veiculo) faltando.push('veículo válido (informe veiculo_id ou placa)');
      if (!dataLocacao) faltando.push('data de saída (data_locacao)');
      if (!dataEntrega) faltando.push('data prevista de devolução (data_entrega)');

      if (faltando.length > 0) {
        return response.status(400).json({
          success: false,
          incompleto: true,
          campos_faltantes: faltando,
          mensagem: `Faltam dados para abrir a locação: ${faltando.join(', ')}.`,
        });
      }

      if (veiculo.status === 'locado' && !body.forcar) {
        return response.status(409).json({
          success: false,
          error: `O veículo ${veiculo.marca} ${veiculo.modelo} (${veiculo.placa}) já está com status LOCADO.`,
        });
      }

      // Checagem de conflito de datas no calendário de locações ativas desse veículo
      if (!body.forcar) {
        const { data: conflitos } = await supabase
          .from('locacoes')
          .select('id, data_locacao, data_entrega, cliente_id')
          .eq('veiculo_id', veiculo.id)
          .eq('status', 'ativa')
          .lte('data_locacao', dataEntrega)
          .gte('data_entrega', dataLocacao);

        if (conflitos && conflitos.length > 0) {
          const c = conflitos[0];
          return response.status(409).json({
            success: false,
            conflito_agenda: true,
            locacao_conflitante: c,
            error: `Conflito de agenda: o veículo ${veiculo.placa} já tem a locação ativa #${c.id} de ${formatDateBR(c.data_locacao)} a ${formatDateBR(c.data_entrega)}.`,
          });
        }
      }

      const dias = diffDays(dataLocacao, dataEntrega);
      const valorDiaria = Number(body.valor_diaria ?? veiculo.valor_diaria ?? 0);
      if (!(valorDiaria > 0)) {
        return response.status(400).json({
          success: false,
          incompleto: true,
          campos_faltantes: ['valor_diaria'],
          mensagem: 'Informe o valor da diária (valor_diaria).',
        });
      }
      const valorTotal = Number(body.valor_total ?? (valorDiaria * dias));
      const valorCaucao = Number(body.valor_caucao ?? 0);
      const valorSeguro = Number(body.valor_seguro ?? 0);

      const obsParts = [];
      if (body.observacoes) obsParts.push(String(body.observacoes).trim());
      if (body.km_saida) obsParts.push(`KM saída: ${body.km_saida}`);
      obsParts.push(auditStamp(body.responsavel));

      const riscoCliente = await verificarRiscoCliente(supabase, cliente, todayISO());
      const avisoRisco = riscoCliente.tem_risco
        ? `\n🚨 *ATENÇÃO — ALERTA DE RISCO DO CLIENTE:*\n${riscoCliente.alertas.map((a) => `• ${a}`).join('\n')}`
        : '';

      const guardLoc = requireTwoStepConfirmation(
        'muse-criar-locacao',
        body,
        `${cliente.id}:${veiculo.id}:${dataLocacao}:${dataEntrega}:${valorTotal}`,
        `🚗 *Abrir nova locação:*\n👤 Cliente: *${cliente.nome}*\n🚘 Veículo: *${veiculo.marca} ${veiculo.modelo}* (${veiculo.placa})\n📅 Período: ${formatDateBR(dataLocacao)} a ${formatDateBR(dataEntrega)} (${dias} dia(s))\n💰 Total: *${formatCurrencyBRL(valorTotal)}* (diária ${formatCurrencyBRL(valorDiaria)})${valorCaucao > 0 ? ` | Caução: ${formatCurrencyBRL(valorCaucao)}` : ''}${avisoRisco}`
      );
      if (guardLoc) return response.status(200).json({ ...guardLoc, risco_cliente: riscoCliente });

      const { data: created, error } = await supabase
        .from('locacoes')
        .insert({
          cliente_id: cliente.id,
          veiculo_id: veiculo.id,
          data_locacao: dataLocacao,
          data_entrega: dataEntrega,
          valor_diaria: valorDiaria,
          valor_total: valorTotal,
          valor_caucao: valorCaucao,
          valor_seguro: valorSeguro,
          status: 'ativa',
          observacoes: obsParts.join(' | ') || null,
        })
        .select()
        .single();

      if (error) throw error;

      await supabase.from('veiculos').update({ status: 'locado' }).eq('id', veiculo.id);

      const contratoPdfUrl = buildContractPdfUrl(created.id);
      const reciboAbertura = [
        `✅ *LOCAÇÃO CONFIRMADA — OLIVEIRA VEÍCULOS*`,
        `🔹 Contrato: *#${created.id}*`,
        `👤 Cliente: *${cliente.nome}*`,
        `🚗 Veículo: *${veiculo.marca} ${veiculo.modelo}* (${veiculo.placa})`,
        `📅 Período: *${formatDateBR(dataLocacao)}* a *${formatDateBR(dataEntrega)}* (${dias} dia(s))`,
        `💰 Valor total: *${formatCurrencyBRL(valorTotal)}* (diária ${formatCurrencyBRL(valorDiaria)})${valorCaucao > 0 ? `\n🔒 Caução: *${formatCurrencyBRL(valorCaucao)}*` : ''}`,
        `📄 Contrato PDF: ${contratoPdfUrl}`,
      ].join('\n');

      return response.status(201).json({
        success: true,
        locacao: created,
        cliente: { id: cliente.id, nome: cliente.nome, celular: cliente.celular },
        veiculo: { id: veiculo.id, nome: `${veiculo.marca} ${veiculo.modelo}`, placa: veiculo.placa },
        dias,
        valor_total_formatado: formatCurrencyBRL(valorTotal),
        contrato_pdf_url: contratoPdfUrl,
        recibo_whatsapp: reciboAbertura,
        mensagem_formatada_whatsapp: reciboAbertura,
        mensagem: `Locação #${created.id} criada para ${cliente.nome} (${veiculo.marca} ${veiculo.modelo} ${veiculo.placa}, ${dias} dia(s), total ${formatCurrencyBRL(valorTotal)}). Link do contrato PDF pronto: ${contratoPdfUrl}`,
      });
    }

    // 7. POST /api/muse-finalizar-locacao — devolução + cálculo de atraso + pagamento opcional
    if (endpoint === 'muse-finalizar-locacao') {
      if (request.method !== 'POST') return response.status(405).json({ error: 'Use POST.' });
      const locacaoId = body.locacao_id || body.id;
      if (!locacaoId) return response.status(400).json({ error: 'Informe locacao_id.' });

      const full = await fetchLocacaoCompleta(supabase, locacaoId);
      if (!full) return response.status(404).json({ error: `Locação #${locacaoId} não encontrada.` });

      const dataDev = parseDateISO(body.data_devolucao || todayISO());
      const prevista = String(full.locacao.data_entrega || '').slice(0, 10);
      let diasAtraso = 0;
      let valorAtraso = 0;
      if (prevista && dataDev && dataDev > prevista) {
        diasAtraso = diffDays(prevista, dataDev);
        valorAtraso = Math.round(diasAtraso * Number(full.locacao.valor_diaria || 0) * 100) / 100;
      }

      const obsExtra = [];
      if (full.locacao.observacoes) obsExtra.push(full.locacao.observacoes);
      if (body.km_devolucao) obsExtra.push(`KM devolução: ${body.km_devolucao}`);
      if (body.avarias) obsExtra.push(`Avarias: ${body.avarias}`);
      if (diasAtraso > 0) obsExtra.push(`Atraso: ${diasAtraso} dia(s) (${formatCurrencyBRL(valorAtraso)})`);
      obsExtra.push(auditStamp(body.responsavel));

      const novoTotal = Number(body.valor_final ?? (Number(full.locacao.valor_total || 0) + valorAtraso));

      const guardFin = requireTwoStepConfirmation(
        'muse-finalizar-locacao',
        body,
        `${locacaoId}:${dataDev}:${novoTotal}`,
        `✅ *Finalizar devolução da Locação #${locacaoId}:*\n👤 Cliente: *${full.cliente?.nome || ''}*\n🚗 Veículo: *${full.veiculo?.placa || ''}* → volta para *${body.enviar_manutencao ? 'MANUTENÇÃO' : 'DISPONÍVEL'}*\n📅 Devolução: ${formatDateBR(dataDev)}${diasAtraso > 0 ? ` (${diasAtraso}d atraso = +${formatCurrencyBRL(valorAtraso)})` : ''}\n💰 Valor final: *${formatCurrencyBRL(novoTotal)}*`
      );
      if (guardFin) return response.status(200).json(guardFin);

      const { data: updated, error } = await supabase
        .from('locacoes')
        .update({
          status: 'finalizada',
          valor_total: novoTotal,
          observacoes: obsExtra.join(' | ') || null,
        })
        .eq('id', locacaoId)
        .select()
        .single();
      if (error) throw error;

      let statusVeiculoInfo = null;
      if (full.veiculo?.id) {
        statusVeiculoInfo = await updateVehicleStatusSafely(
          supabase,
          full.veiculo.id,
          locacaoId,
          { enviarManutencao: Boolean(body.enviar_manutencao) }
        );
      }

      let pagamentoRegistrado = null;
      if (body.registrar_pagamento || body.forma_pagamento) {
        const valorPago = Number(body.valor_pago ?? novoTotal);
        const forma = String(body.forma_pagamento || 'Pix').trim();
        const recebidoPor = String(body.recebido_por || body.responsavel || 'Equipe').trim();
        const { data: mov } = await supabase
          .from('movimentacoes_financeiras')
          .insert({
            tipo: 'entrada',
            categoria: 'locacao',
            descricao: `Locação #${locacaoId} - ${full.cliente?.nome || 'Cliente'} (${full.veiculo?.placa || ''}) [${forma} | Recebido por: ${recebidoPor}]`,
            valor: valorPago,
            data_movimentacao: dataDev,
            locacao_id: Number(locacaoId),
            cliente_id: full.cliente?.id || null,
          })
          .select()
          .single();
        pagamentoRegistrado = mov || { valor: valorPago, forma, recebido_por: recebidoPor };
      }

      const avisoStatusVeiculo = statusVeiculoInfo?.mantidoLocado
        ? `\n⚠️ ${statusVeiculoInfo.motivo}`
        : '';
      const reciboWhatsApp = `✅ *RECIBO DE DEVOLUÇÃO — OLIVEIRA VEÍCULOS*\nCliente: ${full.cliente?.nome || ''}\nVeículo: ${full.veiculo?.marca || ''} ${full.veiculo?.modelo || ''} (${full.veiculo?.placa || ''})\nPeríodo: ${formatDateBR(full.locacao.data_locacao)} a ${formatDateBR(dataDev)}\n${diasAtraso > 0 ? `Dias extras: ${diasAtraso} (${formatCurrencyBRL(valorAtraso)})\n` : ''}Total: *${formatCurrencyBRL(novoTotal)}*\n${body.forma_pagamento ? `Pagamento: ${body.forma_pagamento}\n` : ''}Obrigado pela preferência!${avisoStatusVeiculo}`;

      return response.json({
        success: true,
        locacao: updated,
        dias_atraso: diasAtraso,
        valor_atraso: valorAtraso,
        total_final: novoTotal,
        veiculo_status: statusVeiculoInfo?.status || null,
        veiculo_status_mantido: statusVeiculoInfo?.mantidoLocado ? 'locado' : null,
        outras_locacoes_ativas: statusVeiculoInfo?.outras_locacoes_ativas || [],
        motivo_status_veiculo: statusVeiculoInfo?.motivo || null,
        pagamento_registrado: pagamentoRegistrado,
        recibo_whatsapp: reciboWhatsApp,
        mensagem_formatada_whatsapp: reciboWhatsApp,
      });
    }

    // 8. POST /api/muse-registrar-pagamento — suporta aluguel, parcial, caucao, devolucao_caucao, multa, avaria, seguro
    if (endpoint === 'muse-registrar-pagamento') {
      if (request.method !== 'POST') return response.status(405).json({ error: 'Use POST.' });
      const valor = Number(body.valor || 0);
      if (!(valor > 0)) return response.status(400).json({ error: 'Informe um valor positivo.' });

      const tipoLancamento = String(body.tipo_lancamento || body.categoria || 'aluguel').trim().toLowerCase();
      const mapTipo = {
        aluguel: { tipo: 'entrada', categoria: 'locacao', rotulo: 'Aluguel' },
        locacao: { tipo: 'entrada', categoria: 'locacao', rotulo: 'Aluguel' },
        parcial: { tipo: 'entrada', categoria: 'parcial', rotulo: 'Pagamento Parcial' },
        caucao: { tipo: 'entrada', categoria: 'caucao', rotulo: 'Caução Recebida' },
        devolucao_caucao: { tipo: 'saida', categoria: 'devolucao_caucao', rotulo: 'Devolução de Caução' },
        multa: { tipo: 'entrada', categoria: 'multa', rotulo: 'Multa' },
        avaria: { tipo: 'entrada', categoria: 'avaria', rotulo: 'Avaria' },
        seguro: { tipo: 'entrada', categoria: 'seguro', rotulo: 'Seguro' },
      };
      const cfg = mapTipo[tipoLancamento] || mapTipo.aluguel;

      const forma = String(body.forma_pagamento || 'Pix').trim();
      const recebidoPor = String(body.recebido_por || body.responsavel || 'Equipe').trim();
      const dataPag = parseDateISO(body.data || todayISO());
      const locacaoId = body.locacao_id ? Number(body.locacao_id) : null;
      const fullLoc = locacaoId ? await fetchLocacaoCompleta(supabase, locacaoId) : null;
      const clienteId = body.cliente_id ? Number(body.cliente_id) : (fullLoc?.cliente?.id || null);
      const descricaoBase = String(
        body.descricao ||
        (locacaoId
          ? `${cfg.rotulo} — Locação #${locacaoId}${fullLoc?.cliente?.nome ? ` (${fullLoc.cliente.nome})` : ''}`
          : cfg.rotulo)
      ).trim();

      const guardPag = requireTwoStepConfirmation(
        'muse-registrar-pagamento',
        body,
        `${locacaoId || 0}:${tipoLancamento}:${valor}:${dataPag}`,
        `💰 *Registrar ${cfg.rotulo}:*\n📋 ${descricaoBase}\n💵 Valor: *${formatCurrencyBRL(valor)}* (${forma})\n📅 Data: ${formatDateBR(dataPag)}\n👤 Responsável: ${recebidoPor}`
      );
      if (guardPag) return response.status(200).json(guardPag);

      const { data: mov, error } = await supabase
        .from('movimentacoes_financeiras')
        .insert({
          tipo: cfg.tipo,
          categoria: cfg.categoria,
          descricao: `${descricaoBase} [${forma} | ${cfg.tipo === 'saida' ? 'Pago por' : 'Recebido por'}: ${recebidoPor}] ${auditStamp(recebidoPor)}`,
          valor,
          data_movimentacao: dataPag,
          locacao_id: locacaoId,
          cliente_id: clienteId,
          observacoes: body.observacoes ? String(body.observacoes).trim() : null,
        })
        .select()
        .single();
      if (error) throw error;

      const saldoLocacao = fullLoc?.locacao ? await calcularSaldoLocacao(supabase, fullLoc.locacao) : null;
      const reciboWhatsApp = [
        `✅ *RECIBO — OLIVEIRA VEÍCULOS*`,
        `🔹 Tipo: *${cfg.rotulo}*`,
        `📋 Referente: ${descricaoBase}`,
        `💰 Valor: *${formatCurrencyBRL(valor)}* (${forma})`,
        `📅 Data: ${formatDateBR(dataPag)}`,
        `👤 ${cfg.tipo === 'saida' ? 'Devolvido por' : 'Recebido por'}: ${recebidoPor}`,
        ...(saldoLocacao
          ? [`📊 Saldo devedor da locação #${locacaoId}: *${formatCurrencyBRL(saldoLocacao.saldo_devedor)}*${saldoLocacao.caucao_retida > 0 ? ` | Caução retida: ${formatCurrencyBRL(saldoLocacao.caucao_retida)}` : ''}`]
          : []),
      ].join('\n');

      return response.status(201).json({
        success: true,
        tipo_lancamento: tipoLancamento,
        movimentacao: mov,
        saldo_locacao: saldoLocacao,
        recibo_whatsapp: reciboWhatsApp,
        mensagem_formatada_whatsapp: reciboWhatsApp,
      });
    }

    // 8B. GET /api/muse-saldo-locacao?id=<locacao_id> — saldo devedor e histórico de pagamentos da locação
    if (endpoint === 'muse-saldo-locacao') {
      const locacaoId = query.id || query.locacao_id;
      if (!locacaoId) return response.status(400).json({ error: 'Informe id da locação.' });
      const full = await fetchLocacaoCompleta(supabase, locacaoId);
      if (!full) return response.status(404).json({ error: `Locação #${locacaoId} não encontrada.` });

      const saldo = await calcularSaldoLocacao(supabase, full.locacao);
      const msg = [
        `💰 *Saldo da Locação #${locacaoId} — Oliveira Veículos*`,
        `👤 Cliente: *${full.cliente?.nome || 'Cliente'}*`,
        `🚗 Veículo: *${full.veiculo?.marca || ''} ${full.veiculo?.modelo || ''}* (${full.veiculo?.placa || ''})`,
        `• Valor do contrato: *${formatCurrencyBRL(saldo.valor_contrato)}*`,
        `• Total pago: *${formatCurrencyBRL(saldo.total_pago)}*`,
        `• Saldo devedor: *${formatCurrencyBRL(saldo.saldo_devedor)}*`,
        ...(saldo.caucao_recebida > 0 || saldo.caucao_prevista > 0
          ? [`• Caução: recebida ${formatCurrencyBRL(saldo.caucao_recebida)} | devolvida ${formatCurrencyBRL(saldo.caucao_devolvida)} | retida *${formatCurrencyBRL(saldo.caucao_retida)}*`]
          : []),
      ].join('\n');

      return response.json({
        success: true,
        saldo_locacao: saldo,
        mensagem_formatada_whatsapp: msg,
      });
    }

    // 8C. POST /api/muse-registrar-vistoria — foto do carro na saída ou devolução + km + avarias
    if (endpoint === 'muse-registrar-vistoria') {
      if (request.method !== 'POST') return response.status(405).json({ error: 'Use POST.' });
      const locacaoId = body.locacao_id ? Number(body.locacao_id) : null;
      const full = locacaoId ? await fetchLocacaoCompleta(supabase, locacaoId) : null;

      let veiculo = full?.veiculo || null;
      if (!veiculo && (body.veiculo_id || body.placa)) {
        if (body.veiculo_id) {
          const { data } = await supabase.from('veiculos').select('*').eq('id', body.veiculo_id).maybeSingle();
          veiculo = data;
        } else if (body.placa) {
          const { data: todosV } = await supabase
            .from('veiculos')
            .select('id, marca, modelo, ano, placa, cor, status')
            .limit(200);
          const pClean = String(body.placa).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
          veiculo = (todosV || []).find((v) => String(v.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === pClean);
        }
      }
      if (!veiculo) {
        return response.status(400).json({ success: false, error: 'Informe locacao_id ou placa/veiculo_id válido.' });
      }

      const rawTipo = String(body.tipo_vistoria || 'retirada').trim().toLowerCase();
      const tipoVistoria = rawTipo.includes('dev') || rawTipo.includes('entrada') ? 'devolucao' : 'retirada';
      const fotos = Array.isArray(body.fotos)
        ? body.fotos.filter(Boolean)
        : (body.foto_url ? [String(body.foto_url)] : []);

      const guardVist = requireTwoStepConfirmation(
        'muse-registrar-vistoria',
        body,
        `${locacaoId || 0}:${veiculo.id}:${tipoVistoria}:${body.quilometragem ?? ''}`,
        `📸 *Registrar vistoria de ${tipoVistoria === 'devolucao' ? 'Devolução' : 'Saída'}:*\n🚗 Veículo: *${veiculo.marca} ${veiculo.modelo}* (${veiculo.placa})\n🛣️ KM: ${body.quilometragem ?? 'não informado'} | Fotos: ${fotos.length}\n⚠️ Avarias: ${body.avarias || 'Nenhuma'}`
      );
      if (guardVist) return response.status(200).json(guardVist);

      const { data: vistoria, error } = await supabase
        .from('vistorias')
        .insert({
          locacao_id: locacaoId,
          veiculo_id: veiculo.id,
          cliente_id: full?.cliente?.id || (body.cliente_id ? Number(body.cliente_id) : null),
          tipo_vistoria: tipoVistoria,
          placa: veiculo.placa || String(body.placa || ''),
          modelo: `${veiculo.marca || ''} ${veiculo.modelo || ''}`.trim(),
          cor: veiculo.cor || '',
          quilometragem: body.quilometragem !== undefined && body.quilometragem !== null ? Number(body.quilometragem) : null,
          nivel_combustivel: body.nivel_combustivel || 'cheio',
          nome_condutor: body.nome_condutor || full?.cliente?.nome || null,
          data_vistoria: parseDateISO(body.data_vistoria || todayISO()),
          avarias: body.avarias ? String(body.avarias).trim() : null,
          observacoes: [body.observacoes ? String(body.observacoes).trim() : '', auditStamp(body.responsavel || body.nome_vistoriador)].filter(Boolean).join(' | ') || null,
          fotos,
          nome_vistoriador: String(body.responsavel || body.nome_vistoriador || 'Equipe').trim(),
        })
        .select()
        .single();
      if (error) throw error;

      const msg = [
        `📸 *Vistoria de ${tipoVistoria === 'devolucao' ? 'Devolução' : 'Saída'} Registrada — #${vistoria.id}*`,
        `🚗 Veículo: *${veiculo.marca} ${veiculo.modelo}* (${veiculo.placa})`,
        ...(locacaoId ? [`📄 Locação: *#${locacaoId}* — ${full?.cliente?.nome || ''}`] : []),
        ...(vistoria.quilometragem !== null ? [`🛣️ KM: *${vistoria.quilometragem}*`] : []),
        `⛽ Combustível: ${vistoria.nivel_combustivel}`,
        `📷 Fotos registradas: *${fotos.length}*`,
        `⚠️ Avarias: ${vistoria.avarias || 'Nenhuma informada'}`,
      ].join('\n');

      return response.status(201).json({
        success: true,
        vistoria,
        mensagem_formatada_whatsapp: msg,
      });
    }

    // 8D. GET /api/muse-relatorio?tipo=dia|mes&ref=YYYY-MM-DD|YYYY-MM — fechamento + link do PDF bonito
    if (endpoint === 'muse-relatorio') {
      const data = await buildRelatorioData(supabase, query.tipo, query.ref || query.mes || query.data);
      const pdfUrl = buildRelatorioPdfUrl(data.tipo, data.ref);
      const msg = [
        `📊 *${data.titulo} (${data.periodoLabel})*`,
        '',
        `💰 *Financeiro:*`,
        `• Recebido: *${formatCurrencyBRL(data.recebido)}* (Seguros: ${formatCurrencyBRL(data.seguros)})`,
        `• Pendente (ativas): *${formatCurrencyBRL(data.pendente)}*`,
        `• Atrasadas: *${data.qtdAtrasadas}* (${formatCurrencyBRL(data.valorAtrasado)})`,
        `• Saldo caixa: *${formatCurrencyBRL(data.saldoCaixa)}*`,
        '',
        `🚗 *Frota:* ${data.frota.disponiveis} livres | ${data.frota.locados} locados | ${data.frota.manutencao} manutenção`,
        ...(data.maisLocados.length > 0
          ? ['', `🏆 *Mais locados:*`, ...data.maisLocados.slice(0, 3).map((v) => `• ${v.veiculo} (${v.placa}) — ${v.qtd}x (${formatCurrencyBRL(v.faturado)})`)]
          : []),
        '',
        `📄 *Relatório PDF completo:* ${pdfUrl}`,
      ].join('\n');

      return response.json({
        success: true,
        relatorio: {
          tipo: data.tipo,
          periodo: data.periodoLabel,
          recebido: data.recebido,
          seguros: data.seguros,
          saidas: data.saidas,
          pendente: data.pendente,
          saldo_caixa: data.saldoCaixa,
          qtd_locacoes_periodo: data.qtdLocacoesPeriodo,
          qtd_atrasadas: data.qtdAtrasadas,
          valor_atrasado: data.valorAtrasado,
          frota: data.frota,
          mais_locados: data.maisLocados,
          carros_parados: data.carrosParados,
        },
        relatorio_pdf_url: pdfUrl,
        mensagem_formatada_whatsapp: msg,
      });
    }

    // 9. DELETE ou POST /api/muse-excluir-locacao — exclusão exige confirmação em 2 etapas
    if (endpoint === 'muse-excluir-locacao') {
      const locacaoId = query.id || body.locacao_id || body.id;
      if (!locacaoId) return response.status(400).json({ error: 'Informe locacao_id.' });

      const full = await fetchLocacaoCompleta(supabase, locacaoId);
      if (!full) return response.status(404).json({ error: `Locação #${locacaoId} não encontrada.` });

      const confirmPayload = {
        confirmacao: body.confirmacao ?? query.confirmacao,
        codigo_confirmacao: body.codigo_confirmacao ?? query.codigo_confirmacao,
      };
      const guardDel = requireTwoStepConfirmation(
        'muse-excluir-locacao',
        confirmPayload,
        `${locacaoId}`,
        `🗑️ *Excluir permanentemente a Locação #${locacaoId}:*\n👤 Cliente: *${full.cliente?.nome || ''}*\n🚗 Veículo: *${full.veiculo?.marca || ''} ${full.veiculo?.modelo || ''}* (${full.veiculo?.placa || ''})\n💰 Valor: ${formatCurrencyBRL(full.locacao.valor_total)}`,
        true
      );
      if (guardDel) return response.status(200).json(guardDel);

      const { error } = await supabase.from('locacoes').delete().eq('id', locacaoId);
      if (error) throw error;

      let statusVeiculoDel = null;
      if (full.veiculo?.id) {
        statusVeiculoDel = await updateVehicleStatusSafely(supabase, full.veiculo.id, locacaoId);
      }

      const infoCarroDel = full.veiculo
        ? (statusVeiculoDel?.mantidoLocado
            ? ` (${statusVeiculoDel.motivo})`
            : ` e veículo *${full.veiculo.placa}* liberado`)
        : '';
      const msgDel = `🗑️ Locação *#${locacaoId}* excluída com sucesso${infoCarroDel}. ${auditStamp(body.responsavel)}`;
      return response.json({
        success: true,
        veiculo_status: statusVeiculoDel?.status || null,
        veiculo_status_mantido: statusVeiculoDel?.mantidoLocado ? 'locado' : null,
        outras_locacoes_ativas: statusVeiculoDel?.outras_locacoes_ativas || [],
        motivo_status_veiculo: statusVeiculoDel?.motivo || null,
        mensagem: msgDel,
        mensagem_formatada_whatsapp: msgDel,
      });
    }

    // 10. GET /api/muse-rastrear-multa?placa=...&data=YYYY-MM-DD&valor=...&descricao=...
    if (endpoint === 'muse-rastrear-multa') {
      const placaClean = String(query.placa || body.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      const dataInfracao = parseDateISO(query.data || body.data || query.data_infracao);
      if (!placaClean || !dataInfracao) {
        return response.status(400).json({ success: false, error: 'Informe placa e data da infração (YYYY-MM-DD ou DD/MM/YYYY).' });
      }
      const { data: todosV } = await supabase.from('veiculos').select('id, marca, modelo, ano, placa').limit(200);
      const veiculo = (todosV || []).find((v) => String(v.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === placaClean);
      if (!veiculo) return response.status(404).json({ success: false, error: `Veículo com placa ${placaClean} não encontrado.` });

      const { data: locs } = await supabase
        .from('locacoes')
        .select('id, cliente_id, data_locacao, data_entrega, status, valor_total')
        .eq('veiculo_id', veiculo.id)
        .lte('data_locacao', dataInfracao)
        .gte('data_entrega', dataInfracao)
        .order('id', { ascending: false });

      if (!locs || locs.length === 0) {
        const msgNada = `🔎 Nenhuma locação encontrada para o veículo *${veiculo.marca} ${veiculo.modelo}* (${veiculo.placa}) na data *${formatDateBR(dataInfracao)}*.`;
        return response.json({ success: true, encontrado: false, veiculo, data_infracao: dataInfracao, mensagem_formatada_whatsapp: msgNada });
      }

      const loc = locs[0];
      const { data: cliente } = await supabase
        .from('clientes')
        .select('id, nome, documento, celular, endereco')
        .eq('id', loc.cliente_id)
        .maybeSingle();

      const valorMulta = Number(query.valor || body.valor || 0);
      const descMulta = String(query.descricao || body.descricao || 'Infração de trânsito').trim();
      const contratoUrl = buildContractPdfUrl(loc.id);
      const cobrancaMulta = [
        `Olá ${String(cliente?.nome || 'cliente').split(' ')[0]}, tudo bem? Aqui é da *Oliveira Veículos*.`,
        `Recebemos uma notificação de multa (${descMulta}) referente ao veículo *${veiculo.marca} ${veiculo.modelo}* (placa *${veiculo.placa}*) na data *${formatDateBR(dataInfracao)}*, durante o contrato *#${loc.id}*.`,
        ...(valorMulta > 0 ? [`Valor da multa: *${formatCurrencyBRL(valorMulta)}*.`] : []),
        `Conforme a Cláusula 8ª do contrato, precisamos fazer a indicação do condutor e o acerto do valor.`,
        `• Chave PIX CNPJ: \`${CHAVE_PIX_PADRAO}\` (${TITULAR_PIX_PADRAO})`,
        `Por favor, nos retorne aqui no WhatsApp. Obrigado!`,
      ].join('\n');

      const msgFmt = [
        `🚨 *Condutor Identificado — Rastreamento de Multa*`,
        `🚗 Veículo: *${veiculo.marca} ${veiculo.modelo}* (${veiculo.placa})`,
        `📅 Data da infração: *${formatDateBR(dataInfracao)}*`,
        `📄 Contrato: *#${loc.id}* (${formatDateBR(loc.data_locacao)} a ${formatDateBR(loc.data_entrega)})`,
        `👤 Condutor/Cliente: *${cliente?.nome || 'Não identificado'}*`,
        `🪪 Documento: ${cliente?.documento || '-'} | 📱 Celular: ${cliente?.celular || '-'}`,
        `📎 Contrato PDF (p/ indicação no Detran): ${contratoUrl}`,
      ].join('\n');

      return response.json({
        success: true,
        encontrado: true,
        veiculo,
        locacao: loc,
        cliente,
        contrato_pdf_url: contratoUrl,
        mensagem_cobranca_whatsapp: cobrancaMulta,
        mensagem_formatada_whatsapp: msgFmt,
      });
    }

    // 11. POST /api/muse-renovar-locacao — renovação em 1 toque (+X dias ou nova data_entrega)
    if (endpoint === 'muse-renovar-locacao') {
      if (request.method !== 'POST') return response.status(405).json({ error: 'Use POST.' });
      const locacaoId = body.locacao_id || body.id;
      if (!locacaoId) return response.status(400).json({ error: 'Informe locacao_id.' });

      const full = await fetchLocacaoCompleta(supabase, locacaoId);
      if (!full) return response.status(404).json({ error: `Locação #${locacaoId} não encontrada.` });

      const entregaAtual = String(full.locacao.data_entrega || todayISO()).slice(0, 10);
      let novaEntrega = parseDateISO(body.nova_data_entrega || body.data_entrega);
      const diasExtras = Number(body.dias_extras || body.dias || 0);
      if (!novaEntrega && diasExtras > 0) {
        const dt = new Date(`${entregaAtual}T12:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + Math.round(diasExtras));
        novaEntrega = dt.toISOString().slice(0, 10);
      }
      if (!novaEntrega || novaEntrega <= entregaAtual) {
        return response.status(400).json({ error: 'Informe dias_extras (> 0) ou nova_data_entrega posterior à entrega atual.' });
      }

      const qtdDiasAdicionados = diffDays(entregaAtual, novaEntrega);
      const diaria = Number(body.valor_diaria ?? full.locacao.valor_diaria ?? 0);
      const valorAdicional = Number(body.valor_adicional ?? Math.round(qtdDiasAdicionados * diaria * 100) / 100);
      const novoTotal = Math.round((Number(full.locacao.valor_total || 0) + valorAdicional) * 100) / 100;

      // Checa conflito de agenda com OUTRA locação ativa
      const { data: conflitos } = await supabase
        .from('locacoes')
        .select('id, data_locacao, data_entrega')
        .eq('veiculo_id', full.locacao.veiculo_id)
        .eq('status', 'ativa')
        .neq('id', Number(locacaoId))
        .lte('data_locacao', novaEntrega)
        .gte('data_entrega', entregaAtual);
      if (conflitos && conflitos.length > 0 && !body.forcar) {
        return response.status(409).json({
          success: false,
          error: `Conflito de agenda: o veículo já possui a locação #${conflitos[0].id} no período da renovação.`,
        });
      }

      const guardRen = requireTwoStepConfirmation(
        'muse-renovar-locacao',
        body,
        `${locacaoId}:${novaEntrega}:${novoTotal}`,
        `🔄 *Renovar Locação #${locacaoId}:*\n👤 Cliente: *${full.cliente?.nome || ''}*\n🚗 Veículo: *${full.veiculo?.placa || ''}*\n📅 Devolução: ${formatDateBR(entregaAtual)} → *${formatDateBR(novaEntrega)}* (+${qtdDiasAdicionados} dia(s))\n💰 Adicional: *+${formatCurrencyBRL(valorAdicional)}* | Novo total: *${formatCurrencyBRL(novoTotal)}*`
      );
      if (guardRen) return response.status(200).json(guardRen);

      const obsNova = [
        full.locacao.observacoes || '',
        `Renovada +${qtdDiasAdicionados}d até ${formatDateBR(novaEntrega)} (+${formatCurrencyBRL(valorAdicional)}) ${auditStamp(body.responsavel)}`,
      ].filter(Boolean).join(' | ');

      const { data: updated, error } = await supabase
        .from('locacoes')
        .update({ data_entrega: novaEntrega, valor_total: novoTotal, observacoes: obsNova })
        .eq('id', locacaoId)
        .select()
        .single();
      if (error) throw error;

      const contratoUrl = buildContractPdfUrl(locacaoId);
      const reciboRen = [
        `✅ *RENOVAÇÃO CONFIRMADA — OLIVEIRA VEÍCULOS*`,
        `🔹 Contrato: *#${locacaoId}*`,
        `👤 Cliente: *${full.cliente?.nome || ''}*`,
        `🚗 Veículo: *${full.veiculo?.marca || ''} ${full.veiculo?.modelo || ''}* (${full.veiculo?.placa || ''})`,
        `📅 Nova devolução: *${formatDateBR(novaEntrega)}* (+${qtdDiasAdicionados} dia(s))`,
        `💰 Valor adicional: *${formatCurrencyBRL(valorAdicional)}* | Novo total: *${formatCurrencyBRL(novoTotal)}*`,
        `💳 PIX CNPJ: \`${CHAVE_PIX_PADRAO}\``,
        `📄 Contrato atualizado PDF: ${contratoUrl}`,
      ].join('\n');

      return response.json({
        success: true,
        locacao: updated,
        dias_adicionados: qtdDiasAdicionados,
        valor_adicional: valorAdicional,
        novo_total: novoTotal,
        contrato_pdf_url: contratoUrl,
        recibo_whatsapp: reciboRen,
        mensagem_formatada_whatsapp: reciboRen,
      });
    }

    // 12. GET /api/muse-lucro-carros — ranking de lucro líquido por veículo (Receita − Manutenção)
    if (endpoint === 'muse-lucro-carros') {
      const [{ data: veiculos }, { data: locacoes }] = await Promise.all([
        supabase.from('veiculos').select('id, marca, modelo, ano, placa, status'),
        supabase.from('locacoes').select('veiculo_id, valor_total, status'),
      ]);
      const ranking = await calcularLucroPorCarro(supabase, veiculos || [], locacoes || []);
      const msg = [
        `🏆 *Lucro Líquido por Carro — Oliveira Veículos*`,
        ...ranking.slice(0, 12).map(
          (c, i) => `${i + 1}. *${c.veiculo}* (${c.placa}) — Lucro *${formatCurrencyBRL(c.lucro_liquido)}* (Rec: ${formatCurrencyBRL(c.receita)} | Manut: ${formatCurrencyBRL(c.manutencao)})`
        ),
      ].join('\n');

      return response.json({ success: true, total: ranking.length, carros: ranking, mensagem_formatada_whatsapp: msg });
    }

    // 13. GET /api/muse-calendario?dias=14 — mapa de disponibilidade da frota nos próximos dias
    if (endpoint === 'muse-calendario') {
      const dias = Math.min(30, Math.max(3, Number.parseInt(query.dias, 10) || 14));
      const hoje = todayISO();
      const fimDt = new Date(`${hoje}T12:00:00Z`);
      fimDt.setUTCDate(fimDt.getUTCDate() + dias - 1);
      const fimIso = fimDt.toISOString().slice(0, 10);

      const [{ data: veiculos }, { data: locs }, { data: clientes }] = await Promise.all([
        supabase.from('veiculos').select('id, marca, modelo, ano, placa, status, valor_diaria').order('modelo', { ascending: true }),
        supabase.from('locacoes').select('id, veiculo_id, cliente_id, data_locacao, data_entrega, status').eq('status', 'ativa').lte('data_locacao', fimIso).gte('data_entrega', hoje),
        supabase.from('clientes').select('id, nome'),
      ]);
      const cMap = new Map((clientes || []).map((c) => [c.id, c.nome]));
      const mapa = (veiculos || []).map((v) => {
        const reservas = (locs || [])
          .filter((l) => l.veiculo_id === v.id)
          .map((l) => ({
            locacao_id: l.id,
            cliente: cMap.get(l.cliente_id) || 'Cliente',
            de: formatDateBR(l.data_locacao),
            ate: formatDateBR(l.data_entrega),
          }));
        return {
          veiculo_id: v.id,
          veiculo: `${v.marca} ${v.modelo} ${v.ano || ''}`.trim(),
          placa: v.placa,
          status: v.status,
          diaria: Number(v.valor_diaria || 0),
          ocupacoes: reservas,
        };
      });

      const msg = [
        `📅 *Calendário da Frota (${formatDateBR(hoje)} a ${formatDateBR(fimIso)})*`,
        ...mapa.map((m) =>
          m.ocupacoes.length > 0
            ? `• 🔑 *${m.veiculo}* (${m.placa}) — ${m.ocupacoes.map((o) => `${o.cliente} (${o.de}→${o.ate})`).join('; ')}`
            : `• ✅ *${m.veiculo}* (${m.placa}) — LIVRE (${formatCurrencyBRL(m.diaria)}/dia)`
        ),
      ].join('\n');

      return response.json({ success: true, de: hoje, ate: fimIso, frota: mapa, mensagem_formatada_whatsapp: msg });
    }

    return response.status(404).json({ success: false, error: `Rota Muse '${endpoint}' não encontrada.` });
  } catch (error) {
    console.error(`[${endpoint}] erro:`, error);
    return response.status(500).json({ success: false, error: error?.message || 'Erro interno na API do Muse.' });
  }
}
