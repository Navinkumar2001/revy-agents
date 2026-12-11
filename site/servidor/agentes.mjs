// Adaptador HTTP da tela Equipe: o registro de agentes (config/agentes.json) com as contas resolvidas pelo registro de
// donas da Composio. Só o dono chega aqui (o servidor confere antes).
import { readFileSync, rmSync } from 'node:fs';
import { lerAgentes, criarAgente, salvarAgente, apagarAgente, slugDoNome, idValido, tipoDoAgente, botDoAgente, variavelDoBot, REVY, CONTAS_ESPECIAIS, PERSONAGENS } from '../../ops/agente/agentes.mjs';
import { definirVariavel, lerVariaveis } from '../../ops/comum/env-arquivo.mjs';
import { arquivoAgentes, arquivoCrons, arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { lerCrons } from '../../ops/aprovacao/crons.mjs';
import { FAZ_REVY } from '../publico/personagens.mjs';
import { caminhoDaMarca } from '../../ops/conexoes/composio.mjs';
import { lerDonas, podeUsar } from '../../ops/conexoes/composio-donas.mjs';
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { lerPessoas, sincronizar, agentesDaPessoa, gravarPessoas } from '../../ops/pessoas/pessoa.mjs';
import { navegadoresConfigurados } from '../../ops/conexoes/navegador-mcp.mjs';
import { temMarca } from '../../ops/conexoes/composio.mjs';
import { nomeDe } from './perfil.mjs';
import { lerContas } from '../../ops/claude-code/contas.mjs';
import { CLAUDE_CODE, CLAUDE_CODE_DEEPSEEK, temClaudeCodeDeepseek } from '../../ops/agente/modelo.mjs';
import { PROSPECCAO_PADRAO } from '../../ops/prospeccao/config.mjs';
import { ESTEIRA_PADRAO } from '../../ops/esteira/config.mjs';
import { SKILLS_DA_ETAPA, ETAPAS_NO_AR } from '../../ops/esteira/etapas.mjs';

// As contas Composio que `pessoa` (o dono) pode usar.
const contasDoDono = (donas, pessoa) => Object.keys(donas).filter((c) => podeUsar(donas[c], pessoa, true))
  .map((id) => ({ id, toolkit: donas[id].toolkit, apelido: donas[id].apelido }));

// A Revy usa todas as contas que `pessoa` (o dono) pode usar; os outros agentes, as que guardam e que ainda existem no registro.
// O bloco `esteira` só sai com o módulo `desenvolvedor` ligado: a conversa, o Configurar e o link do Quadro saem dele.
// Desligado, o agente vira um agente Claude comum na tela (salvar sem `esteira` não apaga o bloco gravado).
export function estadoAgentes(raiz, pessoa, id = null) {
  const comEsteira = moduloLigado('desenvolvedor', raiz);
  const comProspeccao = moduloLigado('prospeccao', raiz);
  // O tipo só vale com o módulo do tipo ligado; desligado, o agente é comum na tela e o bloco gravado fica.
  const tipo = (a) => { const t = tipoDoAgente(a); return (t === 'desenvolvedor' && comEsteira) || (t === 'prospeccao' && comProspeccao) ? t : 'comum'; };
  const donas = lerDonas(raiz).contas;
  const conta = (id) => ({ id, toolkit: donas[id].toolkit, apelido: donas[id].apelido, ...(caminhoDaMarca(raiz, donas[id].toolkit) && { marca: caminhoDaMarca(raiz, donas[id].toolkit) }) });
  const registro = lerAgentes(raiz);
  const especial = (id) => ({ id, toolkit: id, apelido: '' });
  const pessoas = lerPessoas(raiz);
  // Quem usa o agente: o dono em todos, o colaborador nos liberados; a Revy é de todos. Canais vêm do registro.
  const canais = (p) => [...(typeof p.numero === 'string' ? ['whatsapp'] : []), ...(Number.isSafeInteger(p.telegram?.id) && p.telegram.id > 0 ? ['telegram'] : [])];
  const quem = (id) => Object.keys(pessoas).sort().filter((p) => id === REVY || agentesDaPessoa(pessoas[p], registro).includes(id))
    .map((p) => ({ pessoa: p, nome: nomeDe(raiz, p), canais: canais(pessoas[p]) }));
  const agentes = Object.entries(registro).map(([id, a]) => ({
    id, nome: a.nome, personagem: a.personagem, faz: a.faz || (id === REVY ? FAZ_REVY : ''), revy: id === REVY, quem: quem(id), tipo: tipo(a), ...(comEsteira && a.esteira !== undefined && { esteira: a.esteira }), ...(comProspeccao && a.prospeccao !== undefined && { prospeccao: a.prospeccao }),
    // O bot do Telegram do agente: só o @ (o token fica no .env e nunca sai daqui).
    telegram: botDoAgente(a) ? { usuario: botDoAgente(a).usuario } : null,
    // A Revy fica só com as contas Composio do dono, sem especiais; os outros agentes mantêm github/navegador.
    contas: id === REVY ? contasDoDono(donas, pessoa).map((c) => conta(c.id))
      : (Array.isArray(a.contas) ? a.contas : []).filter((c) => CONTAS_ESPECIAIS.includes(c) || Object.hasOwn(donas, c)).map((c) => CONTAS_ESPECIAIS.includes(c) ? especial(c) : conta(c)),
  }));
  // Com `id` volta só esse agente, com as instruções (a tela Configurar edita); id que não existe é 404.
  if (id !== null) {
    const um = agentes.find((a) => a.id === id);
    if (!um) throw erro(404, 'Esse agente não existe mais.');
    return { agentes: [{ ...um, instrucoes: registro[id].instrucoes ?? '' }] };
  }
  const criado = (a) => registro[a.id].criadoEm ?? '';
  return { agentes: [...agentes.filter((a) => a.revy), ...agentes.filter((a) => !a.revy).sort((a, b) => criado(a).localeCompare(criado(b)))] };
}

// Opções do formulário de agente: contas que o dono pode dar (mais github/navegador se configurados) e personagens.
export function opcoesDoAgente({ raiz, env, pessoa }) {
  const marca = (toolkit) => temMarca(raiz, toolkit) ? `/marcas/composio/${toolkit}.svg` : null;
  const contas = contasDoDono(lerDonas(raiz).contas, pessoa).map((c) => ({ ...c, marca: marca(c.toolkit) }));
  const especial = (id) => ({ id, toolkit: id, apelido: '', marca: null });
  if (env.GITHUB_TOKEN?.trim()) contas.push({ ...especial('github'), marca: marca('github') });
  if (pessoa in navegadoresConfigurados(raiz, lerPessoas(raiz), env)) contas.push(especial('navegador'));
  if (env.TS_MCP_URL?.trim()) contas.push({ ...especial('timesheet'), apelido: 'login de quem fala' });
  return {
    contas, personagens: [...PERSONAGENS],
    // Desligado, o formulário esconde a ideia "Desenvolver código" (ela criaria um agente com esteira sem rotas).
    desenvolvedor: moduloLigado('desenvolvedor', raiz),
    prospeccao: moduloLigado('prospeccao', raiz),
    ...(moduloLigado('prospeccao', raiz) && { opcoesDaProspeccao: opcoesDaProspeccao(raiz, env) }),
    ...opcoesDaEsteira(),
  };
}

// O que o Configurar da Prospecção precisa: o padrão, os dois Claude Code (sem a chave no servidor, o DeepSeek aparece avisado) e as contas.
function opcoesDaProspeccao(raiz, env) {
  const registro = lerContas(raiz);
  return {
    padrao: PROSPECCAO_PADRAO, contas: registro.contas.map((c) => c.nome), contaPadrao: registro.padrao,
    modelos: [{ ...CLAUDE_CODE_DEEPSEEK, temChave: temClaudeCodeDeepseek(env) }, { ...CLAUDE_CODE, temChave: true }]
      .map(({ ref, nome, esforcos, padrao, temChave }) => ({ ref, nome, esforcos: [...esforcos], padrao, temChave })),
  };
}

// O que a tela Configurar do Desenvolvedor precisa: skills por etapa, a esteira padrão e as etapas que já rodam.
function opcoesDaEsteira() {
  return { skills: SKILLS_DA_ETAPA, esteiraPadrao: ESTEIRA_PADRAO, etapasNoAr: ETAPAS_NO_AR };
}

const lerTexto = (arquivo) => { try { return readFileSync(arquivo, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const devolver = (arquivo, texto) => texto === null ? rmSync(arquivo, { force: true }) : gravarAtomico(arquivo, texto);

// Uma fila por raiz: criar, salvar e apagar rodam um de cada vez, então dois "Criar" iguais não viram `x` e `x-2`.
const filas = new Map();
export function naFila(raiz, tarefa) {
  const fim = (filas.get(raiz) ?? Promise.resolve()).then(tarefa);
  filas.set(raiz, fim.catch(() => {}));
  return fim;
}
export const aplicarAgente = (args) => naFila(args.raiz, () => aplicar(args));

// Tira o id de agente apagado da lista de cada pessoa (lista que esvazia perde o campo; "todos" fica). Devolve se mudou algo.
function tirarDasPessoas(raiz, id) {
  const pessoas = lerPessoas(raiz); let mudou = false;
  for (const p of Object.keys(pessoas)) {
    const lista = pessoas[p].agentes;
    if (!Array.isArray(lista) || !lista.includes(id)) continue;
    const { agentes, ...resto } = pessoas[p], sobra = lista.filter((x) => x !== id);
    pessoas[p] = sobra.length ? { ...resto, agentes: sobra } : resto; mudou = true;
  }
  if (mudou) gravarPessoas(raiz, pessoas);
  return mudou;
}

// Rollback do apagar: relê as pessoas de agora e põe de volta só o id removido na lista de quem o tinha; o resto fica.
function devolverNasPessoas(raiz, arquivo, antes, id, depois) {
  try {
    if (depois === null || readFileSync(arquivo, 'utf8') === depois) return devolver(arquivo, antes);
    const agora = JSON.parse(readFileSync(arquivo, 'utf8')), velho = JSON.parse(antes);
    for (const p of Object.keys(velho)) {
      const lista = velho[p].agentes;
      if (!agora[p] || !Array.isArray(lista) || !lista.includes(id)) continue;
      if (typeof agora[p].agentes === 'string') continue;
      const atual = Array.isArray(agora[p].agentes) ? agora[p].agentes : [];
      if (!atual.includes(id)) agora[p].agentes = [...lista.filter((x) => x === id || atual.includes(x)), ...atual.filter((x) => !lista.includes(x))];
    }
    gravarAtomico(arquivo, JSON.stringify(agora, null, 2) + '\n');
  } catch { devolver(arquivo, antes); }
}

// Grava o agente, sincroniza as pastas e pede a config nova ao gateway; se ele recusar, tudo volta ao que era.
// Apagar pede a config ANTES de sincronizar: o sincronizar apaga a pasta de trabalho do agente, e isso não volta.
const NAO_SUBIU = 'Apagado, mas o gateway não subiu de novo. Confira o painel de serviços.';
const RECUSA = { criar: 'O gateway recusou o agente novo; nada foi salvo.', salvar: 'O gateway recusou a mudança; nada foi salvo.', apagar: 'O gateway recusou apagar o agente; nada foi apagado.' };
async function aplicar({ raiz, acao, id, dados, regenerar, reiniciar, agora = Date.now() }) {
  if (acao !== 'criar' && !idValido(id)) throw erro(400, 'Agente inválido.');
  if (acao === 'apagar' && id === REVY) throw erro(400, 'A Revy não se apaga.');
  const arquivo = arquivoAgentes(raiz), antes = lerTexto(arquivo);
  // Agente apagado com bot conectado: a conta dele sai da config, mas o gateway só a larga reiniciando.
  const comBot = acao === 'apagar' && Object.hasOwn(lerAgentes(raiz), id) && (botDoAgente(lerAgentes(raiz)[id]) !== null || Object.hasOwn(lerVariaveis(raiz), variavelDoBot(id)));
  const crons = arquivoCrons(raiz);
  const quemArq = arquivoPessoas(raiz), pessoasAntes = acao === 'apagar' ? lerTexto(quemArq) : null;
  const mexidos = [relativo.agentes];
  let resposta, movidas = [], pessoasDepois = null;
  // Na criação, nome repetido é recusado (sem o sufixo -2 da entrega 1). O id vem do nome; um agente renomeado pode ter ficado com ele.
  if (acao === 'criar' && typeof dados?.nome === 'string') { const novoId = slugDoNome(dados.nome, []); if (Object.hasOwn(lerAgentes(raiz), novoId)) throw erro(409, `Já existe um agente com esse endereço (${novoId}).`); }
  try {
    if (acao === 'apagar') {
      const lista = lerCrons(raiz).map((c) => { if (c.agente !== id) return c; movidas.push(c.id); const { agente, ...resto } = c; return resto; });
      apagarAgente(raiz, id); resposta = { id };
      if (tirarDasPessoas(raiz, id)) { mexidos.push(relativo.pessoas); pessoasDepois = lerTexto(quemArq); }
      if (movidas.length) { gravarAtomico(crons, JSON.stringify(lista, null, 2) + '\n'); mexidos.push(relativo.crons); }
    } else {
      const r = acao === 'criar' ? criarAgente(raiz, dados, agora) : salvarAgente(raiz, id, dados);
      resposta = { id: r.id, agente: r.agente };
    }
  } catch (e) { devolver(arquivo, antes); if (pessoasAntes !== null) devolverNasPessoas(raiz, quemArq, pessoasAntes, id, pessoasDepois); throw e; }
  try {
    if (acao === 'apagar') { await regenerar(); sincronizar(raiz); }
    else { sincronizar(raiz); await regenerar(); }
  } catch {
    devolver(arquivo, antes);
    // As rotinas voltam ao agente relendo o arquivo de agora: o que foi escrito nesse meio tempo fica.
    if (movidas.length) { try { gravarAtomico(crons, JSON.stringify(lerCrons(raiz).map((c) => movidas.includes(c.id) && c.agente === undefined ? { ...c, agente: id } : c), null, 2) + '\n'); } catch { /* o registro é o que importa */ } }
    if (pessoasAntes !== null) devolverNasPessoas(raiz, quemArq, pessoasAntes, id, pessoasDepois);
    try { sincronizar(raiz); } catch { /* o que importa é o arquivo ter voltado */ }
    // O gateway.sh já trocou a config pela recusada antes de validar: gera de novo, agora com o registro de antes.
    await regenerar().catch(() => {});
    throw erro(500, RECUSA[acao]);
  }
  // O token do bot do agente apagado sai do .env só agora: com o gateway recusando, o agente e o token ficam.
  if (acao === 'apagar') {
    try { const variavel = variavelDoBot(id); if (Object.hasOwn(lerVariaveis(raiz), variavel)) definirVariavel(raiz, variavel, null); }
    catch { /* o agente já saiu; a linha que sobrar não é lida por nenhuma conta */ }
  }
  let aviso;
  if (comBot) {
    try { const r = await reiniciar(); if (Array.isArray(r) && r.some((x) => x?.subiu === false)) aviso = NAO_SUBIU; }
    catch { aviso = NAO_SUBIU; }
  }
  return { ...resposta, mexidos, ...(acao === 'apagar' ? { rotinasMovidas: movidas.length } : {}), ...(aviso && { aviso }) };
}
