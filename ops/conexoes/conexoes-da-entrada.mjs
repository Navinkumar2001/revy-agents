// A regra única: que conexões cada entrada (pessoa + agente, a Revy inclusive) recebe. A config do OpenClaw, o adaptador
// da Composio e o Claude Code saem daqui. Só concede: quem confere se a peça existe (token do navegador, TS_MCP_URL,
// a Composio ligada) é quem chama.
//
// - Pessoa fora do registro, agente fora do registro, ou agente que não é a Revy e não está em agentesDaPessoa: VAZIO.
// - Lista do agente: a Revy com `contas === "todas"` é o universo, todas as contas de `donas`, os logins diretos e as
//   especiais (navegador, timesheet), menos `semContas` da Revy (só tira, nunca acrescenta); senão, o array `contas` (só strings). Outro agente com "todas" (só à mão:
//   o painel grava lista) não recebe nada.
// - WhatsApp pessoal (SO_MARCADAS): "todas" não inclui; na Revy só vale se estiver em `maisContas`, e só para o dono, com a
//   conta dele mesmo. Colaborador nunca recebe, mesmo com o agente marcado.
// - Dono: composio = lista ∩ contas de `donas` que ele pode usar (podeUsar: da equipe ou dele; conta sem dona, nunca);
//   diretas = lista ∩ logins diretos; navegador/timesheet = a lista tem o nome.
// - Colaborador: composio = lista ∩ contasDoColaborador (agente E ficha E da equipe); diretas = []; navegador =
//   false; timesheet = a lista tem "timesheet".
// - A Revy de quem não é dono não recebe conexão nenhuma (decisão do dono, 11 dez 2026): colaborador só usa conta dentro
//   de um agente.
// - Registro de donas não migrado e vazio (instalação com modulos.pessoas desligado, ou ainda sem migrar e sem
//   composio.contas): a Revy do dono continua com a Composio de hoje. `composio` fica vazio e `composioAoVivo` vai true;
//   quem chama monta o adaptador e ele lista as contas ao vivo (ou usa a conta única), como antes.
// - Agente que não vê todos os projetos: sem as contas do GitHub, se o brain tem remoto lá (o repositório tem todos).
import { REVY, CONTAS_ESPECIAIS, SO_MARCADAS, lerAgentes } from '../agente/agentes.mjs';
import { agentesDaPessoa, donoDe, lerPessoas } from '../pessoas/pessoa.mjs';
import { contasDoColaborador, lerDonas, podeUsar } from './composio-donas.mjs';
import { ehEscritaComposio, lerIntegracoesAtivas } from './integracoes.mjs';
import { brainNoGithub } from '../empresa/git-sync.mjs';
import { ehRestrito, haRegra } from '../empresa/projetos-do-agente.mjs';

export const VAZIO = Object.freeze({ composio: Object.freeze([]), diretas: Object.freeze([]), navegador: false, timesheet: false, whatsapp: false, composioAoVivo: false });

// `quem`: o agente, ou a corrente do pedido passado adiante (quem espera a resposta também conta).
export const SEM_GITHUB = 'Quem pediu não vê todos os projetos, e o repositório do brain no GitHub tem todos: o GitHub fica desligado aqui.';
export const semGithub = (raiz, quem) => haRegra(raiz) && ehRestrito(raiz, quem) && brainNoGithub(raiz);

// O que a Composio já cobre: `diretas[nome]` são os ids do app de mesmo nome de cada login direto, só dos nomes que têm algum. Troca feita na leitura, sem mexer no arquivo.
// A Composio só substitui um login direto quando a lista ativa dela tem ao menos uma tool de ESCRITA
// do app (`comEscrita`: Set de toolkits, de toolkitsComEscrita); sem isso o dono perderia a escrita. Sem `comEscrita`, nada troca.
// Só contam as contas que o dono da instalação (`dono`, o nome) pode usar: da equipe ou dele. "Só minha" de outra pessoa não troca nada.
export function substituidas(donas, diretas, dono, comEscrita = new Set()) {
  const ids = t => comEscrita?.has?.(t) ? Object.keys(donas).filter(id => donas[id]?.toolkit === t && podeUsar(donas[id], dono, true)) : [];
  return { diretas: Object.fromEntries([...diretas].map(n => [n, ids(n)]).filter(([, v]) => v.length)) };
}

// Os logins diretos que a Composio ainda não cobre.
export const diretasVivas = (diretas, donas, dono, comEscrita) => { const s = substituidas(donas, diretas, dono, comEscrita).diretas; return [...diretas].filter(n => !Object.hasOwn(s, n)); };

// A Revy ("todas") é o universo menos `semContas` (o que o dono desmarcou); conta nova entra marcada, sem escrita em arquivo.
// O universo já sai sem as diretas trocadas: no lugar entram os ids da Composio, que seguem as próprias entradas.
const listaDoAgente = (todas, agente, donas, diretas, troca, dono, comEscrita) => todas
  ? [...[...Object.keys(donas), ...diretasVivas(diretas, donas, dono, comEscrita), ...CONTAS_ESPECIAIS].filter(c => !SO_MARCADAS.includes(c) && !(Array.isArray(agente.semContas) ? agente.semContas : []).includes(c)),
    ...SO_MARCADAS.filter(c => Array.isArray(agente.maisContas) && agente.maisContas.includes(c))]
  : (Array.isArray(agente.contas) ? agente.contas : []).filter(c => typeof c === 'string');

// `donas`: lerDonas(raiz).contas (id -> { toolkit, dona, apelido }). `diretas`: nomes das integrações login "oauth" ativas.
// `fechaGithub(a)`: este agente fica sem o GitHub? `migrado`: lerDonas(raiz).migrado; sem ele, o registro vale como migrado (vazio é nenhuma conta).
export function conexoesDaEntrada({ pessoas, agentes, donas, diretas, migrado = true, comEscrita, fechaGithub = () => false, p, a }) {
  const perfil = Object.hasOwn(pessoas, p) ? pessoas[p] : undefined;
  const agente = Object.hasOwn(agentes, a) ? agentes[a] : undefined;
  if (!perfil || !agente) return VAZIO;
  if (a !== REVY && !agentesDaPessoa(perfil, agentes).includes(a)) return VAZIO;
  const dono = perfil.dono === true;
  if (a === REVY && !dono) return VAZIO; // Revy de colaborador: nenhuma conexão (decisão do dono, 11 dez 2026)
  const todas = a === REVY && agente.contas === 'todas';
  const donoNome = donoDe(pessoas);
  const troca = substituidas(donas, diretas, donoNome, comEscrita);
  const lista = new Set(listaDoAgente(todas, agente, donas, diretas, troca, donoNome, comEscrita));
  // A troca vem antes dos portões: quem tinha o login direto recebe os ids da Composio, que ainda passam por podeUsar e pela ficha.
  for (const [nome, ids] of Object.entries(troca.diretas)) if (lista.delete(nome)) ids.forEach(id => lista.add(id));
  const tem = nome => lista.has(nome);
  const fechado = donas => fechaGithub(a) ? id => donas[id]?.toolkit === 'github' || id === 'github' : () => false, github = fechado(donas);
  const naLista = ids => ids.filter(id => tem(id) && !github(id)).sort();
  if (dono) return {
    composio: naLista(Object.keys(donas).filter(id => podeUsar(donas[id], p, true))),
    diretas: naLista(diretasVivas(diretas, donas, donoNome, comEscrita)),
    navegador: tem('navegador'), timesheet: tem('timesheet'), whatsapp: tem('whatsapp') && p === donoNome,
    composioAoVivo: todas && migrado === false && Object.keys(donas).length === 0,
  };
  const donaPorId = Object.fromEntries(Object.entries(donas).map(([id, c]) => [id, c.dona]));
  return {
    composio: naLista(contasDoColaborador(perfil, agentes, donaPorId)),
    diretas: [], navegador: false, timesheet: tem('timesheet'), whatsapp: false, composioAoVivo: false,
  };
}

// Os toolkits da Composio (integrações já validadas, com catálogo) que têm ao menos uma tool de escrita ativa.
export const toolkitsComEscrita = ativas => new Set(Object.entries(ativas?.composio?.toolkits ?? {}).filter(([k, tools]) => Array.isArray(tools) && tools.some(t => ehEscritaComposio(t, k))).map(([k]) => k));

// Tudo o que conexoesDaEntrada precisa, do disco. Arquivo ilegível lança (cada leitor já lança o seu).
export function lerConexoes(raiz) {
  const { migrado, contas: donas } = lerDonas(raiz);
  const ativas = lerIntegracoesAtivas(raiz); // com o catálogo: é a lista que o adaptador de fato serve
  const diretas = Object.entries(ativas).filter(([, i]) => i.login === 'oauth').map(([n]) => n);
  return { pessoas: lerPessoas(raiz), agentes: lerAgentes(raiz), donas, diretas, migrado, comEscrita: toolkitsComEscrita(ativas), fechaGithub: a => semGithub(raiz, a) };
}
