// Quanto resta das assinaturas de modelo do dono, para o cartão de limite no pé do trilho (limites-cartao.mjs).
// Claude: o uso que o Claude Code já grava por conta (ops/claude-code/limites.mjs), sem chamada nova.
// OpenCode Go: GET /zen/go/v1/usage com a chave do plano, lido aqui no servidor (a chave nunca vai ao navegador),
// com cache curto e timeout. Provedor sem leitura válida fica de fora: sem dado, o ícone some.
import { lerLimites as lerLimitesPadrao } from '../../ops/claude-code/limites.mjs';
import { lerContas as lerContasPadrao } from '../../ops/claude-code/contas.mjs';
import { join } from 'node:path';
import { gravarAtomico, lerJson } from '../../ops/comum/util.mjs';

// Qual conta do Claude o item do trilho mostra: escolha do dono no cartão, em estado/claude-code/limites-menu.json
// ({ "conta": "nome" }, fora do git). Sem escolha, ou com a conta escolhida já removida, vale a conta padrão.
const arquivoDoMenu = (raiz) => join(raiz, 'estado', 'claude-code', 'limites-menu.json');
export function lerContaDoMenu(raiz) { const c = lerJson(arquivoDoMenu(raiz))?.conta; return typeof c === 'string' ? c : null; }
export function gravarContaDoMenu(raiz, conta) { gravarAtomico(arquivoDoMenu(raiz), JSON.stringify({ conta }, null, 2) + '\n'); }

export const URL_USO_OPENCODE = 'https://opencode.ai/zen/go/v1/usage';
const CHAVE_OPENCODE = 'OPENCODE_API_KEY';

// Formato medido no código do console do OpenCode (rota zen/go/v1/usage):
// { usage: { rolling|weekly|monthly: { status: "ok"|"rate-limited", percent: 0-100 (usado), resetsAt: ISO } } }.
// O leitor é defensivo: aceita também usagePercent/usedPercent e resetInSec, ignora o resto e descarta a janela torta.
const JANELAS_OPENCODE = [['sessao', ['rolling', 'rolling5h', 'fiveHour', 'five_hour']], ['semana', ['weekly', 'week']], ['mes', ['monthly', 'month']]];
const numero = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);

function janelaOpencode(bruta, agora) {
  if (!bruta || typeof bruta !== 'object') return null;
  const pct = numero(bruta.percent ?? bruta.usagePercent ?? bruta.usedPercent);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  let renovaEm = NaN;
  if (typeof bruta.resetsAt === 'string') renovaEm = Date.parse(bruta.resetsAt);
  else if (Number.isFinite(bruta.resetsAt)) renovaEm = bruta.resetsAt < 1e12 ? bruta.resetsAt * 1000 : bruta.resetsAt;
  if (!Number.isFinite(renovaEm) && Number.isFinite(numero(bruta.resetInSec))) renovaEm = agora + numero(bruta.resetInSec) * 1000;
  const cheia = bruta.status === 'rate-limited' || pct >= 100;
  return { uso: cheia ? 1 : pct / 100, renovaEm: Number.isFinite(renovaEm) ? renovaEm : null };
}

// Corpo da resposta → janelas em ordem (sessão, semana, mês), só as válidas; null se nenhuma veio.
export function lerUsoOpencode(corpo, agora = Date.now()) {
  const usage = corpo && typeof corpo === 'object' ? (corpo.usage && typeof corpo.usage === 'object' ? corpo.usage : corpo) : null;
  if (!usage) return null;
  const janelas = [];
  for (const [id, nomes] of JANELAS_OPENCODE) {
    const nome = nomes.find((n) => Object.hasOwn(usage, n));
    const j = nome ? janelaOpencode(usage[nome], agora) : null;
    if (j) janelas.push({ id, ...j });
  }
  return janelas.length ? janelas : null;
}

// Uma conta do Claude Code → janelas do cartão. Janela cuja renovação já passou não tem medida que valha: sai com
// uso null e `vencida`, e o cartão pede uma leitura nova em vez de inventar "100%".
export function janelasDoClaude(registro, agora = Date.now()) {
  const j = registro?.janelas;
  if (!j || typeof j !== 'object') return null;
  const janelas = [];
  for (const [id, chave] of [['sessao', 'cincoHoras'], ['semana', 'seteDias']]) {
    const w = j[chave];
    if (!Number.isFinite(w?.uso) || w.uso < 0 || w.uso > 1 || !Number.isFinite(w?.renovaEm)) continue;
    janelas.push(w.renovaEm <= agora ? { id, uso: null, renovaEm: w.renovaEm, vencida: true } : { id, uso: w.uso, renovaEm: w.renovaEm });
  }
  return janelas.length ? janelas : null;
}

export function criarLimitesProvedores({ raiz, env = process.env, buscar = fetch, agora = () => Date.now(), lerLimites = lerLimitesPadrao, lerContas = lerContasPadrao, lerMenu = lerContaDoMenu, cacheMs = 3 * 60_000, minimoMs = 30_000, tempoMs = 10_000 } = {}) {
  let cache = null; // { quando, valor: { janelas, lidoEm } | null }
  let emVoo = null;

  async function lerOpencode() {
    const chave = env[CHAVE_OPENCODE]?.trim();
    if (!chave) return null;
    try {
      const r = await buscar(URL_USO_OPENCODE, { headers: { authorization: `Bearer ${chave}`, accept: 'application/json' }, signal: AbortSignal.timeout(tempoMs) });
      if (!r.ok) return null;
      const janelas = lerUsoOpencode(await r.json(), agora());
      return janelas ? { janelas, lidoEm: agora() } : null;
    } catch { return null; }
  }

  // Cache de 3 min; "atualizar" relê se a última leitura tem mais de 30 s. Falha também fica no cache, para não martelar.
  async function opencode(atualizar) {
    if (!env[CHAVE_OPENCODE]?.trim()) return null;
    const idade = cache ? agora() - cache.quando : Infinity;
    if (cache && idade < (atualizar ? minimoMs : cacheMs)) return cache.valor;
    emVoo ??= lerOpencode().then((valor) => { cache = { quando: agora(), valor }; return valor; }).finally(() => { emVoo = null; });
    return emVoo;
  }

  function claude() {
    let guardados, registro;
    try { guardados = lerLimites(raiz); registro = lerContas(raiz); } catch { return null; }
    const nomes = (Array.isArray(registro?.contas) ? registro.contas : []).map((c) => c?.nome).filter((n) => typeof n === 'string');
    const padrao = typeof registro?.padrao === 'string' ? registro.padrao : 'pessoal';
    // A conta padrão primeiro: é ela que o anel do trilho mostra.
    const ordem = [...new Set([padrao, ...nomes])].filter((n) => nomes.includes(n));
    // Conta registrada sem leitura entra vazia (o cartão lê ao abrir); sem nenhuma conta com dado, o Claude some.
    const contas = ordem.map((conta) => ({ conta, janelas: janelasDoClaude(guardados[conta], agora()) ?? [], lidoEm: Number.isFinite(guardados[conta]?.lidoEm) ? guardados[conta].lidoEm : null }));
    let menu = null; try { menu = lerMenu(raiz); } catch { /* sem escolha */ }
    if (!contas.some((c) => c.conta === menu)) menu = contas[0]?.conta ?? null;
    return contas.some((c) => c.janelas.length) ? { id: 'claude', nome: 'Claude', contas, padrao: nomes.includes(padrao) ? padrao : null, menu, atualizavel: true } : null;
  }

  // `claudeLigado`: o Claude Code está ligado nesta instalação (sem ele, o uso guardado é velho e não vale mostrar).
  async function ler({ atualizar = false, claudeLigado = true } = {}) {
    const oc = await opencode(atualizar);
    const provedores = [claudeLigado ? claude() : null, oc ? { id: 'opencode', nome: 'OpenCode Go', contas: [{ conta: null, ...oc }] } : null].filter(Boolean);
    return { provedores, agora: agora() };
  }

  return { ler };
}
