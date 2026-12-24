// O painel de verdade com tarefas de mentira, para os testes de navegador do quadro por agente e do popup. As rotas /api/esteira são
// respondidas no navegador, e as que mudam a tarefa mudam a lista daqui (`estado.cards`), como o servidor faria.
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { criarServidor } from '../server.mjs';
import { etapasDoCard } from '../esteira.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../../ops/pessoas/senha.mjs';

export const AGORA = Date.parse('2026-12-23T15:00:00Z');
export const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ORIGEM = ID(900);
const ha = (min) => new Date(AGORA - min * 60000).toISOString();
export const tarefa = (numero, estado, extra = {}) => ({
  numero, titulo: `Tarefa ${numero}`, repo: 'loja/loja-web', projeto: null, modelo: 'claude-code', modeloNome: 'Claude Code', esforco: 'high', esforcos: ['low', 'medium', 'high'], podeTrocarEsforco: true,
  estado, etapa: 'dev', volta: 0, conta: 'pessoal', motivo: null, retomarEm: null, pr: null, conversa: ID(numero), atualizado: ha(5), agente: 'dev', origem: ORIGEM, lugar: numero, esperandoCard: null, parado: false,
  esperandoVoce: false, progresso: { pct: 40, corrigindo: false, frase: 'Escrevendo o código' }, modo: { nivel: 'normal', motivo: 'muda uma tela', por: 'grill' }, tempo: { tipo: 'faixa', min: 15, max: 30, cards: 9 },
  papeis: [], entregou: null, acao: null, podeParar: true, podeTrocarNivel: true, ...extra,
});
const pergunta = (id, perguntas) => ({ tipo: 'responder', pergunta: { id, perguntas } });
const uma = (question, opcoes, extra = {}) => ({ question, options: opcoes.map((o) => (typeof o === 'string' ? { label: o } : o)), ...extra });
export const TAREFAS = () => [
  tarefa(1, 'grill', { titulo: 'Entrar com o Google', etapa: 'grill', papeis: [{ id: 'pm' }], progresso: { pct: 5, corrigindo: false, frase: 'Lendo o código' }, tempo: { tipo: 'faixa', min: 60, max: 90, cards: 6 } }),
  tarefa(2, 'fazendo', { titulo: 'Frete por faixa de CEP', repo: 'loja/loja-api', papeis: [{ id: 'dev' }], progresso: { pct: 45, corrigindo: false, frase: 'Escrevendo o código, parte 3 de 4' } }),
  tarefa(3, 'fazendo', { titulo: 'Limitar tentativas de senha', repo: 'loja/loja-api', etapa: 'review', papeis: [{ id: 'reviewer' }, { id: 'seguranca' }], progresso: { pct: 75, corrigindo: false, frase: 'Revisando o código e a segurança' }, tempo: { tipo: 'faixa', min: 10, max: 20, cards: 6 }, modo: { nivel: 'cuidadosa', motivo: 'mexe em senha', por: 'grill' } }),
  tarefa(4, 'grill', { titulo: 'Filtro por tamanho na busca', etapa: 'design', papeis: [{ id: 'designer' }], esperandoVoce: true, tempo: null, acao: pergunta('q4', [uma('Tamanho sem estoque aparece apagado ou some da lista?', ['Apagado', 'Some'])]), progresso: { pct: 20, corrigindo: false, frase: 'Esperando a sua resposta' } }),
  tarefa(5, 'spec-para-aprovar', { titulo: 'Guardar o carrinho de quem não entrou', etapa: 'aprovacao', papeis: [{ id: 'pm' }], esperandoVoce: true, acao: { tipo: 'aprovar' }, progresso: { pct: 25, corrigindo: false, frase: 'Plano para aprovar' }, tempo: { tipo: 'faixa', min: 90, max: 180, cards: 4 } }),
  tarefa(6, 'na-fila', { titulo: 'Cupom no carrinho', etapa: 'grill', tempo: null, progresso: { pct: 0, corrigindo: false, frase: 'Na fila' }, esperandoCard: 5, modo: null }),
  tarefa(7, 'na-fila', { titulo: 'Aviso de estoque baixo', etapa: 'grill', tempo: null, progresso: { pct: 0, corrigindo: false, frase: 'Na fila' }, modo: null }),
  tarefa(8, 'feito', { titulo: 'Fotos maiores no produto', etapa: 'pr', pr: 'https://github.com/loja/loja-web/pull/41', atualizado: ha(120), podeParar: false, podeTrocarNivel: false, podeTrocarEsforco: false, tempo: null, progresso: { pct: 100, corrigindo: false, frase: 'Pronta' } }),
];
export const PLANO = '# Guardar o carrinho\n\n## Critérios de aceite\n1. O carrinho volta por 30 dias.\n   Como verificar: feche e abra o navegador.\n2. <img src=x onerror="window.furou=1"> não vira imagem.\n\n## Entregas\n1. Guardar no navegador (Critérios: 1) (Área: carrinho)\n2. Juntar ao entrar (Critérios: 2) (Área: login)\n';
const TEMPOS = Object.entries({ grill: 6, produto: 5, design: 9, dev: 34, review: 4 }).map(([etapa, min]) => ({ etapa, ms: min * 60000, entrada: 1, cacheLido: 0, cacheEscrito: 0, saida: 1 }));
export const TODAS = { etapas: { grill: true, produto: true, design: true, dev: true, qa: true, review: true, seguranca: true } };
// O que /api/esteira/card manda além do cartão.
// As contas do menu "Trocar a conta": uma cheia e uma livre.
export const CONTAS = [
  { nome: 'pessoal', estado: 'logado', limites: { lidoEm: AGORA, janelas: { cincoHoras: { uso: 1, renovaEm: AGORA + 3 * 3600000 }, seteDias: { uso: 0.62, renovaEm: AGORA + 4 * 86400000 } } } },
  { nome: 'trabalho', estado: 'logado', limites: { lidoEm: AGORA, janelas: { cincoHoras: { uso: 0.12, renovaEm: AGORA + 3600000 }, seteDias: { uso: 0.3, renovaEm: AGORA + 2 * 86400000 } } } },
];
export function detalhe(c, extra = {}) {
  const etapas = etapasDoCard({ tela: [4, 5].includes(c.numero), nivel: c.modo?.nivel ?? 'normal', ...c }, TODAS, TEMPOS).map((e) => (e.estado === 'feita' ? e : { etapa: e.etapa, estado: e.estado }));
  const aprovar = c.estado === 'spec-para-aprovar', comPlano = aprovar || etapas.some((e) => e.etapa === 'produto' && e.estado === 'feita'), comTela = comPlano && etapas.some((e) => e.etapa === 'design' && e.estado !== 'pulada');
  return {
    card: { ...c, respondendo: false }, etapas,
    arquivos: { decisoes: comPlano ? '- O carrinho vale por 30 dias\n- Ao entrar, os dois carrinhos se juntam\n<!-- esteira {"tipo":"feature"} -->\n' : '', spec: comPlano ? PLANO : '', qa: '', review: '', seguranca: '', ...(comTela && { design: true, designVersao: 1 }) },
    plano: aprovar ? { versao: 'v1', spec: PLANO, decisoes: '- O carrinho vale por 30 dias\n', anexos: [{ nome: 'carrinho.png', tamanho: 48213 }], comentariosNaTela: [] } : null, voltas: 5,
    criterios: [], achados: [], achadosSeguranca: [], prints: [], discordancias: [], avisos: [], andamento: [], fase: null, comentarios: [], podeParar: c.podeParar, respostas: 0, nivel: c.modo?.nivel ?? null, podeTrocarNivel: c.podeTrocarNivel,
    entregas: comPlano ? { total: 2, feitas: 1, itens: [{ numero: 1, titulo: 'Guardar no navegador', criterios: [1], estado: aprovar ? 'falta' : 'feita', commit: aprovar ? null : '7be0d15aa' }, { numero: 2, titulo: 'Juntar ao entrar', criterios: [2], estado: aprovar ? 'falta' : 'fazendo', commit: null }] } : null,
    gasto: c.estado === 'na-fila' ? null : { entrada: 120000, cacheLido: 1700000, cacheEscrito: 60000, saida: 30000, ms: 49 * 60000 }, gastoPorEtapa: {}, podeRetomar: c.estado === 'travou', perguntaAberta: null, podeMandarNaMain: c.estado === 'pr-pronta', esperaAoVivo: null, ...extra,
  };
}

export async function subir(t, { chat = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'quadro-ag-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { desenvolvedor: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const agente = (nome, esteira) => ({ nome, personagem: 'trabalho', faz: 'Do pedido à PR', instrucoes: '', modelo: 'claude', contas: [], criadoEm: '2026-12-03T00:00:00Z', esteira });
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { dev: agente('Desenvolvedor', { chat, freios: { voltas: 5 } }), antigo: agente('Sem o chat', { freios: { voltas: 5 } }) } }));
  const s = criarServidor({ raiz, senha: 'x', agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, banco: { consultar: async () => ({ rows: [] }) }, esteira: {} });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  return { url, cookie: e.headers.get('set-cookie').split(';')[0] };
}
/**
 * Abre a página. `cards`: a lista; `detalhes`: { numero: extra } do card aberto; `recusar`: { rota: { status, erro } }. Devolve a página e
 * `estado`, com `cards`, `detalhes`, `recusar`, `posts` ([rota, corpo]), `rede` (false: tudo falha) e `erros` da página.
 */
export async function abrirQuadro(t, navegador, { largura = 1635, altura = 860, cards = TAREFAS(), detalhes = {}, arquivos = null, tema = 'dark', idioma = 'pt', caminho = '/quadro?agente=dev', movimento = 'reduce', esperar = true, espera = 0, toque = false } = {}) {
  const srv = await subir(t), ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, locale: idioma === 'en' ? 'en-US' : 'pt-BR', reducedMotion: movimento, serviceWorkers: 'block', hasTouch: toque });
  t.after(() => ctx.close());
  const [nome, valor] = srv.cookie.split('=');
  await ctx.addCookies([{ name: nome, value: valor, url: srv.url }, ...(idioma === 'en' ? [{ name: 'painel_idioma', value: 'en', url: srv.url }] : [])]);
  await ctx.addInitScript((v) => { try { localStorage.setItem('revy-tema', v); } catch { /* página sem origem */ } }, tema);
  const p = await ctx.newPage(), estado = { cards, detalhes, arquivos, recusar: {}, posts: [], rede: true, erros: [], leituras: [], vps: { conversas: [], rotinas: [] }, espera };
  p.on('pageerror', (e) => estado.erros.push(e.message)); p.on('console', (m) => { if (/Content Security|Refused/.test(m.text())) estado.erros.push(m.text()); });
  const json = (rota, corpo, status = 200) => rota.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
  await p.route('**/api/esteira/**', async (rota) => {
    const u = new URL(rota.request().url()), qual = u.pathname.slice('/api/esteira/'.length), n = Number(u.searchParams.get('numero')), achar = (x) => estado.cards.find((c) => c.numero === x);
    if (!estado.rede) return rota.abort();
    if (estado.espera) await new Promise((ok) => setTimeout(ok, estado.espera));
    if (rota.request().method() === 'POST') {
      const corpo = rota.request().postDataJSON(); estado.posts.push([qual, corpo]);
      const nao = estado.recusar[qual]; if (nao) return json(rota, { erro: nao.erro }, nao.status);
      const c = achar(corpo.numero);
      if (qual === 'ordem') { const fila = estado.cards.filter((x) => x.estado === 'na-fila' && x !== c).sort((a, b) => a.lugar - b.lugar), i = corpo.lugar === 'primeira' ? 0 : corpo.lugar === 'ultima' ? fila.length : fila.findIndex((x) => x.numero === corpo.lugar.antesDe); fila.splice(i, 0, c); fila.forEach((x, k) => { x.lugar = k + 1; }); }
      if (qual === 'aprovar') Object.assign(c, { estado: 'fazendo', etapa: 'dev', acao: null, esperandoVoce: false, papeis: [{ id: 'dev' }], progresso: { pct: 30, corrigindo: false, frase: 'Escrevendo o código' } });
      if (qual === 'responder') Object.assign(c, { acao: null, esperandoVoce: false, progresso: { ...c.progresso, frase: 'Desenhando a tela' } });
      if (qual === 'conta') Object.assign(c, { conta: corpo.conta, contaParada: null, retomarEm: null, motivo: null, estado: 'fazendo', progresso: { pct: 30, corrigindo: false, frase: 'Escrevendo o código' } });
      return json(rota, { card: c });
    }
    estado.leituras.push(qual);
    if (qual === 'contas') return json(rota, { atual: achar(n)?.conta ?? 'pessoal', contas: CONTAS });
    if (qual === 'cards') return json(rota, { cards: estado.cards });
    if (qual === 'vps') return json(rota, estado.vps);
    if (qual === 'arquivos') return json(rota, { arquivos: estado.arquivos });
    if (qual === 'design') return rota.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:#fff;font:40px sans-serif;padding:60px">Seu carrinho ficou guardado</body>' });
    if (qual === 'card' && n) return achar(n) ? json(rota, detalhe(achar(n), estado.detalhes[n])) : json(rota, { erro: 'Card não encontrado.' }, 404);
    return json(rota, {}, 404);
  });
  await p.clock.setFixedTime(new Date(AGORA));
  await p.goto(srv.url + caminho);
  if (esperar) await p.locator('#qa:not([aria-busy])').waitFor();
  return { p, estado, ctx, ...srv };
}
export const navegar = (executablePath) => chromium.launch({ executablePath, headless: true });
