// Trace do turno: a janela que mostra, numa linha do tempo, cada chamada ao modelo e cada ferramenta de uma resposta.
// Aqui só o cálculo (sem `document`); trace-janela.mjs desenha. Os dados vêm dos eventos do motor (ops/agente/passos.mjs e
// ops/claude-code/fluxo.mjs) juntados em passos.mjs: cada passo com `ini` (ms depois do começo do turno) e `ms`, as chamadas
// ao modelo e o resumo. Número que o motor não mediu não aparece: nada aqui inventa tempo, token ou custo.
import { tx } from './idioma.mjs';
import { abreviado, decimal, dinheiro } from './numeros.mjs';
import { decisaoDoPasso } from './passos.mjs';
import { detalheVisivel, rotuloVisivel, tecnicoLigado } from './preferencias.mjs';

const MAX_MODELOS = 100;
const CAMPOS_USO = ['entrada', 'saida', 'cacheLido', 'cacheEscrito'];
const naoNeg = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);
const so = (o, campos) => Object.fromEntries(campos.map((c) => [c, naoNeg(o?.[c])]).filter(([, v]) => v !== undefined));

// ---- formatos (os números no idioma da tela, numeros.mjs) ----
// 420 ms, 8,9s, 36s, 2 min 5s, 1 h 3 min.
export function tempoCurto(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 950) return `${Math.max(1, Math.round(ms / 10) * 10)} ms`;
  const s = ms / 1000;
  if (s < 10) return `${decimal(s)}s`;
  if (s < 59.5) return `${Math.round(s)}s`;
  const total = Math.round(s), min = Math.floor(total / 60), seg = total % 60;
  if (min < 60) return seg ? tx`${min} min ${seg}s` : `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}
// 940, 55 mil, 158,1 mil, 1,2 mi.
export function milhares(n) {
  if (!Number.isFinite(n) || n < 0) return '';
  return abreviado(n, n < 1e5 ? 1 : 0);
}

// ---- gravar e ler ----
// Do estado ao vivo (passos.mjs) ao que vai no banco com a mensagem: as chamadas com `ini` relativo ao começo e o resumo.
// `espera`: do envio até o `inicio` do motor (o CLI do gateway ou o Claude subindo, o repo preparado), medida pela tela no
// turno mandado dela (conversa.js, acompanhar). Abaixo de ESPERA_MINIMA não entra: é só o caminho do pedido.
export const ESPERA_MINIMA = 1000;
const espera = (v) => { const ms = naoNeg(v); return ms !== undefined && ms >= ESPERA_MINIMA ? { espera: ms } : {}; };
export function traceParaGravar(estado) {
  const t0 = estado?.t0;
  const modelos = (Array.isArray(estado?.modelos) ? estado.modelos : [])
    .filter((m) => Number.isFinite(t0) && Number.isFinite(m?.desde) && Number.isFinite(m.ms))
    .slice(0, MAX_MODELOS)
    .map((m) => ({ ini: Math.max(0, Math.round(m.desde - t0)), ms: Math.round(m.ms), ...so(m, CAMPOS_USO), ...(typeof m.texto === 'string' && m.texto && { texto: m.texto.slice(0, 160) }) }));
  const resumo = estado?.resumo && typeof estado.resumo === 'object' ? so(estado.resumo, ['ms', 'chamadas', 'ferramentas', 'erros', ...CAMPOS_USO]) : null;
  if (!modelos.length && !(resumo && Object.keys(resumo).length)) return null;
  return { ...(modelos.length && { modelos }), ...(resumo && Object.keys(resumo).length && { resumo }), ...espera(estado?.espera) };
}
// O que veio do banco (ou de outra aba): só a forma conhecida passa.
export function traceValido(t) {
  if (!t || typeof t !== 'object') return null;
  const modelos = (Array.isArray(t.modelos) ? t.modelos : []).filter((m) => m && naoNeg(m.ini) !== undefined && naoNeg(m.ms) !== undefined).slice(0, MAX_MODELOS)
    .map((m) => ({ ini: naoNeg(m.ini), ms: naoNeg(m.ms), ...so(m, CAMPOS_USO), ...(typeof m.texto === 'string' && m.texto && { texto: m.texto.slice(0, 160) }) }));
  const resumo = t.resumo && typeof t.resumo === 'object' ? so(t.resumo, ['ms', 'chamadas', 'ferramentas', 'erros', ...CAMPOS_USO]) : {};
  if (!modelos.length && !Object.keys(resumo).length) return null;
  return { ...(modelos.length && { modelos }), ...(Object.keys(resumo).length && { resumo }), ...espera(t.espera) };
}

// ---- escala ----
// Marcas da régua: um passo redondo (1, 2, 5, 10, 15, 30 s, 1, 2, 5... min) que dá no máximo 5 intervalos.
const PASSOS_DA_REGUA = [100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 900_000, 1_800_000, 3_600_000];
export function marcas(total) {
  if (!Number.isFinite(total) || total <= 0) return [{ ms: 0, texto: '0s' }];
  const passo = PASSOS_DA_REGUA.find((p) => total / p <= 5) ?? Math.ceil(total / 5 / 3_600_000) * 3_600_000;
  const lista = [];
  for (let ms = 0; ms <= total + 1e-6; ms += passo) lista.push({ ms, texto: ms === 0 ? '0s' : ms < 1000 ? `${ms} ms` : tempoCurto(ms) });
  return lista;
}
// Onde a barra fica, em % da faixa: começo e largura (mínima, para um passo de 30 ms ainda ser visto), sem passar de 100.
export const LARGURA_MINIMA = 0.5;
export function posicao(ini, ms, total) {
  if (!(total > 0)) return { esq: 0, larg: LARGURA_MINIMA };
  const larg = Math.max(LARGURA_MINIMA, (Math.max(0, ms) / total) * 100);
  const esq = Math.min(Math.max(0, (Math.max(0, ini) / total) * 100), 100 - larg);
  return { esq: +esq.toFixed(3), larg: +larg.toFixed(3) };
}

// ---- montar ----
const daTool = (p) => p && !p.texto && !p.divisor && !p.comentario && !p.reinicio && typeof p.rotulo === 'string';
const ESPERA = /^Esperando\b/;
const tipoDe = (p) => (ESPERA.test(p.rotulo) ? 'espera' : 'ferramenta');

// `m`: a mensagem como o chat guarda ({ passos, trace, duracao, custo, aprovacoes }). O passo que o pedido de aprovação
// segurou (passos.mjs, decisaoDoPasso) vira uma espera com o que aconteceu ("esperando seu sim", "recusado") no detalhe, não erro. Devolve null quando não há o que desenhar (nenhuma
// ferramenta com tempo). `medido`: os inícios vieram do motor; sem eles os passos ficam em sequência, na ordem em que
// rodaram, e a janela diz isso. `comModelo`: o motor mediu as chamadas ao modelo. `tecnico`: com os detalhes técnicos desligados
// (o padrão) o nome cru da ferramenta não entra, nem na busca.
export function montarTrace(m, { tecnico = tecnicoLigado() } = {}) {
  const tools = (Array.isArray(m?.passos) ? m.passos : []).filter(daTool).filter((p) => naoNeg(p.ms) !== undefined);
  const trace = traceValido(m?.trace) ?? {};
  // Turno sem ferramenta (só o modelo respondeu) também abre, desde que a chamada tenha sido medida.
  if (!tools.length && !chamadasDoTrace(trace).length) return null;
  const medido = tools.every((p) => naoNeg(p.ini) !== undefined);
  // A espera até o motor começar abre a linha do tempo, e o resto anda para depois dela: a duração é a do relógio do cartão.
  const antes = medido ? trace.espera ?? 0 : 0;
  let fim = antes;
  const linhas = antes ? [{ id: 'espera', tipo: 'espera', rotulo: ROTULO_ESPERA, detalhe: DETALHE_ESPERA, ini: 0, ms: antes, ok: true }] : [];
  for (const [i, p] of tools.entries()) {
    const ini = medido ? antes + naoNeg(p.ini) : fim;
    const ms = naoNeg(p.ms);
    fim = medido ? Math.max(fim, ini + ms) : ini + ms;
    const decisao = decisaoDoPasso(p, m?.aprovacoes), detalhe = detalheVisivel(p, tecnico);
    linhas.push({ id: `p${i}`, tipo: decisao ? 'espera' : tipoDe(p), rotulo: rotuloVisivel(p.rotulo, tecnico), detalhe: decisao ? [decisao.texto, detalhe].filter(Boolean).join(' · ') : detalhe, ini, ms, ok: p.ok !== false || Boolean(decisao), ...(decisao && { sim: decisao.estado }), ...(typeof p.saida === 'string' && p.saida.trim() && { saida: p.saida }) });
  }
  const modelos = medido ? chamadasDoTrace(trace, tools.length) : [];
  for (const [i, x] of modelos.entries()) {
    linhas.push({ id: `m${i}`, tipo: 'modelo', rotulo: x.texto || ROTULO_MODELO, detalhe: detalheDaChamada(x), ini: antes + x.ini, ms: x.ms, ok: true });
    fim = Math.max(fim, antes + x.ini + x.ms);
  }
  // Ordem do tempo; empate fica na ordem em que chegaram (o modelo antes da tool que ele pediu).
  linhas.sort((a, b) => a.ini - b.ini || (a.tipo === 'modelo' ? -1 : 0) - (b.tipo === 'modelo' ? -1 : 0));
  const resumo = trace.resumo ?? {};
  // Com a espera medida, a duração é a do turno inteiro como a pessoa viu (a mesma do cartão); sem ela, a que o motor mediu.
  const duracaoDoTurno = !medido ? undefined : antes ? Math.max(naoNeg(m.duracao) ?? 0, antes + (resumo.ms ?? 0)) || undefined : resumo.ms ?? naoNeg(m.duracao);
  const total = Math.max(fim, duracaoDoTurno ?? 0) || 1;
  // O mais lento: só com dois ou mais passos, e com tempo de verdade.
  if (linhas.length > 1) {
    const lento = linhas.reduce((a, b) => (b.ms > a.ms ? b : a));
    if (lento.ms > 0) lento.lento = true;
  }
  for (const l of linhas) { l.tempo = tempoCurto(l.ms); Object.assign(l, posicao(l.ini, l.ms, total)); }
  return { medido, comModelo: modelos.length > 0, total, duracao: duracaoDoTurno ?? fim, linhas, marcas: marcas(total), numeros: numerosDo({ linhas, modelos, resumo, duracao: duracaoDoTurno ?? fim, custo: m.custo, medido }) };
}

// "15,2 mil de entrada (14,5 mil do cache), 148 de saída": só o que o motor mediu; nada medido, texto vazio.
export function tokensDaChamada(x) {
  const ent = entradaToda(x ?? {});
  return [ent !== undefined && tx`${milhares(ent)} de entrada${x.cacheLido ? tx` (${milhares(x.cacheLido)} do cache)` : ''}`, x?.saida !== undefined && tx`${milhares(x.saida)} de saída`].filter(Boolean).join(', ');
}

// Resposta sem ferramenta (um "oi"): o cartão lista as chamadas ao modelo como passos, para ter "Ver passos" e o Trace como
// qualquer outra resposta, de qualquer modelo e agente. Aceita as chamadas gravadas (trace.modelos) e as do turno ao vivo
// (passos.mjs: `desde`, e `ms` só quando acabou). Não vão para o banco: saem do trace na hora de desenhar.
export const ROTULO_MODELO = tx('Chamada ao modelo');
// A primeira linha do turno mandado pela tela, quando a espera foi medida (traceParaGravar).
export const ROTULO_ESPERA = tx('Preparando o agente');
const DETALHE_ESPERA = tx('do envio até o agente começar');
export function passosDoModelo(modelos) {
  return (Array.isArray(modelos) ? modelos : []).filter((x) => x && (naoNeg(x.ms) !== undefined || naoNeg(x.desde) !== undefined)).map((x) => {
    const ms = naoNeg(x.ms), detalhe = detalheDaChamada(x);
    return { rotulo: ROTULO_MODELO, modelo: true, ...(detalhe && { detalhe }), ...(ms !== undefined ? { ms, ok: true } : { desde: x.desde }) };
  });
}

// As chamadas do turno: as medidas e, sem nenhuma, a única que o resumo conta. O gateway às vezes não fecha a chamada (o
// OpenClaw 2026.9.6 dispara o agent_end antes do llm_output, e o plugin antigo perdia o fim): o resumo traz `ms` e
// `chamadas`, e com uma chamada e nenhuma ferramenta o turno é essa chamada. O tempo é o do turno inteiro, e o detalhe diz.
// Mais de uma chamada sem medida não se divide: fica sem.
export function chamadasDoTrace(trace, ferramentas = 0) {
  if (trace?.modelos?.length) return trace.modelos;
  const r = trace?.resumo, ms = naoNeg(r?.ms);
  if (ferramentas || !r || r.chamadas !== 1 || (r.ferramentas ?? 0) !== 0 || ms === undefined) return [];
  return [{ ini: 0, ms, ...so(r, CAMPOS_USO), doResumo: true }];
}
const detalheDaChamada = (x) => [tokensDaChamada(x), x.doResumo && tx('tempo do turno inteiro')].filter(Boolean).join(' · ');

// Tudo o que a chamada mandou ao modelo. `entrada` é só a parte nova, fora do cache (como no `usage` da Anthropic e do
// OpenClaw): com cache, ela fica em 2 tokens por chamada, e somada sozinha dava "Tokens 32" num turno de 1,1 mi.
const CAMPOS_ENTRADA = ['entrada', 'cacheLido', 'cacheEscrito'];
function entradaToda(o) {
  return CAMPOS_ENTRADA.some((k) => o[k] !== undefined) ? CAMPOS_ENTRADA.reduce((s, k) => s + (o[k] ?? 0), 0) : undefined;
}

// A faixa de números do topo. `curto`: o rótulo no celular, onde os números ficam em quatro colunas. Cada um só entra se foi medido; erros e ferramentas sempre (contados dos passos).
function numerosDo({ linhas, modelos, resumo, duracao, custo, medido }) {
  const soma = (k) => (resumo[k] !== undefined ? resumo[k] : modelos.some((x) => x[k] !== undefined) ? modelos.reduce((s, x) => s + (x[k] ?? 0), 0) : undefined);
  // Tokens: a entrada inteira (nova + lida do cache + gravada no cache) e a saída. A dica diz o que entrou.
  const cache = soma('cacheLido'), saida = soma('saida');
  const entrada = entradaToda({ entrada: soma('entrada'), cacheLido: cache, cacheEscrito: soma('cacheEscrito') });
  const tokens = entrada !== undefined || saida !== undefined ? (entrada ?? 0) + (saida ?? 0) : undefined;
  const dica = tx`${milhares(entrada ?? 0)} de entrada${cache ? tx` (${milhares(cache)} do cache)` : ''}${saida !== undefined ? tx` e ${milhares(saida)} de saída.` : tx('. A saída não foi medida.')}`;
  const chamadas = resumo.chamadas ?? (modelos.length || undefined);
  const tools = linhas.filter((l) => l.tipo !== 'modelo' && l.id !== 'espera');
  return [
    { chave: 'duracao', rotulo: medido ? tx('Duração') : tx('Soma dos passos'), valor: tempoCurto(duracao) },
    Number.isFinite(custo) && custo > 0 && { chave: 'custo', rotulo: tx('Custo'), valor: dinheiro(custo) },
    tokens !== undefined && { chave: 'tokens', rotulo: tx('Tokens'), valor: milhares(tokens), dica },
    cache !== undefined && { chave: 'cache', rotulo: tx('Entrada em cache'), curto: tx('Em cache'), valor: milhares(cache) },
    chamadas !== undefined && { chave: 'chamadas', rotulo: tx('Chamadas ao modelo'), curto: tx('Modelo'), valor: String(chamadas) },
    { chave: 'ferramentas', rotulo: tx('Chamadas de ferramenta'), curto: tx('Ferramentas'), valor: String(tools.length) },
    { chave: 'erros', rotulo: tx('Erros'), valor: String(tools.filter((l) => !l.ok).length), alerta: tools.some((l) => !l.ok) },
  ].filter(Boolean);
}

// Busca nos passos: sem acento e sem caixa, no rótulo e no detalhe. Termo vazio devolve todos.
const plano = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function filtrar(linhas, termo) {
  const t = plano(termo).trim();
  if (!t) return linhas;
  return linhas.filter((l) => plano(`${l.rotulo} ${l.detalhe}`).includes(t));
}

// Memória do turno: "Memória: 1 salva" / "Memória: 3 salvas".
export const rotuloDaMemoria = (n) => tx`Memória: ${n} ${n === 1 ? tx('salva') : tx('salvas')}`;
