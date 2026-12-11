// Adaptador HTTP da tela Pessoas -> ops/pessoas/pessoa.mjs e ops/aprovacao/permissoes.mjs: papel, marca desenvolvedor,
// exceções por tool, contas da equipe e "agir sem aprovação". Só o dono chega aqui (o servidor confere antes). Número não sai:
// a tela só diz se a pessoa tem Telegram ligado.
import { agentesDaPessoa, definirAgentesDaPessoa, definirPermissoes, definirTelegram, gravarPessoas, lerPessoas, registrar, sincronizar } from '../../ops/pessoas/pessoa.mjs';
import { variavelDoToken } from '../../ops/pessoas/pessoa-base.mjs';
import { definirVariavel, lerVariaveis } from '../../ops/comum/env-arquivo.mjs';
import { fotoDe, nomeDe, salvarNome } from './perfil.mjs';
import { hojeEmSaoPaulo, vigente } from '../../ops/aprovacao/permissoes.mjs';
import { lerIntegracoes, validarIntegracoes } from '../../ops/conexoes/integracoes.mjs';
import { erro } from './skills.mjs';
import { lerAgentes } from '../../ops/agente/agentes.mjs';
import { naFila } from './agentes.mjs';
import { readFileSync } from 'node:fs';
import { gravarAtomico } from '../../ops/comum/util.mjs';
import { nomeToolkit, temMarca } from '../../ops/conexoes/composio.mjs';
import { marcaDaFonte } from '../../ops/conexoes/fontes-busca.mjs';
import { arquivoPessoas, relativo } from "../../ops/comum/caminhos.mjs";
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { pessoasComWhatsapp, whatsappAtivo } from '../../ops/canal/whatsapp.mjs';
import { telegramMultipessoaLigado } from '../../ops/canal/telegram-pessoas.mjs';
import { donoDoTelegram } from '../../ops/canal/telegram.mjs';
import { EMPRESA, contasDoColaborador, lerDonas } from '../../ops/conexoes/composio-donas.mjs';

const SLUG = /^[a-z][a-z0-9-]*$/;
const MAX_LIBERACOES = 1000;

function registro(raiz) {
  try { return lerPessoas(raiz); } catch (e) { throw erro(500, `config/pessoas.json está inválido: ${e.message}`); }
}

// `registro` inteiro: quem é o dono do bot decide se o id do Telegram desta pessoa se edita. O id nunca sai.
// Contas da equipe que o colaborador pode receber pelos agentes: a lista da ficha ou, sem ela, a união dos agentes dele
// (contasDoColaborador). null quando o registro de contas ou de agentes não se lê: a tela esconde a lista e não a envia.
const donasDasContas = raiz => Object.fromEntries(Object.entries(lerDonas(raiz).contas).map(([id, c]) => [id, c.dona]));
function contasDaFicha(raiz, perfil) {
  try { return contasDoColaborador(perfil, lerAgentes(raiz), donasDasContas(raiz)); } catch { return null; }
}

const daPessoa = (raiz, id, perfil, agora, registro) => ({
  id,
  nome: nomeDe(raiz, id),
  foto: Boolean(fotoDe(raiz, id)),
  papel: perfil.dono === true ? 'dono' : 'colaborador',
  desenvolvedor: perfil.desenvolvedor === true,
  timesheet: perfil.timesheet?.usuario ? { usuario: perfil.timesheet.usuario } : null,
  tokenSalvo: Boolean(lerVariaveis(raiz)[variavelDoToken(id)]?.trim()),
  timesheetAcoes: perfil.timesheetAcoes === true,
  agirSemAprovacao: perfil.agirSemAprovacao === true,
  contas: perfil.dono === true ? null : contasDaFicha(raiz, perfil),
  telegram: Number.isSafeInteger(perfil.telegram?.id) && perfil.telegram.id > 0,
  // Só com o canal ativo (lido a cada pedido); o número em si nunca sai.
  ...(whatsappAtivo(raiz) && { whatsapp: pessoasComWhatsapp({ [id]: perfil }).length === 1 }),
  ...(telegramMultipessoaLigado(raiz) && { telegramEditavel: id !== donoDoTelegram(registro)?.[0] }),
  // Dono: "todos". Colaborador: "todos" ou os ids que ainda existem (sem campo, lista vazia: só a Revy).
  agentes: perfil.dono === true || perfil.agentes === 'todos' ? 'todos' : agentesDaPessoa(perfil, lerAgentes(raiz)),
  liberado: (perfil.liberado ?? []).map(({ tool, modo, ate }) => ({ tool, modo, ate: ate ?? null, vigente: vigente({ ate }, agora) })),
});

// As tools das integrações ligadas, agrupadas por aplicativo para a tela: na Composio o aplicativo é o
// toolkit guardado em integracoes.json; nas outras, a própria integração. Integração inválida não derruba a tela.
function aplicativos(raiz) {
  let integracoes;
  try { integracoes = validarIntegracoes(lerIntegracoes(raiz)); } catch { return []; }
  const marca = slug => temMarca(raiz, slug) ? `/marcas/composio/${slug}.svg` : marcaDaFonte(raiz, slug) ?? null;
  const apps = [];
  // Ligado, a Composio é um adaptador por dono: colaborador não recebe app dela nem por exceção.
  const semComposio = moduloLigado('pessoas', raiz);
  for (const [nome, i] of Object.entries(integracoes)) {
    if (semComposio && nome === 'composio') continue;
    const grupos = nome === 'composio' ? Object.entries(i.toolkits ?? {}) : [[nome, i.tools]];
    for (const [slug, tools] of grupos) apps.push({ id: `${nome}:${slug}`, slug, nome: nome === 'composio' ? nomeToolkit(slug) : (i.nome ?? nome[0].toUpperCase() + nome.slice(1)), marca: marca(slug), tools: tools.map(t => `${nome}__${t}`) });
  }
  return apps.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

export function estadoPessoas(raiz, agora = Date.now(), env = process.env) {
  const pessoas = registro(raiz);
  return { timesheetDisponivel: Boolean(env.TS_MCP_URL?.trim()), ...(telegramMultipessoaLigado(raiz) && { telegramMultipessoa: true }), pessoas: Object.keys(pessoas).sort().map(id => daPessoa(raiz, id, pessoas[id], agora, pessoas)), apps: aplicativos(raiz), hoje: hojeEmSaoPaulo(agora) };
}

export function pessoaValida(raiz, pessoa) {
  if (typeof pessoa !== 'string' || !SLUG.test(pessoa) || !Object.hasOwn(registro(raiz), pessoa)) throw erro(404, 'Pessoa não encontrada.');
  return pessoa;
}

// { pessoa, papel, desenvolvedor, liberado: [{ tool, modo, ate? }], contas?, agirSemAprovacao? }. Validade vazia vira "sem
// validade". `contas` ausente ou null fica como está; lista grava só as contas que são da equipe (id de conta que saiu ou
// que é "Só minha" cai fora). `agirSemAprovacao` ausente fica como está.
export function salvarPessoa(raiz, dados, agora = Date.now()) {
  const pessoa = pessoaValida(raiz, dados.pessoa);
  if (!Array.isArray(dados.liberado) || dados.liberado.length > MAX_LIBERACOES) throw erro(400, 'Lista de liberações inválida.');
  const liberado = dados.liberado.map(l => {
    if (!l || typeof l !== 'object') throw erro(400, 'Liberação inválida.');
    const tool = String(l.tool ?? '').trim(), ate = String(l.ate ?? '').trim();
    return { tool, modo: l.modo, ...(ate ? { ate } : {}) };
  });
  if (typeof dados.desenvolvedor !== 'boolean') throw erro(400, 'Marca de desenvolvedor inválida.');
  if (dados.agirSemAprovacao !== undefined && typeof dados.agirSemAprovacao !== 'boolean') throw erro(400, 'Confira a opção de agir sem aprovação: é ligada ou desligada.');
  let contas;
  if (dados.contas !== undefined && dados.contas !== null) {
    if (!Array.isArray(dados.contas) || dados.contas.length > MAX_LIBERACOES || !dados.contas.every(c => typeof c === 'string')) throw erro(400, 'Lista de contas inválida.');
    const donas = donasDasContas(raiz);
    contas = [...new Set(dados.contas)].filter(id => donas[id] === EMPRESA).sort();
  }
  try { definirPermissoes(raiz, pessoa, { papel: dados.papel, desenvolvedor: dados.desenvolvedor, liberado, contas, agirSemAprovacao: dados.agirSemAprovacao }); }
  catch (e) { throw erro(e.status ?? 400, e.message.replace(/^[a-z][a-z0-9-]*: /, '')); }
  const todos = lerPessoas(raiz);
  return { pessoa: daPessoa(raiz, pessoa, todos[pessoa], agora, todos) };
}

// Cadastro pelo painel: nome como a pessoa é chamada e o celular. O perfil (slug) sai do nome sem acento;
export const slugDoNome = nome => String(nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[0-9-]+/, '').slice(0, 30).replace(/-+$/, '');
export function celularBr(texto) {
  const d = String(texto ?? '').replace(/\D/g, '');
  const com = d.length === 10 || d.length === 11 ? '55' + d : d;
  if (!/^55\d{10,11}$/.test(com)) throw erro(400, 'Confira o celular: DDD e número, como (51) 900000099.');
  return '+' + com;
}
export function adicionarPessoa(raiz, { nome, celular }, agora = Date.now()) {
  const limpo = String(nome ?? '').trim(), pessoa = slugDoNome(limpo);
  if (!pessoa) throw erro(400, 'Escreva o nome da pessoa.');
  if (Object.hasOwn(registro(raiz), pessoa)) throw erro(409, `Já existe alguém cadastrado como ${pessoa}.`);
  try { registrar(raiz, { pessoa, numero: celularBr(celular) }); }
  catch (e) { throw e.status ? e : erro(400, e.message.replace(/^[^:]+ já é de /, 'Este celular já é de ')); }
  salvarNome(raiz, pessoa, limpo);
  const todos = lerPessoas(raiz);
  return { pessoa: daPessoa(raiz, pessoa, todos[pessoa], agora, todos), mexidos: [relativo.pessoas, relativo.perfis + '/'] };
}

// Id do Telegram pelo painel (peça 4): texto de só dígitos ou null para tirar. Vira Number (até 15 dígitos cabem exatos).
const ID_TELEGRAM = /^[1-9]\d{0,14}$/;
function gravarTelegramDaPessoa(raiz, pessoa, id) {
  pessoaValida(raiz, pessoa);
  if (id !== null && !(typeof id === 'string' && ID_TELEGRAM.test(id))) throw erro(400, 'Confira o ID: é o número da conta no Telegram, só dígitos (até 15, sem zero na frente), sem @ nem telefone.');
  try { definirTelegram(raiz, pessoa, id === null ? null : Number(id)); }
  catch (e) {
    const status = /já é de/.test(e.message) ? 409 : /não cadastrada/.test(e.message) ? 404 : 400;
    throw erro(status, e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.');
  }
}
const pessoaComTelegram = (raiz, pessoa, agora) => { const todos = lerPessoas(raiz); return { pessoa: daPessoa(raiz, pessoa, todos[pessoa], agora, todos), mexidos: [relativo.pessoas] }; };

// Com o módulo telegramAgentes desligado, grava e volta na hora, sem config nova (como sempre foi).
// Ligado, roda na fila das telas de agentes e pede a config nova: o id entra no allowFrom e nos bindings do bot de cada
// agente da pessoa. Se o gateway recusa, o id de antes volta.
export function definirTelegramPelaTela(raiz, { pessoa, id }, { regenerar, agora = Date.now() }) {
  if (!moduloLigado('telegramAgentes', raiz)) { gravarTelegramDaPessoa(raiz, pessoa, id); return pessoaComTelegram(raiz, pessoa, agora); }
  return naFila(raiz, async () => {
    pessoaValida(raiz, pessoa);
    const arquivo = arquivoPessoas(raiz), antes = readFileSync(arquivo, 'utf8'), antigo = lerPessoas(raiz)[pessoa].telegram;
    gravarTelegramDaPessoa(raiz, pessoa, id);
    const depois = readFileSync(arquivo, 'utf8');
    try { await regenerar(); }
    catch {
      // Relê o arquivo de agora e devolve só o Telegram desta pessoa: o que outras telas gravaram nesse meio tempo fica.
      try {
        if (readFileSync(arquivo, 'utf8') === depois) throw new Error('sem mudança de fora');
        const atual = JSON.parse(readFileSync(arquivo, 'utf8'));
        if (atual?.[pessoa]) {
          if (antigo !== undefined) atual[pessoa].telegram = antigo; else delete atual[pessoa].telegram;
          gravarAtomico(arquivo, JSON.stringify(atual, null, 2) + '\n');
        }
      } catch { gravarAtomico(arquivo, antes); }
      // O gateway.sh já trocou a config pela recusada antes de validar: gera de novo, agora com o registro de antes.
      await regenerar().catch(() => {});
      throw erro(500, 'O gateway recusou a mudança; nada foi salvo.');
    }
    return pessoaComTelegram(raiz, pessoa, agora);
  });
}

// Login e token do timesheet da pessoa (peça 8). O token vai só para o .env (TS_TOKEN_<PESSOA>, gitignorado); a ficha
// guarda usuario e, se vierem, id e tokenId. usuario null tira o login, o token e `timesheetAcoes`. Sem token, o do
// .env fica (se não existe, 400: servidor sem a variável invalidaria a config do gateway inteiro).
// `timesheetAcoes` (opcional, booleano) liga as ações de lançar/alterar horas; só vai para o registro.
// Roda na fila das telas de agentes. Config nova só quando o servidor da pessoa aparece ou some; o gateway só reinicia
// quando o token mudou (ele lê a variável na partida). Se o gateway recusa a config, ficha e .env voltam como estavam.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9._~+/=-]{1,2000}$/; // o .env é lido pelo bash com set -u: nada de $, aspas, espaço
export function definirTimesheet({ raiz, pessoa, usuario, id, tokenId, token, timesheetAcoes, reiniciar, regenerar, env = process.env }) {
  return naFila(raiz, async () => {
    pessoaValida(raiz, pessoa);
    if (!env.TS_MCP_URL?.trim()) throw erro(409, 'O timesheet não está configurado neste servidor.');
    if (timesheetAcoes !== undefined && typeof timesheetAcoes !== 'boolean') throw erro(400, 'Confira a opção de lançar horas: é ligada ou desligada.');
    const pessoas = registro(raiz);
    const { timesheet: antes, timesheetAcoes: acoesAntes, ...resto } = pessoas[pessoa];
    const variavel = variavelDoToken(pessoa), variaveis = lerVariaveis(raiz), antigo = variaveis[variavel];
    const tinhaToken = Boolean(antigo?.trim());
    let timesheet = null;
    if (usuario !== null) {
      const login = typeof usuario === 'string' ? usuario.trim() : '';
      if (!EMAIL.test(login)) throw erro(400, 'Confira o login do timesheet: é o e-mail da conta.');
      for (const [outra, perfil] of Object.entries(pessoas)) {
        if (outra !== pessoa && typeof perfil?.timesheet?.usuario === 'string' && perfil.timesheet.usuario.toLowerCase() === login.toLowerCase()) throw erro(409, `Esse login do timesheet já é de ${nomeDe(raiz, outra) || outra}.`);
      }
      for (const [campo, valor] of [['id', id], ['tokenId', tokenId]]) if (valor !== undefined && !(typeof valor === 'string' && UUID.test(valor))) throw erro(400, `Confira o ${campo} do timesheet: deve ser um uuid.`);
      const mesmo = antes?.usuario?.toLowerCase() === login.toLowerCase();
      timesheet = { usuario: login, ...((id ?? (mesmo ? antes.id : undefined)) !== undefined && { id: id ?? antes.id }), ...((tokenId ?? (mesmo ? antes.tokenId : undefined)) !== undefined && { tokenId: tokenId ?? antes.tokenId }) };
      if (token === undefined || token === null) {
        if (antes?.usuario && !mesmo) throw erro(400, 'Para trocar o login do timesheet, informe o token novo.');
        if (!tinhaToken) throw erro(400, 'Informe o token do timesheet.');
      }
    }
    let valor;
    if (usuario === null) valor = null;
    else if (token !== undefined && token !== null) {
      if (typeof token !== 'string' || !TOKEN.test(token.trim())) throw erro(400, 'Token inválido.');
      valor = token.trim();
      for (const [nome, v] of Object.entries(variaveis)) if (nome !== variavel && /^TS_TOKEN_/.test(nome) && v.trim() === valor) throw erro(409, 'Esse token do timesheet já é de outra pessoa.');
    }
    const temToken = valor === null ? false : valor !== undefined ? true : tinhaToken;
    const tokenMudou = valor === null ? antigo !== undefined : valor !== undefined && valor !== antigo;
    const servidorMudou = Boolean(antes?.usuario && tinhaToken) !== Boolean(timesheet && temToken);
    const acoes = timesheet ? (timesheetAcoes ?? acoesAntes) : undefined;

    gravarPessoas(raiz, { ...pessoas, [pessoa]: { ...resto, ...(timesheet && { timesheet }), ...(acoes !== undefined && { timesheetAcoes: acoes }) } });
    if (valor !== undefined) definirVariavel(raiz, variavel, valor);
    try {
      sincronizar(raiz);
      if (servidorMudou) await regenerar();
    } catch {
      // Devolve só o que esta tela gravou, relendo o arquivo de agora: o que outras telas gravaram nesse meio tempo fica.
      try {
        const agora = lerPessoas(raiz);
        if (agora[pessoa]) {
          const { timesheet: _t, timesheetAcoes: _a, ...base } = agora[pessoa];
          gravarPessoas(raiz, { ...agora, [pessoa]: { ...base, ...(antes && { timesheet: antes }), ...(acoesAntes !== undefined && { timesheetAcoes: acoesAntes }) } });
        }
      } catch { /* o .env abaixo é o que mais importa devolver */ }
      if (valor !== undefined) { try { definirVariavel(raiz, variavel, antigo ?? null); } catch { /* idem */ } }
      try { sincronizar(raiz); } catch { /* o que importa é o arquivo ter voltado */ }
      // O gateway.sh já trocou a config pela recusada antes de validar: gera de novo, agora com o registro de antes.
      await regenerar().catch(() => {});
      throw erro(500, 'O gateway recusou a mudança; nada foi salvo.');
    }
    let aviso;
    if (tokenMudou && reiniciar) {
      const r = await reiniciar();
      if (Array.isArray(r) && r.some((x) => x?.subiu === false)) aviso = 'Salvo, mas o gateway não subiu de novo. Confira o painel de serviços.';
    }
    const todos = lerPessoas(raiz);
    return { pessoa: daPessoa(raiz, pessoa, todos[pessoa], Date.now(), todos), mexidos: [relativo.pessoas], ...(aviso && { aviso }) };
  });
}

// Quais agentes a pessoa usa (tela Pessoas): "todos" ou lista de ids. Grava, sincroniza as pastas e pede a config nova
// ao gateway, na mesma fila do aplicarAgente; se ele recusar, config/pessoas.json volta como era.
export function salvarAgentesDaPessoa({ raiz, pessoa, agentes, regenerar, agora = Date.now() }) {
  return naFila(raiz, async () => {
    pessoaValida(raiz, pessoa);
    if (lerPessoas(raiz)[pessoa].dono === true) throw erro(400, 'O dono usa todos os agentes.');
    if (agentes !== 'todos' && !(Array.isArray(agentes) && agentes.every((a) => typeof a === 'string'))) throw erro(400, 'Agentes inválidos: use "todos" ou uma lista de ids.');
    const arquivo = arquivoPessoas(raiz), antes = readFileSync(arquivo, 'utf8');
    try { definirAgentesDaPessoa(raiz, pessoa, agentes); }
    catch (e) { gravarAtomico(arquivo, antes); throw erro(400, e.message); }
    const depois = readFileSync(arquivo, 'utf8');
    try { sincronizar(raiz); await regenerar(); }
    catch {
      // Relê o arquivo de agora e devolve só o campo desta pessoa: o que outras telas gravaram nesse meio tempo fica.
      try {
        if (readFileSync(arquivo, 'utf8') === depois) throw new Error('sem mudança de fora');
        const agora = JSON.parse(readFileSync(arquivo, 'utf8')), antigo = JSON.parse(antes)[pessoa];
        if (agora?.[pessoa]) {
          if (antigo && Object.hasOwn(antigo, 'agentes')) agora[pessoa].agentes = antigo.agentes; else delete agora[pessoa].agentes;
          gravarAtomico(arquivo, JSON.stringify(agora, null, 2) + '\n');
        }
      } catch { gravarAtomico(arquivo, antes); }
      try { sincronizar(raiz); } catch { /* o que importa é o arquivo ter voltado */ }
      // O gateway.sh já trocou a config pela recusada antes de validar: gera de novo, agora com o registro de antes.
      await regenerar().catch(() => {});
      throw erro(500, 'O gateway recusou a mudança; nada foi salvo.');
    }
    const todos = lerPessoas(raiz);
    return { pessoa: daPessoa(raiz, pessoa, todos[pessoa], agora, todos), mexidos: [relativo.pessoas] };
  });
}
