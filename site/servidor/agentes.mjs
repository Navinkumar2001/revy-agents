// Adaptador HTTP da tela Equipe: o registro de agentes (config/agentes.json) com as contas resolvidas pelo registro de
// donas da Composio. Só o dono chega aqui (o servidor confere antes).
import { readFileSync, rmSync } from 'node:fs';
import { lerAgentes, criarAgente, definirAprende, salvarAgente, apagarAgente, slugDoNome, idValido, tipoDoAgente, botDoAgente, variavelDoBot, REVY, PERSONAGENS } from '../../ops/agente/agentes.mjs';
import { definirVariavel, lerVariaveis } from '../../ops/comum/env-arquivo.mjs';
import { arquivoAgentes, arquivoCrons, arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { lerCrons } from '../../ops/aprovacao/crons.mjs';
import { proporCron } from '../../ops/empresa/brain.mjs';
import { ARQUIVO_PROJETOS_AGENTES, esquecerAgente } from '../../ops/empresa/projetos-do-agente.mjs';
import { FAZ_REVY } from '../publico/personagens.mjs';
import { caminhoDaMarca } from '../../ops/conexoes/composio.mjs';
import { lerDonas, podeUsar } from '../../ops/conexoes/composio-donas.mjs';
import { conexoesDaEntrada, lerConexoes, diretasVivas } from '../../ops/conexoes/conexoes-da-entrada.mjs';
import { moduloLigado } from '../../ops/comum/cliente.mjs';
import { donoDoWhatsapp, lerSituacoes, pessoasComConta } from '../../ops/conexoes/whatsapp-pessoal/comum.mjs';
import { lerPessoas, sincronizar, agentesDaPessoa, gravarPessoas, donoDe } from '../../ops/pessoas/pessoa.mjs';
import { navegadoresConfigurados } from '../../ops/conexoes/navegador-mcp.mjs';
import { baixarMarcas, CATALOGO, lerContasSalvas, temMarca } from '../../ops/conexoes/composio.mjs';
import { nomeDe } from './perfil.mjs';
import { lerModelos, modeloPorId, cronDoModelo } from '../../ops/agente/modelos-de-agente.mjs';
import { idiomaDaPessoa } from '../../ops/agente/idioma.mjs';
import { lerContas } from '../../ops/claude-code/contas.mjs';
import { seletorDoTipo, seletoresDosTipos } from '../../ops/agente/modelo.mjs';
import { CONTA_DA_PROSPECCAO, PROSPECCAO_PADRAO } from '../../ops/prospeccao/config.mjs';
import { ESTEIRA_PADRAO } from '../../ops/esteira/config.mjs';
import { SKILLS_DA_ETAPA, ETAPAS_NO_AR } from '../../ops/esteira/etapas.mjs';

// As contas Composio que `pessoa` (o dono) pode usar.
const contasDoDono = (donas, pessoa) => Object.keys(donas).filter((c) => podeUsar(donas[c], pessoa, true))
  .map((id) => ({ id, toolkit: donas[id].toolkit, apelido: donas[id].apelido }));

// Campo opcional do registro, que pode ter sido editado à mão: só texto vale.
const textoCurto = (v) => typeof v === 'string' ? v.trim() : '';

// As contas de todo agente, a Revy inclusive, são o que `conexoesDaEntrada` dá para `pessoa` (o dono): a lista do agente
// já passou pelo registro de donas, pela troca por Composio e, na Revy, por `semContas`.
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
  // integracoes.json ilegível não derruba a tela: sem entrada, nenhum agente mostra conta (nunca concede).
  let entrada = null;
  try { entrada = lerConexoes(raiz); } catch { /* fecha: sem contas */ }
  const contasDe = (a) => {
    if (!entrada) return [];
    // O GitHub fechado pela lista de projetos segue marcado aqui: a tela grava esta lista, e ele volta quando o agente volta a ver todos.
    const e = conexoesDaEntrada({ ...entrada, fechaGithub: undefined, p: pessoa, a });
    return [...e.composio.map(conta), ...e.diretas.map(especial), ...['navegador', 'timesheet'].filter((c) => e[c]).map(especial), ...(e.whatsapp ? [doWhatsapp(raiz, pessoa)] : [])];
  };
  const pessoas = lerPessoas(raiz);
  // Quem usa o agente: o dono em todos, o colaborador nos liberados; a Revy é de todos. Canais vêm do registro.
  const canais = (p) => [...(typeof p.numero === 'string' ? ['whatsapp'] : []), ...(Number.isSafeInteger(p.telegram?.id) && p.telegram.id > 0 ? ['telegram'] : [])];
  const quem = (id) => Object.keys(pessoas).sort().filter((p) => id === REVY || agentesDaPessoa(pessoas[p], registro).includes(id))
    .map((p) => ({ pessoa: p, nome: nomeDe(raiz, p), canais: canais(pessoas[p]) }));
  const agentes = Object.entries(registro).map(([id, a]) => ({
    id, nome: a.nome, personagem: a.personagem, faz: a.faz || (id === REVY ? FAZ_REVY : ''), revy: id === REVY, papel: textoCurto(a.papel), grupo: id === REVY ? '' : textoCurto(a.grupo), aprende: a.aprende === true, quem: quem(id), tipo: tipo(a), ...(a.faltaSeApresentar === true && { faltaSeApresentar: true }), ...(comEsteira && a.esteira !== undefined && { esteira: a.esteira }), ...(comProspeccao && a.prospeccao !== undefined && { prospeccao: a.prospeccao }),
    // O bot do Telegram do agente: só o @ (o token fica no .env e nunca sai daqui).
    // A cor da conversa, quando o dono escolheu uma na gaveta de ajustes; sem ela a tela usa a do tipo.
    ...(typeof a.cor === 'string' && { cor: a.cor }),
    telegram: botDoAgente(a) ? { usuario: botDoAgente(a).usuario } : null,
    contas: contasDe(id),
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

// Junta `ultima` (hora e prévia da última mensagem) a cada agente. A conversa vem do banco, que pode estar fora:
// passou de `limite` ms ou falhou, a lista sai igual, sem prévia.
export async function comUltimas(agentes, buscar, limite = 800) {
  let por = {}, timer;
  try {
    por = await Promise.race([Promise.resolve().then(buscar), new Promise((_, no) => { timer = setTimeout(no, limite); })]) ?? {};
  } catch { /* banco fora ou lento: sem prévia */ } finally { clearTimeout(timer); }
  return agentes.map((a) => ({ ...a, ultima: por[a.id] ?? null }));
}

export const gruposExistentes = (registro) => [...new Set(Object.values(registro).map((a) => textoCurto(a.grupo)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

// O WhatsApp pessoal de quem está na tela, pelo final do número; só ele mesmo marca (a regra é conexoesDaEntrada).
const doWhatsapp = (raiz, pessoa) => ({ id: 'whatsapp', toolkit: 'whatsapp', apelido: `final ${lerSituacoes(raiz)[pessoa]?.final ?? ''}`.trim(), marca: null });
export const tiposDosModelos = (modelos = lerModelos()) => [...new Set(modelos.flatMap((m) => [...m.contas, ...(m.algumaDas ?? [])]))].filter((t) => CATALOGO.includes(t));

// Baixa, em segundo plano e uma vez por processo, as marcas que faltam para a galeria de modelos: aparecem na abertura seguinte.
const marcasPedidas = new Set();
export async function baixarMarcasDosModelos({ raiz, env, buscar }) {
  if (!env.COMPOSIO_MCP_URL?.trim() || marcasPedidas.has(raiz)) return;
  marcasPedidas.add(raiz);
  await baixarMarcas({ raiz, slugs: tiposDosModelos(), buscar });
}

// Opções do formulário de agente: contas que o dono pode dar (mais github/navegador se configurados) e personagens.
// `claudeCode`: o Claude Code existe neste painel (terminalLigado), como no seletor do chat.
export function opcoesDoAgente({ raiz, env, pessoa, claudeCode = false }) {
  const marca = (toolkit) => temMarca(raiz, toolkit) ? `/marcas/composio/${toolkit}.svg` : null;
  // Conexões ilegíveis: só o que não depende delas (navegador, timesheet, github do brain) aparece; nada da Composio.
  let { donas, diretas, comEscrita } = { donas: {}, diretas: [], comEscrita: new Set() };
  try { ({ donas, diretas, comEscrita } = lerConexoes(raiz)); } catch { /* fecha */ }
  const dono = donoDe(lerPessoas(raiz));
  // O endereço (e-mail) de cada conta, quando a Composio disse: no Configurar ele separa duas contas do mesmo serviço.
  const enderecos = new Map(lerContasSalvas(raiz).filter((c) => c.id && c.conta).map((c) => [c.id, c.conta]));
  const contas = contasDoDono(donas, pessoa).map((c) => ({ ...c, marca: marca(c.toolkit), ...(enderecos.has(c.id) && { endereco: enderecos.get(c.id) }) }));
  const especial = (id) => ({ id, toolkit: id, apelido: '', marca: null });
  // Login direto que a Composio já cobre some: a regra é `substituidas`.
  for (const nome of diretasVivas(diretas, donas, dono, comEscrita)) contas.push({ ...especial(nome), marca: marca(nome) });
  if (pessoa in navegadoresConfigurados(raiz, lerPessoas(raiz), env)) contas.push(especial('navegador'));
  if (env.TS_MCP_URL?.trim()) contas.push({ ...especial('timesheet'), apelido: 'login de quem fala' });
  if (donoDoWhatsapp(lerPessoas(raiz), pessoa) && pessoasComConta(raiz).includes(pessoa)) contas.push(doWhatsapp(raiz, pessoa));
  const modelos = lerModelos(undefined, idiomaDaPessoa(raiz, pessoa));
  return {
    contas, personagens: [...PERSONAGENS],
    // Modelos prontos do "Novo agente"; `contas` deles são tipos (gmail), que o formulário casa com as contas da pessoa.
    modelos,
    // A marca de cada tipo de conta que os modelos citam, para quem ainda não conectou; sem o SVG baixado, a tela usa a inicial.
    marcas: Object.fromEntries(tiposDosModelos(modelos).filter((t) => temMarca(raiz, t)).map((t) => [t, marca(t)])),
    // As IAs do Novo agente, por tipo de agente: a mesma lista e o mesmo marcado do seletor do chat.
    seletores: seletoresDosTipos({ env, claudeCode }),
    // Grupos que já existem, para o campo Grupo sugerir (o texto segue livre).
    grupos: gruposExistentes(lerAgentes(raiz)),
    // Desligado, o formulário esconde a ideia "Desenvolver código" (ela criaria um agente com esteira sem rotas).
    desenvolvedor: moduloLigado('desenvolvedor', raiz),
    prospeccao: moduloLigado('prospeccao', raiz),
    ...(moduloLigado('prospeccao', raiz) && { opcoesDaProspeccao: opcoesDaProspeccao(raiz, env) }),
    ...opcoesDaEsteira(),
  };
}

// O que o Configurar da Prospecção precisa: o padrão, os três modelos do Claude Code (sem a chave no servidor, DeepSeek e Ember
// aparecem avisados) e as contas que existem. `contaPadrao`: a que o executor usa quando o bloco não diz (null se ela não existe).
function opcoesDaProspeccao(raiz, env) {
  const contas = lerContas(raiz).contas.map((c) => c.nome);
  return {
    padrao: PROSPECCAO_PADRAO, contas, contaPadrao: contas.includes(CONTA_DA_PROSPECCAO) ? CONTA_DA_PROSPECCAO : null,
    // A mesma lista do seletor do chat deste agente (seletorDoTipo): os mesmos nomes, na mesma ordem, e o mesmo aviso.
    modelos: seletorDoTipo('prospeccao', { env }).modelos.map(({ ref, nome, esforcos, padrao, disponivel, aviso }) => ({ ref, nome, esforcos, padrao, temChave: disponivel, aviso })),
  };
}

// O que a tela Configurar do Desenvolvedor precisa: skills por etapa, a esteira padrão e as etapas que já rodam.
function opcoesDaEsteira() {
  return { skills: SKILLS_DA_ETAPA, esteiraPadrao: ESTEIRA_PADRAO, etapasNoAr: ETAPAS_NO_AR };
}

export const lerTexto = (arquivo) => { try { return readFileSync(arquivo, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
export const devolver = (arquivo, texto) => texto === null ? rmSync(arquivo, { force: true }) : gravarAtomico(arquivo, texto);

// Uma fila por raiz: criar, salvar e apagar rodam um de cada vez, então dois "Criar" iguais não viram `x` e `x-2`.
// `ocupadas` conta as tarefas na fila de cada raiz (a etapa `fila` sai quando há outra na frente).
const filas = new Map(), ocupadas = new Map();
export function naFila(raiz, tarefa) {
  ocupadas.set(raiz, (ocupadas.get(raiz) ?? 0) + 1);
  const fim = (filas.get(raiz) ?? Promise.resolve()).then(tarefa).finally(() => ocupadas.set(raiz, ocupadas.get(raiz) - 1));
  filas.set(raiz, fim.catch(() => {}));
  return fim;
}

// As etapas que a tela mostra enquanto a ação roda: chave estável, texto por ação.
export const ETAPAS_AGENTE = {
  fila: { criar: 'Esperando outra mudança terminar…', salvar: 'Esperando outra mudança terminar…', apagar: 'Esperando outra mudança terminar…' },
  guardar: { criar: 'Guardando o agente…', salvar: 'Guardando o agente…', apagar: 'Apagando o agente…' },
  pasta: { criar: 'Criando a pasta…', salvar: 'Atualizando a pasta…', apagar: 'Limpando a pasta…' },
  validar: { criar: 'Validando com o gateway…', salvar: 'Validando com o gateway…', apagar: 'Validando com o gateway…' },
  reiniciar: { apagar: 'Reiniciando o gateway…' },
  historico: { criar: 'Salvando no histórico…', salvar: 'Salvando no histórico…', apagar: 'Salvando no histórico…' },
};
// A etapa de cada pedido em curso, em memória; no máximo 50 (o mais velho sai primeiro).
const andamentos = new Map();
const PEDIDO = /^[A-Za-z0-9-]{8,64}$/;
export const etapaDoPedido = (pedido) => andamentos.get(pedido) ?? null;

// `pedido` (do navegador) guarda a etapa para a rota de andamento; `aoEtapa` avisa cada etapa; `gravar` faz o commit.
export async function aplicarAgente({ pedido, aoEtapa, gravar, ...args }) {
  const id = typeof pedido === 'string' && PEDIDO.test(pedido) ? pedido : null;
  const etapa = (chave) => {
    if (id) {
      andamentos.delete(id); andamentos.set(id, { chave, texto: ETAPAS_AGENTE[chave][args.acao] ?? ETAPAS_AGENTE[chave].salvar });
      if (andamentos.size > 50) andamentos.delete(andamentos.keys().next().value);
    }
    aoEtapa?.(chave);
  };
  try {
    if (ocupadas.get(args.raiz) > 0) etapa('fila');
    const r = await naFila(args.raiz, () => aplicar({ ...args, etapa }));
    if (!gravar) return r;
    etapa('historico');
    return { ...r, commit: await gravar(r.mexidos) };
  } finally { if (id) andamentos.delete(id); }
}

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

// Rollback do registro: volta só o que esta ação mudou. Enquanto o gateway validava, outra tela pode ter trocado a cor
// de um agente (rota fora da fila): isso fica.
function devolverRegistro(arquivo, antes, depois) {
  let agora;
  try {
    agora = lerTexto(arquivo);
    if (agora === depois || agora === null || depois === null) return devolver(arquivo, antes);
    const ler = (t) => (t === null ? {} : JSON.parse(t)), a = ler(antes).agentes ?? {}, d = ler(depois).agentes ?? {}, raizDeAgora = ler(agora), v = raizDeAgora.agentes ?? {};
    const igual = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    for (const id of new Set([...Object.keys(a), ...Object.keys(d)])) {
      if (igual(a[id], d[id])) continue;
      if (a[id] === undefined) { delete v[id]; continue; }
      if (d[id] === undefined || v[id] === undefined) { v[id] = a[id]; continue; }
      for (const campo of new Set([...Object.keys(a[id]), ...Object.keys(d[id])])) {
        if (igual(a[id][campo], d[id][campo]) || !igual(v[id][campo], d[id][campo])) continue;
        if (a[id][campo] === undefined) delete v[id][campo]; else v[id][campo] = a[id][campo];
      }
    }
    gravarAtomico(arquivo, JSON.stringify({ ...raizDeAgora, agentes: v }, null, 2) + '\n');
  } catch { devolver(arquivo, antes); }
}

// `parte`: a tela Configurar grava uma coisa por vez (o texto pelo Salvar; personagem, chaves, etapas e cada conta na hora). Aqui a
// parte entra por cima da ficha gravada agora, então duas gravações seguidas, ou fora de ordem, não se sobrescrevem.
// A conta vem como mudança ({ conta, ligada }), nunca como lista; ligar exige que a conta esteja entre as que o dono pode dar.
const PARTES = ['nome', 'papel', 'grupo', 'faz', 'instrucoes', 'personagem', 'aprende', 'esteira', 'prospeccao'];
function fichaComAParte({ raiz, id, dados, env, pessoa }) {
  const registro = lerAgentes(raiz);
  if (!Object.hasOwn(registro, id)) throw erro(404, 'Esse agente não existe mais.');
  if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) throw erro(400, 'Dados do agente inválidos.');
  const chaves = Object.keys(dados), comConta = chaves.includes('conta');
  if (!chaves.length || (comConta ? chaves.some((c) => c !== 'conta' && c !== 'ligada') : chaves.some((c) => !PARTES.includes(c)))) throw erro(400, 'Dados do agente inválidos.');
  // O bloco do tipo só vai quando é ele que muda, e a cor nunca: sem eles, salvarAgente guarda o que está gravado.
  const gravada = registro[id], { esteira: _e, prospeccao: _p, cor: _c, ...ficha } = gravada;
  const base = { ...ficha, faz: ficha.faz ?? '', instrucoes: ficha.instrucoes ?? '', contas: Array.isArray(ficha.contas) ? ficha.contas : [] };
  // O bloco de outro tipo não entra por aqui: ele tornaria o agente de um tipo que ele não é.
  for (const bloco of ['esteira', 'prospeccao']) if (dados[bloco] !== undefined && gravada[bloco] === undefined) throw erro(400, 'Dados do agente inválidos.');
  if (!comConta) return { ...base, ...dados };
  const { conta, ligada } = dados;
  if (typeof conta !== 'string' || typeof ligada !== 'boolean') throw erro(400, 'Conta inválida.');
  // Conexões ilegíveis: a lista vem curta e a decisão sairia sobre dado que não se leu.
  try { lerConexoes(raiz); } catch { throw erro(409, 'Não consegui ler as conexões (o arquivo de integrações está com erro). Corrija e salve de novo; nada foi salvo.'); }
  if (ligada && !opcoesDoAgente({ raiz, env, pessoa }).contas.some((c) => c.id === conta)) throw erro(400, 'Essa conta não está mais disponível.');
  const com = (lista, sim) => (sim ? [...new Set([...lista, conta])] : lista.filter((c) => c !== conta));
  if (id !== REVY) return { ...base, contas: com(base.contas, ligada) };
  // A Revy usa todas, menos as desmarcadas; o WhatsApp pessoal só entra marcado.
  return conta === 'whatsapp' ? { ...base, maisContas: com(gravada.maisContas, ligada) } : { ...base, semContas: com(gravada.semContas, !ligada) };
}

// Grava o agente, sincroniza as pastas e pede a config nova ao gateway; se ele recusar, tudo volta ao que era.
// Apagar pede a config ANTES de sincronizar: o sincronizar apaga a pasta de trabalho do agente, e isso não volta.
const NAO_SUBIU = 'Apagado, mas o gateway não subiu de novo. Confira o painel de serviços.';
const RECUSA = { criar: 'O gateway recusou o agente novo; nada foi salvo.', salvar: 'O gateway recusou a mudança; nada foi salvo.', aprende: 'O gateway recusou a mudança; nada foi salvo.', parte: 'O gateway recusou a mudança; nada foi salvo.', apagar: 'O gateway recusou apagar o agente; nada foi apagado.' };
async function aplicar({ raiz, acao, id, dados, regenerar, reiniciar, agora = Date.now(), env = process.env, pessoa, trabalho = async () => null, usados = async () => [], etapa }) {
  if (acao !== 'criar' && !idValido(id)) throw erro(400, 'Agente inválido.');
  if (acao === 'apagar' && id === REVY) throw erro(400, 'A Revy não se apaga.');
  // Com número ligado, o chip ficaria conectado a uma conta que some da config: desconecta pelo painel antes.
  if (acao === 'apagar' && lerAgentes(raiz)[id]?.whatsapp === true) throw erro(409, `Desconecte o WhatsApp de ${lerAgentes(raiz)[id].nome ?? id} antes de apagar o agente.`);
  // Trabalho no meio ficaria órfão: a resposta sem agente e o card sem quem o continue. Quem para é a pessoa, à vista dela.
  const emCurso = acao === 'apagar' ? await trabalho(id) : null, nomeDele = emCurso && (lerAgentes(raiz)[id]?.nome ?? id);
  if (emCurso?.card) throw erro(409, `${nomeDele} ainda tem o card ${emCurso.card} aberto. Termine ou cancele o card antes de apagar.`);
  if (emCurso) throw erro(409, `${nomeDele} está trabalhando agora. Espere terminar ou pare a resposta antes de apagar.`);
  etapa('guardar');
  // A ficha da Revy só sabe das contas que mostrou: uma conta que ela não mostrou (sem dona, por exemplo) segue como estava.
  if (acao === 'salvar' && id === REVY && pessoa !== undefined && Array.isArray(dados?.contas)) {
    try { lerConexoes(raiz); } catch { throw erro(409, 'Não consegui ler as conexões (o arquivo de integrações está com erro). Corrija e salve de novo; nada foi salvo.'); }
    const mostradas = opcoesDoAgente({ raiz, env, pessoa }).contas.map((c) => c.id), escolhidas = new Set(dados.contas);
    const antigas = lerAgentes(raiz)[REVY].semContas ?? [];
    // O WhatsApp pessoal não está em "todas": marcado vai para `maisContas`, e nunca para `semContas`.
    const fora = mostradas.filter((c) => c !== 'whatsapp' && !escolhidas.has(c));
    const whatsapp = mostradas.includes('whatsapp') ? { maisContas: escolhidas.has('whatsapp') ? ['whatsapp'] : [] } : {};
    dados = { ...dados, ...whatsapp, semContas: [...antigas.filter((c) => !mostradas.includes(c)), ...fora] };
  }
  if (acao === 'parte') dados = fichaComAParte({ raiz, id, dados, env, pessoa });
  const arquivo = arquivoAgentes(raiz), antes = lerTexto(arquivo);
  // Agente apagado com bot conectado: a conta dele sai da config, mas o gateway só a larga reiniciando.
  const comBot = acao === 'apagar' && Object.hasOwn(lerAgentes(raiz), id) && (botDoAgente(lerAgentes(raiz)[id]) !== null || Object.hasOwn(lerVariaveis(raiz), variavelDoBot(id)));
  const crons = arquivoCrons(raiz);
  const quemArq = arquivoPessoas(raiz), pessoasAntes = acao === 'apagar' ? lerTexto(quemArq) : null;
  const mexidos = [relativo.agentes];
  let resposta, movidas = new Map(), pessoasDepois = null;
  // Na criação, nome repetido é recusado. O id vem do nome; um agente renomeado pode ter ficado com ele, e o que nasceu depois de
  // outro apagado com o mesmo nome tem o sufixo.
  let jaForam = [];
  if (acao === 'criar' && typeof dados?.nome === 'string') {
    const novoId = slugDoNome(dados.nome), igual = Object.entries(lerAgentes(raiz)).find(([x, a]) => x === novoId || (/-\d+$/.test(x) && slugDoNome(a.nome) === novoId));
    if (igual) throw erro(409, `Já existe um agente com esse endereço (${igual[0]}).`);
    // Banco fora: sobram os apagados que o registro anotou e as pastas (criarAgente).
    try { jaForam = await usados() ?? []; } catch (e) { console.warn(`agente novo: não consegui ver os ids com conversa: ${e.message}`); }
  }
  try {
    if (acao === 'apagar') {
      // As rotinas dele passam para a Revy desligadas (decisão do dono, 22 dez 2026): só a pessoa religa. `veioDe` diz de quem eram.
      const nome = lerAgentes(raiz)[id]?.nome ?? id;
      const lista = lerCrons(raiz).map((c) => { if (c.agente !== id) return c; movidas.set(c.id, c); const { agente, ...resto } = c; return { ...resto, ligada: false, veioDe: nome }; });
      apagarAgente(raiz, id); resposta = { id };
      if (tirarDasPessoas(raiz, id)) { mexidos.push(relativo.pessoas); pessoasDepois = lerTexto(quemArq); }
      if (movidas.size) { gravarAtomico(crons, JSON.stringify(lista, null, 2) + '\n'); mexidos.push(relativo.crons); }
    } else {
      const r = acao === 'criar' ? criarAgente(raiz, dados, agora, jaForam) : acao === 'aprende' ? definirAprende(raiz, id, dados?.aprende) : salvarAgente(raiz, id, dados);
      resposta = { id: r.id, agente: r.agente };
    }
  } catch (e) { devolver(arquivo, antes); if (pessoasAntes !== null) devolverNasPessoas(raiz, quemArq, pessoasAntes, id, pessoasDepois); throw e; }
  const depois = lerTexto(arquivo);
  try {
    if (acao === 'apagar') { etapa('validar'); await regenerar(); etapa('pasta'); sincronizar(raiz); }
    else { etapa('pasta'); sincronizar(raiz); etapa('validar'); await regenerar(); }
  } catch {
    devolverRegistro(arquivo, antes, depois);
    // As rotinas voltam ao agente relendo o arquivo de agora: o que foi escrito nesse meio tempo fica.
    const devolvida = ({ ligada: _l, veioDe: _v, ...c }) => { const { ligada, veioDe } = movidas.get(c.id); return { ...c, ...(ligada !== undefined && { ligada }), ...(veioDe !== undefined && { veioDe }), agente: id }; };
    if (movidas.size) { try { gravarAtomico(crons, JSON.stringify(lerCrons(raiz).map((c) => movidas.has(c.id) && c.agente === undefined ? devolvida(c) : c), null, 2) + '\n'); } catch { /* o registro é o que importa */ } }
    if (pessoasAntes !== null) devolverNasPessoas(raiz, quemArq, pessoasAntes, id, pessoasDepois);
    try { sincronizar(raiz); } catch { /* o que importa é o arquivo ter voltado */ }
    // O gateway.sh já trocou a config pela recusada antes de validar: gera de novo, agora com o registro de antes.
    await regenerar().catch(() => {});
    throw erro(500, RECUSA[acao]);
  }
  // O token do bot do agente apagado sai do .env só agora: com o gateway recusando, o agente e o token ficam. O mesmo vale para
  // os projetos que ele via: a entrada que ficar por erro no arquivo só fecha.
  if (acao === 'apagar') {
    try { if (esquecerAgente(raiz, id)) mexidos.push(ARQUIVO_PROJETOS_AGENTES); } catch (e) { console.warn(`${ARQUIVO_PROJETOS_AGENTES}: não tirei ${id}: ${e.message}`); }
    try { const variavel = variavelDoBot(id); if (Object.hasOwn(lerVariaveis(raiz), variavel)) definirVariavel(raiz, variavel, null); }
    catch { /* o agente já saiu; a linha que sobrar não é lida por nenhuma conta */ }
  }
  let aviso;
  if (comBot) {
    etapa('reiniciar');
    try { const r = await reiniciar(); if (Array.isArray(r) && r.some((x) => x?.subiu === false)) aviso = NAO_SUBIU; }
    catch { aviso = NAO_SUBIU; }
  }
  return { ...resposta, mexidos, ...(acao === 'apagar' ? { rotinasMovidas: movidas.size } : {}), ...(aviso && { aviso }) };
}

// Criou a partir de um modelo com rotina: deixa a proposta na fila (a mesma da conversa), ligada ao agente novo. Nada é criado
// sem o "sim" do dono. Modelo desconhecido ou sem rotina: nada. Falha ao propor não desfaz o agente.
export async function proporRotinaDoModelo({ raiz, pessoa, agente, modelo, agora = Date.now() }) {
  const m = typeof modelo === 'string' ? modeloPorId(modelo, undefined, idiomaDaPessoa(raiz, pessoa)) : null;
  if (!m?.rotina) return null;
  try { return (await proporCron(raiz, { pessoa, horario: cronDoModelo(m.rotina.quando), pedido: m.rotina.pedido, nome: m.rotina.pedido, agente, agora })).id; } catch (e) { console.warn(`modelo ${m.id}: não consegui propor a rotina de ${agente}: ${e.message}`); return null; }
}
