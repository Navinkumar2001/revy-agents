// Quem é dono de cada conta da Composio. Um app pode ter várias contas (vários Gmails, várias agendas); cada uma é
// "empresa" ("Da equipe" na tela: o dono usa e pode dar a pessoas da equipe pelos agentes) ou do dono ("Só minha": nunca
// sai dele, nem por agente). O colaborador só usa conta da equipe, dentro de um agente (contasDoColaborador).
// O arquivo (config/composio-contas.json) guarda só id, app, apelido e dona: nenhum segredo.
// Este módulo não importa composio.mjs nem composio-mcp.mjs: os dois dependem dele.
import { existsSync, readFileSync } from 'node:fs';
import { erro, gravarAtomico, ID_CONTA } from '../comum/util.mjs';
import { arquivoComposioContas } from '../comum/caminhos.mjs';
import { agentesDaPessoa, lerPessoas } from '../pessoas/pessoa.mjs';
import { lerIntegracoes } from './integracoes.mjs';

export const EMPRESA = 'empresa';
const PENDENTE_VALE_MS = 24 * 3600_000;
const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const norm = s => String(s ?? '').trim().toLowerCase();
export const idDaConta = a => a?.id ?? a?.account_id ?? a?.connected_account_id;
export { ID_CONTA };

const resultados = r => {
  const texto = r?.structuredContent ?? r?.content?.find(c => c.type === 'text')?.text;
  return (typeof texto === 'string' ? JSON.parse(texto) : texto)?.data?.results;
};

// Contas ativas dos apps pedidos: uma entrada por conta, com id, apelido (alias da Composio; vazio nas contas antigas)
// e e-mail quando a Composio devolve.
export async function listarAtivas(chamar, toolkits) {
  const r = await chamar('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: toolkits.map(name => ({ name, action: 'list' })) });
  if (r?.isError) throw new Error('Composio recusou a listagem');
  const achados = resultados(r);
  if (!achados || typeof achados !== 'object') throw new Error('Composio sem resultados');
  return Object.entries(achados).flatMap(([toolkit, v]) => {
    if (!toolkits.includes(toolkit)) return [];
    return (v?.accounts ?? []).filter(a => a?.status === 'active' && typeof idDaConta(a) === 'string').map(a => ({
      toolkit, id: idDaConta(a), alias: typeof a.alias === 'string' ? a.alias : '',
      conta: a.user_info?.email ?? (/@/.test(a.user_info?.summary ?? '') ? a.user_info.summary : ''),
    }));
  });
}

// ---- arquivo ----
// Arquivo ausente: as contas saem do integracoes.json, que já guardava os rótulos que o brain usava em `contas`.
const contasDoIntegracoes = raiz => Object.fromEntries((lerIntegracoes(raiz).composio?.contas ?? [])
  .filter(c => typeof c?.conta === 'string' && ID_CONTA.test(c.conta))
  .map(c => [c.conta, { toolkit: c.app, dona: EMPRESA, apelido: c.rotulo }]));

// Arquivo que existe mas não é um JSON com `contas` (edição à mão quebrada) NÃO vale como vazio: leitura que o tratasse assim
// passaria toda conta para "empresa" e gravaria por cima. Lança erro 500 e quem escreve não escreve.
function lerRegistro(arquivo) {
  let j;
  try { j = JSON.parse(readFileSync(arquivo, 'utf8')); } catch { j = null; }
  if (!objeto(j) || !objeto(j.contas)) throw erro(500, 'O registro de donas das contas (config/composio-contas.json) está ilegível. Corrija ou apague o arquivo; nada foi alterado.');
  return j;
}

export function lerDonas(raiz) {
  const arquivo = arquivoComposioContas(raiz);
  const j = existsSync(arquivo) ? lerRegistro(arquivo) : { contas: contasDoIntegracoes(raiz) };
  const contas = {};
  for (const [id, c] of Object.entries(objeto(j?.contas) ? j.contas : {})) {
    if (!ID_CONTA.test(id) || !objeto(c)) continue;
    contas[id] = { toolkit: typeof c.toolkit === 'string' ? c.toolkit : '', dona: typeof c.dona === 'string' && c.dona ? c.dona : null, apelido: typeof c.apelido === 'string' ? c.apelido : '' };
  }
  const pendentes = (Array.isArray(j?.pendentes) ? j.pendentes : []).filter(p => objeto(p) && typeof p.toolkit === 'string' && typeof p.apelido === 'string' && typeof p.dona === 'string' && Number.isFinite(p.em))
    .map(p => ({ toolkit: p.toolkit, apelido: p.apelido, dona: p.dona, em: p.em }));
  return { migrado: j?.migrado === true, contas, pendentes };
}
export function salvarDonas(raiz, d) {
  gravarAtomico(arquivoComposioContas(raiz), JSON.stringify(d, null, 2) + '\n');
  return d;
}

// ---- regra ----
// Conta nova sem registro: se o painel a registrou antes de abrir o link (pendente, casado pelo apelido), ganha aquela dona.
// Senão, antes da migração vira "empresa" (as que já estavam ligadas); depois, fica sem dona e ninguém a usa até um dono
// decidir. A migração só fecha com `completa` (a lista de TODOS os apps do catálogo): fechar com a lista de um app só
// deixava as contas dos outros apps sem dona (11 nov 2026). Devolve { d, mudou } sem tocar no disco.
export function reconciliar(antes, ativas, agora = Date.now(), completa = false) {
  const d = { migrado: antes.migrado, contas: { ...antes.contas }, pendentes: antes.pendentes.filter(p => agora - p.em < PENDENTE_VALE_MS) };
  let mudou = d.pendentes.length !== antes.pendentes.length;
  for (const a of ativas) {
    const reg = d.contas[a.id];
    if (!reg) {
      let dona = null;
      const i = d.pendentes.findIndex(p => p.toolkit === a.toolkit && norm(p.apelido) === norm(a.alias));
      if (i >= 0) { dona = d.pendentes[i].dona; d.pendentes.splice(i, 1); }
      else if (!d.migrado) dona = EMPRESA;
      d.contas[a.id] = { toolkit: a.toolkit, dona, apelido: a.alias || '' };
      mudou = true;
    } else if (reg.toolkit !== a.toolkit || (a.alias && reg.apelido !== a.alias)) {
      d.contas[a.id] = { ...reg, toolkit: a.toolkit, apelido: a.alias || reg.apelido };
      mudou = true;
    }
  }
  if (!d.migrado && completa) { d.migrado = true; mudou = true; }
  return { d, mudou };
}

// Nome para mostrar e para o agente escolher: o apelido; sem ele, o e-mail; sem e-mail, o id.
export const apelidoDe = (a, reg) => a.alias || reg?.apelido || a.conta || a.id;

const juntar = (ativas, d) => ativas.map(a => ({ ...a, apelido: apelidoDe(a, d.contas[a.id]), dona: d.contas[a.id]?.dona ?? null }));

// Lê o disco, concilia com as contas vivas, grava se mudou e devolve as contas com apelido e dona.
export function sincronizarContas({ raiz, ativas, agora = Date.now(), completa = false }) {
  const { d, mudou } = reconciliar(lerDonas(raiz), ativas, agora, completa);
  if (mudou) salvarDonas(raiz, d);
  return juntar(ativas, d);
}

// O registro em disco já migrado, sem rede: é o que o adaptador do agente e o panorama da voz usam para não esperar a
// Composio a cada conversa. Antes da migração devolve null (aí quem chama precisa consultar a Composio).
export function contasDoRegistro(raiz) {
  const d = lerDonas(raiz);
  if (!d.migrado) return null;
  return Object.entries(d.contas).map(([id, c]) => ({ toolkit: c.toolkit, id, alias: c.apelido, conta: '', apelido: c.apelido || c.toolkit || id, dona: c.dona }));
}

export const ehDono = (raiz, pessoa) => lerPessoas(raiz)[pessoa]?.dono === true;

// A conta que esta pessoa pode usar: da empresa, ou dela mesma. Quem não é dono não usa nenhuma.
export function podeUsar(conta, pessoa, dono) {
  return dono === true && !!conta.dona && (conta.dona === EMPRESA || conta.dona === pessoa);
}
export const soDaEmpresa = contas => contas.filter(c => c.dona === EMPRESA);

// Dois portões (decisão de 11 dez 2026): dentro de um agente, o colaborador usa a conta que está nas `contas` do agente E
// nas `contas` da ficha dele, e só se ela é da equipe. Ficha sem `contas` (de antes da regra): vale a união das contas dos
// agentes liberados a ele, só as da equipe, que é o que ele já alcançava. Lista vazia é nenhuma.
// `agentes` é o registro (lerAgentes); `donas`, id -> dona. Devolve os ids, em ordem.
export function contasDoColaborador(perfil, agentes, donas) {
  const base = Array.isArray(perfil?.contas) ? perfil.contas
    : agentesDaPessoa(perfil, agentes ?? {}).flatMap(a => (Array.isArray(agentes[a]?.contas) ? agentes[a].contas : []));
  return [...new Set(base)].filter(id => typeof id === 'string' && donas?.[id] === EMPRESA).sort();
}

// Contas que `pessoa` pode usar num app. Com `chamar` confere na Composio (e migra); sem ele usa só o registro em disco.
// É o ponto de entrada do adaptador MCP, da coleta e do panorama da voz.
export async function contasPermitidas(raiz, pessoa, toolkit, { chamar, agora, dono = ehDono(raiz, pessoa) } = {}) {
  if (!dono) return [];
  let lista;
  if (chamar) lista = sincronizarContas({ raiz, ativas: await listarAtivas(chamar, [toolkit]), agora });
  else {
    const d = lerDonas(raiz);
    lista = Object.entries(d.contas).filter(([, c]) => c.toolkit === toolkit).map(([id, c]) => ({ toolkit, id, alias: c.apelido, conta: '', apelido: c.apelido || id, dona: c.dona }));
  }
  return lista.filter(c => podeUsar(c, pessoa, dono));
}

// ---- edição pelo painel ----
export function validarApelido(texto) {
  const a = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if (!a || a.length > 40 || /[<>\u0000-\u001f]/.test(a)) throw Object.assign(new Error('Dê um apelido de até 40 letras, sem < ou >.'), { status: 400 });
  return a;
}
export function apelidoLivre(raiz, toolkit, apelido, exceto = '') {
  const d = lerDonas(raiz);
  const usado = Object.entries(d.contas).some(([id, c]) => id !== exceto && c.toolkit === toolkit && norm(c.apelido) === norm(apelido))
    || d.pendentes.some(p => p.toolkit === toolkit && norm(p.apelido) === norm(apelido));
  if (usado) throw Object.assign(new Error('Já existe uma conta com esse apelido neste app. Escolha outro.'), { status: 400 });
}

// Anota quem será a dona da conta que ainda vai nascer do link de login (casa pelo apelido, que vai como alias no `add`).
export function registrarPendente(raiz, { toolkit, apelido, dona, agora = Date.now() }) {
  const d = lerDonas(raiz);
  d.pendentes = d.pendentes.filter(p => !(p.toolkit === toolkit && norm(p.apelido) === norm(apelido)));
  d.pendentes.push({ toolkit, apelido, dona, em: agora });
  return salvarDonas(raiz, d);
}
export function desfazerPendente(raiz, { toolkit, apelido }) {
  const d = lerDonas(raiz);
  d.pendentes = d.pendentes.filter(p => !(p.toolkit === toolkit && norm(p.apelido) === norm(apelido)));
  return salvarDonas(raiz, d);
}
export function atualizarConta(raiz, id, mudancas) {
  const d = lerDonas(raiz);
  d.contas[id] = { toolkit: '', dona: null, apelido: '', ...d.contas[id], ...mudancas };
  return salvarDonas(raiz, d);
}
// Só as contas da empresa de um app: é o que a coleta de fatos e qualquer tarefa que grava na pasta compartilhada podem ler.
export async function contasDaEmpresa(raiz, toolkit, { chamar, agora } = {}) {
  const lista = chamar ? sincronizarContas({ raiz, ativas: await listarAtivas(chamar, [toolkit]), agora })
    : Object.entries(lerDonas(raiz).contas).filter(([, c]) => c.toolkit === toolkit).map(([id, c]) => ({ toolkit, id, alias: c.apelido, conta: '', apelido: c.apelido || id, dona: c.dona }));
  return soDaEmpresa(lista);
}
export function esquecerConta(raiz, id) {
  const d = lerDonas(raiz);
  delete d.contas[id];
  return salvarDonas(raiz, d);
}
