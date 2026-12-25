import { readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { casa, descreverHorario, HORARIO_PERSONALIZADO, ultimaRodada, validarHorario } from '../../ops/aprovacao/crons.mjs';
import { prontasParaLiberar } from '../../ops/aprovacao/rotinas.mjs';
import { fraseDaTool } from '../../ops/aprovacao/aprovacao.mjs';
import { verificar } from '../../ops/operacao/vigia.mjs';
import { lerPessoas } from '../../ops/pessoas/pessoa.mjs';
import { CONTA as CONTA_ZAP, lerSituacoes } from '../../ops/conexoes/whatsapp-pessoal/comum.mjs';
import { whatsappEscondido } from './whatsapp-pessoal.mjs';
import { canalDoAlerta } from '../../ops/operacao/alerta.mjs';
import { validarIntegracoes } from '../../ops/conexoes/integracoes.mjs';
import { CLAUDE_CODE, credencialDoPrimario, lerModelo, provedoresConectados } from '../../ops/agente/modelo.mjs';
import { lerMcpsDoWorkspace } from '../../ops/agente/mcps-workspace.mjs';
import { lerErros } from '../../ops/comum/erros.mjs';
import { lerTetos, tetoDe, usoDoDia, validarTetos } from '../../ops/operacao/consumo.mjs';
import { caminhoDaMarca, nomeToolkit } from '../../ops/conexoes/composio.mjs';
import { marcaDaFonte } from '../../ops/conexoes/fontes-busca.mjs';
import { temConexao } from '../../ops/conexoes/mcp-login.mjs';
import { navegadoresConfigurados } from '../../ops/conexoes/navegador-mcp.mjs';
import { arquivoConexao } from '../../ops/conexoes/mcp-login.mjs';
import { provedoresDaConfig, situacaoDosProvedores } from '../../ops/agente/provedor.mjs';
import { relativo, relErros } from "../../ops/comum/caminhos.mjs";
import { avisoDoCliente, campoDeSeguranca, lerCliente } from '../../ops/comum/cliente.mjs';
import { pessoasComWhatsapp, whatsappAtivo, whatsappLigado } from '../../ops/canal/whatsapp.mjs';
import { TEXTOS as TEXTOS_ZAP } from './canal-whatsapp.mjs';
import { coletaFontesLigada } from '../../ops/empresa/memoria-projetos.mjs';
import { lerChaves, contaDaColeta, coletaDisponivel } from '../../ops/conexoes/fontes-coleta.mjs';
import { estadoAgentes } from './agentes.mjs';
import { fuso } from '../../ops/comum/fuso.mjs';

const JANELA_ERROS = 7 * 86400000;
const MAX_GRUPOS_ERRO = 20;
const HORIZONTE_MINUTOS = 7 * 24 * 60;
const FONTES = [
  ['brain', 'Pasta da Revy'],
  ['telegram', 'Telegram'],
  ['modelo', 'Modelo'],
  ['email', 'Email'],
  ['composio', 'Composio'],
];
// MCPs do workspace (config/mcps.json): cada um vira fonte. Configurada = passa na validação com as variáveis do
// ambiente; não prova que a API responde (Evidence Rule, site/DESIGN.md). O painel não registra erro: quem registra é a
// geração da config do gateway.
function fontesDoWorkspace(raiz, ambiente) {
  let declarados = {};
  try { declarados = JSON.parse(readFileSync(join(raiz, 'config', 'mcps.json'), 'utf8')) ?? {}; } catch { return []; }
  if (typeof declarados !== 'object' || Array.isArray(declarados)) return [];
  const validos = lerMcpsDoWorkspace(raiz, { env: ambiente, registrar: () => {} });
  return Object.keys(declarados).filter((nome) => /^[a-z][a-z0-9_]{1,30}$/.test(nome)).map((nome) => {
    const configurada = Object.hasOwn(validos, nome);
    return { id: nome.replaceAll('_', '-'), nome: nome[0].toUpperCase() + nome.slice(1).replaceAll('_', ' '), configurada };
  });
}
const IDS_FONTES = new Set(FONTES.map(([id]) => id));
// Apps da Composio que acendem uma fonte que já existe, em vez de virar fonte nova.
const FONTE_DO_TOOLKIT = { gmail: 'email' };
const idDoToolkit = nome => nome.replaceAll('_', '-');
const ORIGENS = new Set(['tool', 'cron', 'timer', 'agente', 'mcps']);
const CATEGORIAS = new Set([
  'ler', 'listar', 'propor', 'propor_skill', 'propor_edicao', 'propor_cron', 'crons',
  'registrar_falha', 'nao-atendido', 'sincronizar', 'pessoas', 'git',
  'segredo', 'conflito', 'sem-push', 'teto-dia', 'teto-tools',
]);
const slug = valor => typeof valor === 'string' && /^[a-z][a-z0-9-]{0,79}$/.test(valor);
const objeto = valor => valor !== null && typeof valor === 'object' && !Array.isArray(valor);

function nomeDoArquivo(caminho) {
  if (caminho.includes('crons')) return 'crons';
  if (caminho.includes('integracoes')) return 'integrações';
  if (caminho.includes('pessoas')) return 'pessoas';
  return 'leitura';
}

function leitores(raiz, avisos) {
  async function texto(caminho) {
    try {
      return await readFile(join(raiz, caminho), 'utf8');
    } catch (erro) {
      if (erro.code !== 'ENOENT') avisos.push(`${nomeDoArquivo(caminho)}: indisponível`);
      return '';
    }
  }

  async function json(caminho, validar, vazio) {
    const conteudo = await texto(caminho);
    if (!conteudo) return vazio;
    try {
      const valor = JSON.parse(conteudo);
      if (validar(valor)) return valor;
    } catch {
      // A interface informa somente que o arquivo é inválido.
    }
    avisos.push(`${nomeDoArquivo(caminho)}: arquivo inválido`);
    return vazio;
  }

  return { texto, json };
}

function projetarPessoas(registro, comZap = false) {
  const comNumero = comZap ? new Set(pessoasComWhatsapp(registro)) : null;
  return Object.entries(registro)
    .filter(([id, perfil]) => slug(id) && objeto(perfil))
    .map(([id, perfil]) => ({
      id,
      nome: id.split('-').map(parte => parte[0].toUpperCase() + parte.slice(1)).join(' '),
      papel: perfil.dono === true ? 'dono' : 'colaborador',
      telegram: Number.isSafeInteger(perfil.telegram?.id) && perfil.telegram.id > 0,
      ...(comNumero && { whatsapp: comNumero.has(id) }),
    }));
}

export function proximaExecucao(horario, agora) {
  for (let minuto = 1; minuto <= HORIZONTE_MINUTOS; minuto++) {
    const instante = (Math.floor(agora / 60000) + minuto) * 60000;
    if (casa(horario, new Date(instante))) return new Date(instante).toISOString();
  }
  return null;
}

function resultadoDaExecucao(eventos) {
  const resultados = new Set(eventos.map(evento => evento.status));
  if (resultados.has('entregue') && resultados.size > 1) return 'entrega parcial';
  if (resultados.has('falha')) return 'falha';
  if (resultados.has('entregue')) return 'entregue';
  return resultados.has('sem entrega') ? 'sem entrega' : 'sem registro';
}

export const CONTROLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
function projetarCron(cron, agora, atividade) {
  const desligada = cron.ligada === false;
  let horario = null;
  let proxima = null;
  let status = 'agendado';
  try {
    horario = validarHorario(cron.horario);
    proxima = proximaExecucao(horario, agora);
    if (!proxima) status = 'fora do horizonte';
  } catch {
    status = 'horário inválido';
  }
  if (desligada) { status = 'desligada'; proxima = null; }
  const ultima = atividade.find(evento => evento.cronId === cron.id);
  const ultimaExecucao = ultima
    ? atividade.filter(evento => evento.cronId === cron.id && evento.quando === ultima.quando)
    : [];
  // O nome é o único texto livre do cron que chega à tela; o pedido e os destinos não saem daqui.
  const nome = typeof cron.nome === 'string' ? cron.nome.trim() : '';
  const liberar = prontasParaLiberar(cron);
  return {
    id: cron.id,
    pessoa: cron.pessoa,
    ...(slug(cron.agente) ? { agente: cron.agente } : {}),
    ...(nome && nome.length <= 60 && !CONTROLE.test(nome) ? { nome } : {}),
    horario,
    quando: descreverHorario(cron.horario),
    ...(descreverHorario(cron.horario) === HORARIO_PERSONALIZADO && { personalizado: true }),
    proxima,
    status,
    ultima: ultima?.quando ?? null,
    resultado: resultadoDaExecucao(ultimaExecucao),
    // Ações arriscadas com cinco execuções aprovadas: o dono pode tirar o "sim" pelo painel.
    liberar,
    ...(liberar.length && { liberarFrases: Object.fromEntries(liberar.map((tool) => [tool, fraseDaTool(tool)])) }),
  };
}

function projetarSkills(indice) {
  return indice.split('\n').flatMap(linha => {
    const campos = /^\|\s*`([a-z][a-z0-9-]*)`\s*\|\s*([^|]+)\|/.exec(linha);
    return campos ? [{ id: campos[1], descricao: campos[2].trim().slice(0, 240) }] : [];
  });
}

function projetarEvento(registro, origemArquivo, agora) {
  if (!objeto(registro)) return null;
  const instante = Date.parse(registro.quando);
  if (!Number.isFinite(instante) || instante > agora) return null;
  if (registro.pessoa !== null && !slug(registro.pessoa)) return null;

  const origem = origemArquivo === 'cron'
    ? 'cron'
    : ORIGENS.has(registro.origem) ? registro.origem : 'agente';
  const fonte = IDS_FONTES.has(registro.tipo)
    ? registro.tipo
    : origem === 'tool' ? 'brain' : null;
  const categoria = CATEGORIAS.has(registro.tipo) ? registro.tipo : 'outro';
  const status = origemArquivo === 'erro' || Object.hasOwn(registro, 'erro')
    ? 'falha'
    : registro.entregue === true ? 'entregue' : 'sem entrega';

  return {
    quando: new Date(instante).toISOString(),
    pessoa: registro.pessoa,
    origem,
    tipo: origemArquivo === 'cron' ? 'cron' : fonte || 'outro',
    fonte,
    categoria,
    status,
    ...(origemArquivo === 'cron' && slug(registro.id) ? { cronId: registro.id } : {}),
  };
}

async function lerAtividade(ler, agora) {
  const mes = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso(), year: 'numeric', month: '2-digit',
  }).format(new Date(agora));
  const arquivos = [[relativo.cronsLog, 'cron'], [relErros(mes), 'erro']];
  const atividade = [];

  for (const [caminho, origem] of arquivos) {
    for (const linha of (await ler.texto(caminho)).split('\n').slice(-201)) {
      try {
        const evento = projetarEvento(JSON.parse(linha), origem, agora);
        if (evento) atividade.push(evento);
      } catch {
        // Uma linha incompleta não invalida as demais.
      }
    }
  }
  return atividade.sort((a, b) => b.quando.localeCompare(a.quando));
}

const mesDe = instante => new Intl.DateTimeFormat('en-CA', {
  timeZone: fuso(), year: 'numeric', month: '2-digit',
}).format(new Date(instante));

// Agrupa por origem e tipo; a frase do registro é lida mas nunca entra no grupo.
function agruparErros(raiz, agora, avisos) {
  const inicio = agora - JANELA_ERROS;
  const meses = [...new Set([mesDe(inicio), mesDe(agora)])];
  const grupos = new Map();
  try {
    for (const mes of meses) {
      for (const erro of lerErros(raiz, { mes })) {
        const instante = Date.parse(erro.quando);
        if (instante < inicio || instante > agora) continue;
        const chave = `${erro.origem}\n${erro.tipo}`;
        const grupo = grupos.get(chave) ?? {
          origem: erro.origem, tipo: erro.tipo, total: 0, porPessoa: {}, primeira: instante, ultima: instante,
        };
        grupo.total++;
        if (erro.pessoa) grupo.porPessoa[erro.pessoa] = (Object.hasOwn(grupo.porPessoa, erro.pessoa) ? grupo.porPessoa[erro.pessoa] : 0) + 1;
        grupo.primeira = Math.min(grupo.primeira, instante);
        grupo.ultima = Math.max(grupo.ultima, instante);
        grupos.set(chave, grupo);
      }
    }
  } catch {
    avisos.push('erros: indisponível');
  }
  return [...grupos.values()]
    .sort((a, b) => b.total - a.total || b.ultima - a.ultima)
    .slice(0, MAX_GRUPOS_ERRO)
    .map(grupo => ({
      origem: grupo.origem,
      tipo: grupo.tipo,
      total: grupo.total,
      pessoas: Object.keys(grupo.porPessoa).sort(),
      porPessoa: grupo.porPessoa,
      primeira: new Date(grupo.primeira).toISOString(),
      ultima: new Date(grupo.ultima).toISOString(),
    }));
}

// O modelo que responde de verdade: o primário só com a chave do provedor dele; sem ela, o Claude logado; senão, nenhum.
function modeloConfigurado(raiz, avisos, { ambiente, claudeLogado }) {
  try {
    if (credencialDoPrimario(raiz, ambiente).estado !== 'ok') return claudeLogado ? CLAUDE_CODE.ref : null;
    const modelo = lerModelo(raiz).primary;
    if (typeof modelo === 'string' && /^[a-z0-9._/-]{1,120}$/i.test(modelo)) return modelo;
  } catch {
    avisos.push('modelo: configuração indisponível');
  }
  return null;
}

// Navegador do dono que usa o painel (o único, ou PAINEL_DONO entre vários, como em site/servidor/agente.mjs).
// O token não sai daqui: só o estado e de onde ele vem.
// O gateway já usa o navegador quando a config gerada na última subida tem o servidor e é mais nova que o token.
function navegadorNoGateway(estadoOpenClaw, desde) {
  if (!estadoOpenClaw) return false;
  try {
    const arquivo = join(estadoOpenClaw, 'openclaw.json');
    return Boolean(JSON.parse(readFileSync(arquivo, 'utf8'))?.mcp?.servers?.playwright) && statSync(arquivo).mtimeMs >= desde;
  } catch { return false; }
}

function projetarNavegador({ raiz, registro, ambiente, estadoOpenClaw }) {
  const donos = Object.keys(registro).filter(id => slug(id) && registro[id]?.dono === true).sort();
  if (!donos.length) return [];
  const dono = donos.length === 1 ? donos[0] : donos.includes(ambiente.PAINEL_DONO) ? ambiente.PAINEL_DONO : donos[0];
  let origem;
  try { origem = navegadoresConfigurados(raiz, registro, ambiente)[dono]; } catch { origem = undefined; }
  let salvo = 0;
  if (origem === 'painel') try { salvo = statSync(arquivoConexao(raiz, 'navegador')).mtimeMs; } catch { salvo = 0; }
  return [{
    id: 'navegador', nome: 'Navegador', navegador: true, medicao: 'sem medição',
    estado: origem ? 'configurado' : 'sem token',
    ...(origem && { conta: true }),
    ...(origem && { ativo: navegadorNoGateway(estadoOpenClaw, salvo) }),
    ...(salvo && { salvoEm: new Date(salvo).toISOString() }),
    nota: origem === 'servico' ? 'Navegador da Revy, aberto em Tela' : origem === 'local' ? 'Navegador do app, abre neste computador' : origem === 'env' ? 'Seu Chrome · posto na instalação' : 'Seu Chrome',
    ...(origem === 'painel' && { removivel: true, remocao: { tipo: 'navegador', id: 'navegador' } }),
  }];
}

function projetarConexoes({ raiz, contas = [], pessoas, registro, manifesto, atividade, modelo, agora, avisos, ambiente = {}, estadoOpenClaw }) {
  const temDono = Object.entries(registro).some(([id, perfil]) => slug(id) && perfil?.dono === true);
  let externas = {};
  try {
    externas = validarIntegracoes(manifesto);
  } catch {
    avisos.push('integrações: configuração inválida');
  }
  const integrada = id => temDono && Object.hasOwn(externas, id);
  const configurado = {
    composio: integrada('composio'),
    brain: pessoas.length > 0,
    telegram: pessoas.some(pessoa => pessoa.telegram),
    modelo: !!modelo,
  };
  // Coleta de fatos (peça 5): o interruptor só existe com coletaFontesLigada; sem ele o cartão do Email sai como sempre.
  const coleta = coletaFontesLigada(raiz) ? (chaves => ({ ligada: chaves.email?.ligada === true, disponivel: coletaDisponivel('email', contas ?? [], chaves.email), dica: contaDaColeta('email', chaves.email, contas ?? []) ? null : 'Falta escolher a conta da Empresa que a coleta lê.' }))(lerChaves(raiz)) : null;
  const doWorkspace = fontesDoWorkspace(raiz, ambiente).filter(f => !IDS_FONTES.has(f.id) && f.id !== 'navegador').map(f => {
    const falha = atividade.some(evento => evento.fonte === f.id && evento.status === 'falha' && agora - Date.parse(evento.quando) < 86400000);
    const estado = falha ? 'falha recente' : f.configurada ? 'configurado' : 'não configurado';
    return { id: f.id, nome: f.nome, estado, medicao: 'sem medição', nota: `MCP do workspace${estado === 'configurado' ? ' · configurada, sem medição' : ''}` };
  });

  const ativas = configurado.composio ? contas : [];
  // Lista por conta (cada uma com `id`, apelido e dona) só existe com o módulo de pessoas ligado; sem `id`, uma entrada por app como antes.
  const porConta = ativas.some(c => typeof c.id === 'string');
  const nomeDe = id => pessoas.find(p => p.id === id)?.nome ?? id;
  const daConta = c => ({ id: c.id, apelido: c.apelido || c.conta || c.id, conta: c.conta ?? '', dona: c.dona ?? null, donaNome: c.dona === 'empresa' ? 'Da equipe' : c.dona ? nomeDe(c.dona) : 'Sem dona', meu: c.meu === true });
  const nota = cs => `via Composio${porConta && cs.length > 1 ? ` · ${cs.length} contas` : cs[0]?.conta ? ` · ${cs[0].conta}` : ''}`;
  const contasDe = id => ativas.filter(c => FONTE_DO_TOOLKIT[c.toolkit] === id);
  const extras = [...new Set(ativas.filter(c => !FONTE_DO_TOOLKIT[c.toolkit]).map(c => c.toolkit))].map(toolkit => {
    const cs = ativas.filter(c => c.toolkit === toolkit);
    return {
      id: idDoToolkit(toolkit), nome: nomeToolkit(toolkit), estado: 'configurado', medicao: 'sem medição', nota: nota(cs),
      ...(porConta ? { toolkit, contas: cs.map(daConta), remocao: { tipo: 'composio', id: toolkit } } : { removivel: true, remocao: { tipo: 'composio', id: toolkit } }),
      ...(caminhoDaMarca(raiz, toolkit) && { marca: caminhoDaMarca(raiz, toolkit) }),
    };
  }).filter(f => slug(f.id) && !IDS_FONTES.has(f.id) && f.id !== 'navegador');

  const proprias = !temDono ? [] : Object.entries(externas).filter(([, i]) => i.login === 'oauth').map(([n, i]) => ({
    id: idDoToolkit(n), nome: i.nome ?? n, estado: temConexao(raiz, n) ? 'conectado' : 'sem login', medicao: 'sem medição', nota: 'via login do app', removivel: true, remocao: { tipo: 'oauth', id: n },
    ...(marcaDaFonte(raiz, n) && { marca: marcaDaFonte(raiz, n) }),
  })).filter(f => slug(f.id) && !IDS_FONTES.has(f.id) && f.id !== 'navegador');

  // O timesheet entra como linha quando o servidor tem o endereço; o valor nunca sai daqui.
  const timesheet = String(ambiente.TS_MCP_URL ?? '').trim()
    ? [{ id: 'timesheet', nome: 'Timesheet', estado: 'configurado', medicao: 'sem medição', nota: 'login de cada pessoa', conta: true }] : [];

  const ocultar = lerCliente(raiz).ocultar;
  return [...FONTES.filter(([id]) => !ocultar.includes(id)).map(([id, nome]) => {
    const falha = atividade.some(evento => evento.fonte === id
      && evento.status === 'falha' && agora - Date.parse(evento.quando) < 86400000);
    const viaComposio = configurado.composio && id === 'email';
    const cs = contasDe(id), conta = cs[0];
    const estado = falha ? 'falha recente'
      : configurado[id] || conta ? 'configurado'
      : viaComposio ? 'sem medição' : 'não configurado';
    const chave = { composio: 'composio' }[id];
    const remocao = conta ? { tipo: 'composio', id: conta.toolkit } : chave && configurado[id] && estado !== 'não configurado' ? { tipo: 'integracao', id: chave } : null;
    return {
      id,
      nome,
      estado,
      // Com contas da Composio a remoção é por conta (botões da lista de contas), não do app inteiro.
      ...(remocao && !(conta && porConta) && { removivel: true }),
      ...(remocao && { remocao }),
      ...(conta && porConta && { toolkit: conta.toolkit, contas: cs.map(daConta) }),
      ...(id === 'email' && coleta && { coleta }),
      medicao: 'sem medição',
      ...(conta ? { nota: nota(cs) } : viaComposio ? { nota: ativas.length ? 'Sem conta ligada na Composio' : 'Composio configurada; serviço sem medição' } : {}),
      ...(id === 'modelo' ? { modelo } : {}),
    };
  }), ...projetarNavegador({ raiz, registro, ambiente, estadoOpenClaw }), ...projetarWhatsappPessoal(raiz, registro), ...timesheet, ...doWorkspace, ...extras, ...proprias];
}

// O WhatsApp do dono entra como fonte enquanto está ligado; o id é o da conta que os agentes guardam ("whatsapp"),
// e o mapa liga cada agente marcado a ele. Só o final do número sai daqui.
function projetarWhatsappPessoal(raiz, registro) {
  try {
    const dono = Object.entries(registro).find(([id, perfil]) => slug(id) && perfil?.dono === true)?.[0];
    const s = dono && !whatsappEscondido(raiz) ? lerSituacoes(raiz)[dono] : null;
    return s?.situacao === 'ligada' ? [{ id: CONTA_ZAP, nome: 'WhatsApp', estado: 'configurado', medicao: 'sem medição', nota: `Seu número, final ${s.final}` }] : [];
  } catch { return []; }
}

const arredondar = (valor, casas) => Math.round(valor * 10 ** casas) / 10 ** casas;

// O bloco "consumo": modelo em uso, situação de cada provedor e o gasto de hoje por pessoa
// contra o teto dela. Só números e ids de perfil; nada de conversa. O painel nunca chama o
// provedor: lê o que a rodada do vigia mediu (ops/agente/provedor.mjs) e o que o OpenClaw gravou.
async function projetarConsumo({ raiz, registro, agora, avisos, estadoOpenClaw }) {
  let modelos = [];
  let provedores = [];
  try {
    modelos = provedoresDaConfig(raiz);
    provedores = situacaoDosProvedores(raiz);
  } catch {
    avisos.push('consumo: provedores indisponíveis');
  }
  let tetos;
  try {
    tetos = lerTetos(raiz);
  } catch {
    avisos.push('tetos: arquivo inválido');
    tetos = validarTetos({});
  }
  const ids = Object.entries(registro).filter(([id, perfil]) => slug(id) && objeto(perfil)).map(([id]) => id);
  // Sem a pasta do OpenClaw não há de onde ler o uso: quem sobe o painel é que informa.
  let uso = { quando: null, motivo: 'uso sem leitura', pessoas: {}, ultimo: null, falhas: ids };
  if (estadoOpenClaw) {
    uso = await usoDoDia({ raiz, estado: estadoOpenClaw, pessoas: ids, agora });
    if (uso.falhas.length) avisos.push('consumo: uso indisponível');
  }
  const papelDe = ref => modelos.find(m => m.ref === ref)?.papel ?? 'outro';
  const pessoas = ids.map(id => {
    const dono = registro[id].dono === true;
    const teto = tetoDe(tetos, id, agora);
    const u = !uso.falhas.includes(id) && Object.hasOwn(uso.pessoas, id) ? uso.pessoas[id] : null;
    const hoje = u && {
      usd: arredondar(u.custoUsd, 6),
      tokensEntrada: u.tokensEntrada,
      tokensSaida: u.tokensSaida,
      tokensCache: u.tokensCache,
      chamadasTool: u.chamadasTool,
      chamadasModelo: u.chamadasModelo,
      turnos: u.turnos,
      // Respostas de modelo sem preço conhecido: o custo acima não as inclui.
      semPreco: u.semPreco,
      porModelo: Object.entries(u.porModelo ?? {}).map(([modelo, v]) => ({ modelo, usd: arredondar(v.usd, 6), respostas: v.respostas })).sort((a, b) => b.usd - a.usd || b.respostas - a.respostas),
    };
    return {
      id,
      dono,
      hoje,
      // O dono é contado mas não bloqueado no gasto do dia; o teto por turno vale para todos.
      teto: { usdPorDia: teto.usdPorDia, toolsPorTurno: teto.toolsPorTurno, bloqueia: !dono, extraHoje: teto.extraHoje ?? 0 },
      fracao: hoje ? arredondar(hoje.usd / teto.usdPorDia, 4) : null,
      estourou: !!hoje && hoje.usd >= teto.usdPorDia,
    };
  });
  const medidos = pessoas.filter(p => p.hoje);
  const somar = campo => medidos.reduce((total, p) => total + p.hoje[campo], 0);
  return {
    dia: new Intl.DateTimeFormat('en-CA', { timeZone: fuso(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(agora)),
    moeda: 'USD',
    // Custo calculado por tokens e tabela de preço, não a fatura do provedor.
    estimativa: true,
    modelo: {
      principal: modelos.find(m => m.papel === 'principal')?.ref ?? null,
      reserva: modelos.find(m => m.papel === 'reserva')?.ref ?? null,
      ultimo: uso.ultimo ? { modelo: uso.ultimo.modelo, papel: papelDe(uso.ultimo.modelo), quando: new Date(uso.ultimo.quando).toISOString() } : null,
    },
    provedores,
    uso: { quando: uso.quando ? new Date(uso.quando).toISOString() : null, motivo: uso.motivo },
    total: medidos.length ? {
      usd: arredondar(somar('usd'), 6),
      tokensEntrada: somar('tokensEntrada'),
      tokensSaida: somar('tokensSaida'),
      tokensCache: somar('tokensCache'),
      chamadasTool: somar('chamadasTool'),
      chamadasModelo: somar('chamadasModelo'),
      turnos: somar('turnos'),
    } : null,
    pessoas,
  };
}

const dataHora = ms => new Intl.DateTimeFormat('pt-BR', {
  timeZone: fuso(), day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
}).format(new Date(ms));

// O bloco "Saúde" é lido pelo dono, que não é técnico: só sai daqui texto fixo em
// linguagem comum. As chaves e o `detalhe` do vigia decidem o estado e ficam aqui dentro.
async function projetarSaude({ raiz, agora, buscar, ambiente, telegram: canal, canalWhatsapp }) {
  let chaves;
  let batida = null;
  let avisosLigados = false;
  let donoComTelegram = false;
  try {
    chaves = (await verificar({ raiz, agora, ...(buscar ? { buscar } : {}) })).map(p => p.chave);
  } catch {
    chaves = ['gateway', 'timer'];
  }
  try { batida = ultimaRodada(raiz); } catch { /* sem leitura: tratado como nunca rodou */ }
  // Aviso chega por Telegram (grupo com tópico alertas) ou email: o que alertar.mjs usaria agora.
  try { avisosLigados = canalDoAlerta(raiz, ambiente) !== null; } catch { /* sem leitura: não configurado */ }
  try { donoComTelegram = Object.values(lerPessoas(raiz)).some(p => p?.dono === true && Number.isSafeInteger(p.telegram?.id) && p.telegram.id > 0); } catch { /* sem leitura: sem dono cadastrado */ }

  const foraDoAr = chaves.includes('gateway');
  const telegramFalhando = chaves.includes('gateway:telegram');
  const instavel = chaves.some(c => c.startsWith('gateway:') && c !== 'gateway:telegram');
  // Só com o canal ativo (predicado lido agora): sem ele a lista é a de hoje.
  const comZap = whatsappAtivo(raiz);
  const zapFalhando = chaves.includes('gateway:whatsapp');
  const zapInstavel = chaves.some(c => c.startsWith('gateway:') && c !== 'gateway:whatsapp');

  const agente = foraDoAr ? ['problema', 'Fora do ar. Se não voltar em alguns minutos, reinicie o Revy Agents.']
    : instavel ? ['atencao', 'Iniciando ou instável. Se continuar assim, reinicie o Revy Agents.']
    // De pé, mas sem chave que o gateway use: o Telegram e as rotinas não têm modelo para responder.
    : !provedoresConectados(ambiente).length ? ['atencao', 'Falta a chave do OpenCode: o Telegram e as rotinas não respondem sem ela.']
    : ['ok', 'Respondendo'];
  // A consulta só lista o que está falhando: sem falha não prova conexão viva, por isso o texto não diz "Conectado".
  // Com o agente fora do ar ou instável, nem isso dá para dizer.
  const telegram = !String(ambiente.TELEGRAM_BOT_TOKEN ?? '').trim() ? ['sem-informacao', 'Não configurado. É opcional.']
    : foraDoAr ? ['sem-informacao', 'Sem informação']
    : telegramFalhando ? ['problema', 'Sem conexão com o Telegram. Confira o bot em Configuração.']
    : instavel ? ['sem-informacao', 'Sem informação']
    // `canal` é o que o painel leu do próprio Telegram (site/servidor/telegram.mjs), quando o conferiu:
    // aí dá para afirmar. Sem ele, vale só a ausência de falha.
    : canal?.conectado === true && !donoComTelegram ? ['atencao', 'Conectado, mas falta parear o Telegram do dono em Configuração.']
    : canal?.conectado === true ? ['ok', canal.ultimoEnvio ? `Conectado. Último aviso enviado em ${dataHora(Date.parse(canal.ultimoEnvio))}` : 'Conectado']
    : canal?.conectado === false ? ['problema', 'Sem resposta do Telegram. Confira o bot em Configuração.']
    : ['ok', 'Sem falha detectada'];
  // `canalWhatsapp` é o estado que o painel leu do próprio canal, quando o conferiu (site/servidor/canal-whatsapp.mjs).
  const ESTADO_ZAP = { conectado: 'ok', desconectado: 'problema', reconectando: 'atencao', indisponivel: 'atencao' };
  const zap = foraDoAr ? ['sem-informacao', 'Sem informação']
    : zapFalhando ? ['problema', 'Desconectado. É preciso ler o QR code de novo.']
    : zapInstavel ? ['sem-informacao', 'Sem informação']
    : ESTADO_ZAP[canalWhatsapp] ? [ESTADO_ZAP[canalWhatsapp], TEXTOS_ZAP[canalWhatsapp].texto]
    : ['ok', 'Sem falha detectada'];
  const minutos = batida === null ? 0 : Math.floor((agora - batida) / 60000);
  const rotinas = batida === null ? ['atencao', 'Ainda não foram ligadas.']
    : chaves.includes('timer') ? ['problema', `Paradas desde ${dataHora(batida)}. Reinicie o Revy Agents.`]
    : ['ok', `Última verificação há ${minutos < 1 ? 'menos de 1' : minutos} min`];
  const avisos = avisosLigados ? ['ok', 'Ligados'] : ['sem-informacao', 'Não configurados. São opcionais e chegam pelo Telegram ou por e-mail.'];
  // config/cliente.json com erro (chaves "cliente:<campo>" do vigia). Só aparece com problema, e no topo da lista; o arquivo
  // ilegível ou o campo repos (trava dos repos só leitura desligada) são segurança: problema, não atenção.
  const campos = chaves.filter(c => c.startsWith('cliente:')).map(c => c.slice('cliente:'.length));
  const grave = campos.find(campoDeSeguranca);
  const outros = campos.filter(c => !campoDeSeguranca(c));
  const config = !campos.length ? null
    : grave ? ['problema', `${avisoDoCliente(grave)}${outros.length ? ` Também com erro: ${outros.join(', ')}.` : ''} Avise o dono.`]
    : outros.length === 1 ? ['atencao', `${avisoDoCliente(outros[0])} Avise o dono.`]
    : ['atencao', `A config do cliente (config/cliente.json) tem erro nos campos ${outros.join(', ')}: eles voltaram ao padrão. Avise o dono.`];

  const itens = [
    ...(config ? [['config', 'Configuração', config]] : []),
    ['agente', 'Agente', agente],
    ['telegram', 'Telegram', telegram],
    ...(comZap ? [['canal-whatsapp', 'WhatsApp da Revy', zap]] : []),
    ['rotinas', 'Rotinas automáticas', rotinas],
    ['avisos', 'Avisos', avisos],
  ].filter(([id]) => !lerCliente(raiz).ocultar.includes(id)).map(([id, nome, [estado, texto]]) => ({ id, nome, estado, texto }));
  const pendentes = itens.filter(i => i.estado === 'problema' || i.estado === 'atencao').length;
  return {
    estado: itens.some(i => i.estado === 'problema') ? 'problema' : pendentes ? 'atencao' : 'ok',
    // A trava dos repos só leitura desligada vence o resumo: é o que o dono vê sem abrir a lista.
    resumo: grave && itens.some(i => i.id === 'config') ? 'Atenção: a trava dos repos só leitura está desligada'
      : pendentes ? `Atenção: ${pendentes} ${pendentes === 1 ? 'problema' : 'problemas'}` : 'Tudo funcionando',
    itens,
  };
}

// O anel do mapa: os agentes do dono, cada um com os ids de `conexoes` que usa (a Revy usa os dela, como os outros). Uma conta do
// agente vira o id da conexão que a lista: o da conta em `contas` da entrada, ou o do app (gmail -> email, o resto
// com _ trocado por -); github e navegador já são o id. Registro quebrado: sem `agentes`, o mapa volta às pessoas.
function agentesDoMapa({ raiz, pessoa, pessoas, conexoes }) {
  try {
    const existe = new Set(conexoes.map(f => f.id));
    const daConta = c => conexoes.find(f => f.contas?.some(x => x.id === c.id))?.id ?? [c.id, FONTE_DO_TOOLKIT[c.toolkit] ?? idDoToolkit(String(c.toolkit))].find(id => existe.has(id));
    const agentes = estadoAgentes(raiz, pessoa).agentes.map(a => ({
      id: a.id, nome: a.nome, personagem: a.personagem, faz: a.faz, ...(a.revy && { revy: true }),
      contas: [...new Set(a.contas.map(daConta).filter(Boolean))],
    }));
    const dono = pessoas.find(p => p.id === pessoa);
    return { agentes, centro: dono?.nome ?? pessoa ?? 'Agente' };
  } catch { return {}; }
}

export async function snapshot({ raiz, agora = Date.now(), buscar, ambiente = process.env, telegram, canalWhatsapp, estadoOpenClaw, contasComposio, pessoa, claudeLogado = false }) {
  const avisos = [];
  // A consulta ao agente pode levar até 5 s: corre junto com a leitura dos arquivos.
  const saude = projetarSaude({ raiz, agora, buscar, ambiente, telegram, canalWhatsapp });
  const ler = leitores(raiz, avisos);
  const registro = await ler.json(relativo.pessoas, objeto, {});
  const pessoas = projetarPessoas(registro, whatsappLigado(raiz));
  const atividade = await lerAtividade(ler, agora);
  const lista = await ler.json(relativo.crons, Array.isArray, []);
  const crons = lista
    .filter(cron => objeto(cron) && slug(cron.id) && slug(cron.pessoa))
    .map(cron => projetarCron(cron, agora, atividade));
  const skills = projetarSkills(await ler.texto('SKILLS.md'));
  const manifesto = await ler.json(relativo.integracoes, objeto, {});
  const conexoes = projetarConexoes({
    raiz,
    contas: contasComposio, pessoas, registro, manifesto, atividade, agora, avisos, ambiente, estadoOpenClaw, modelo: modeloConfigurado(raiz, avisos, { ambiente, claudeLogado }),
  });
  const consumo = await projetarConsumo({ raiz, registro, agora, avisos, estadoOpenClaw });
  for (const pessoa of pessoas) {
    const eventos = atividade.filter(evento => evento.pessoa === pessoa.id);
    pessoa.ultimaAtividade = eventos[0]?.quando ?? null;
    pessoa.eventosRecentes = eventos.length;
    pessoa.falhasRecentes = eventos.filter(evento => evento.status === 'falha'
      && agora - Date.parse(evento.quando) < 86400000).length;
    pessoa.crons = crons.filter(cron => cron.pessoa === pessoa.id).length;
  }

  return {
    atualizadoEm: new Date(agora).toISOString(),
    fuso: fuso(),
    horizonteDias: 7,
    saude: await saude,
    pessoas,
    crons,
    skills,
    conexoes,
    composioLigada: !!ambiente.COMPOSIO_MCP_URL && !!ambiente.COMPOSIO_MCP_TOKEN && Object.hasOwn(manifesto, 'composio') && manifesto.composio?.ativa !== false,
    ...agentesDoMapa({ raiz, pessoa, pessoas, conexoes }),
    consumo,
    atividade: atividade.slice(0, 30),
    errosRepetidos: agruparErros(raiz, agora, avisos),
    avisos,
  };
}
