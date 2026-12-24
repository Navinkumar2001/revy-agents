// Apoio dos testes da página Projetos: o painel de verdade numa pasta temporária, com os projetos e agentes do mockup,
// e um Chrome só por arquivo. Nada aqui fala com banco, GitHub ou IA.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { propor, usarFila } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { criarServidor } from './server.mjs';

export const CHROME = encontrarChrome();
export const AGORA = Date.parse('2026-12-24T15:00:00Z');
let navegador;
export const fecharNavegador = async () => { await navegador?.close(); navegador = null; };

const ficha = (nome, personagem, extra = {}) => ({ nome, personagem, faz: 'Ajuda com o dia a dia.', instrucoes: 'Seja direto.', contas: [], ...extra });
const AGENTES = {
  desenvolvedor: ficha('Desenvolvedor', 'trabalho', { telegram: { usuario: 'dev_bot', id: 11 } }),
  prospeccao: ficha('Prospecção', 'prospeccao'),
  nutricionista: ficha('Nutricionista', 'carreira'),
  atendimento: ficha('Atendimento', 'atendimento', { whatsapp: true }),
  financas: ficha('Finanças', 'financas', { telegram: { usuario: 'fin_bot', id: 12 } }),
};
const ESCOLHIDOS = { prospeccao: ['revy', 'site-do-estudio', 'consultoria'], atendimento: ['site-do-estudio', 'office-timesheet'], financas: ['consultoria', 'revy'] };
const dia = (n) => new Date(AGORA + n * 86400000).toISOString().slice(0, 10);
// [slug, nome, ícone, cor, instruções, [pendência, dias], [fato], [arquivo, bytes]]
export const PROJETOS = [
  ['revy', 'Revy', 'revy', '#d6336c', 'Este é o projeto do produto: o painel, os agentes e o site.\n\nEscreva tudo em português simples, como quem explica para um amigo. O nome do produto é Revy Agents.\n\nAntes de mexer em uma tela, abra a página e veja como ela está hoje. Tela nova começa por um mockup, e só vira código depois do meu sim.\n\nPouca coisa na tela, tudo alinhado, cor só quando ela diz algo.\n\nTodo conserto precisa ser provado na página de verdade antes de avisar que está pronto.',
    [['Testar o instalador no Mac', -1], ['Gravar o vídeo da página inicial', 1], ['Escolher a foto do perfil no GitHub', 2], ['Trocar o servidor para o código novo', 12], ['Responder as primeiras dúvidas da comunidade', null]],
    ['O nome do produto é Revy Agents', 'A licença do código é MIT', 'Mudança de tela passa por mockup antes', 'O tema escuro é o padrão', 'Textos do site em português e inglês', 'Lançamento só depois do teste no Mac'],
    [['identidade-visual.pdf', 2500000], ['roteiro-do-lancamento.docx', 88000], ['perguntas-da-comunidade.xlsx', 42000], ['telas-aprovadas.png', 1100000], ['plano-de-testes.md', 12000], ['textos-do-site.md', 9000]]],
  ['site-do-estudio', 'Site do estúdio', 'globo', '#e4572e', 'Site de cinco páginas para um estúdio de design.\n\nO tom é calmo e direto.', [['Receber as fotos dos três últimos trabalhos', 0], ['Aprovar o texto da página Sobre', 1]], ['A cor principal é o terracota'], [['referencias.pdf', 6800000]]],
  ['company-brain', 'company-brain', 'rede', '#7c5cff', 'A memória da empresa em arquivos de texto.', [['Juntar as anotações repetidas de dezembro', 2]], ['Um assunto por arquivo'], [['como-organizar.md', 7000]]],
  ['consultoria', 'Consultoria', 'maleta', '#0f9f95', 'Propostas e entregas da consultoria.', [['Enviar a proposta revisada', 0], ['Marcar a reunião de janeiro', 1], ['Fechar o relatório do mês', 6]], ['Proposta sempre em uma página'], [['modelo-de-proposta.docx', 58000]]],
  ['faculdade', 'Faculdade', 'capelo', '#3b82f6', 'Trabalhos e provas do semestre.', [['Entregar o trabalho de redes', 17]], [], [['cronograma.pdf', 210000]]],
  ['office-timesheet', 'office-timesheet', 'hora', '#2da44e', 'App de controle de horas.', [], ['Fecha o mês no dia 25'], []],
  ['open-source', 'Open source', 'codigo', '#e8862e', 'Contribuições em projetos abertos.', [['Responder a revisão da última mudança', 1]], [], []],
  ['repositorios', 'Repositórios', 'github', '#3b3b3b', '', [], [], []],
];

// opcoes: agentes, pessoas, contas e projetos trocam o cenário; `memoria:false` desliga o módulo.
export async function subir(t, { largura = 1440, altura = 900, tema = 'dark', idioma, projetos = PROJETOS, memoria = true, pessoas = { ana: { dono: true, numero: '+5551999990000', telegram: { id: 7 } } }, entrar = 'ana', rota = '/projetos', toque = false, sandbox = null, preparar, pronto = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'projetos-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  for (const d of ['config', 'estado', 'Projects']) await mkdir(join(raiz, d), { recursive: true });
  await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa', modulos: { memoriaProjetos: memoria } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: AGENTES }));
  if (projetos === PROJETOS) await writeFile(join(raiz, 'config', 'projetos-agentes.json'), JSON.stringify(ESCOLHIDOS));
  await writeFile(join(raiz, 'Projects/_indice.md'), `# Projetos\n\n## Ativos\n\n${projetos.map(([s, n]) => `- [${n}](${s}/_indice.md)`).join('\n')}\n\n## Encerrados\n`);
  for (const [slug, nome, icone, cor, instrucoes, pend, fatos, arquivos] of projetos) {
    const p = join(raiz, 'Projects', slug);
    await mkdir(join(p, 'arquivos'), { recursive: true });
    await writeFile(join(p, 'projeto.json'), JSON.stringify({ nome, descricao: '', icone, cor, colaboradores: [], skills: [], fontes: [] }));
    await writeFile(join(p, 'INSTRUCOES.md'), instrucoes ? `${instrucoes}\n` : '');
    const linhas = [...pend.map(([x, n]) => `- ${dia(-3)} [${n == null ? 'pendência' : `pendência · até ${dia(n)}`}]: ${x}`), ...fatos.map((x, i) => `- ${dia(-4 - i)} [decisão]: ${x}`)];
    if (linhas.length) await writeFile(join(p, 'MEMORY.md'), `# ${nome}\n\n${linhas.join('\n')}\n`);
    for (const [a, b] of arquivos) await writeFile(join(p, 'arquivos', a), Buffer.alloc(b, 'a'));
  }
  await writeFile(join(raiz, 'MEMORY.md'), '# Casa\n\n- 2026-12-01 [regra]: Responda em português simples.\n- 2026-12-01 [regra]: Nunca apague nada sem perguntar.\n');
  definirSenha(raiz, entrar, 'senha-de-teste-123');
  usarFila(raiz, filaEmMemoria());
  if (memoria && projetos === PROJETOS) await propor(raiz, { pessoa: 'coleta', caminho: 'Projects/revy/MEMORY.md', texto: 'O instalador do Windows leva cerca de dois minutos', tipo: 'decisão', fonte: 'Desenvolvedor', alcanceTotal: true, agora: AGORA });
  await preparar?.(raiz);
  const conversas = {
    listar: async () => [], listarTodas: async () => [],
    doProjeto: async (_, slug) => (slug === 'revy' ? [['desenvolvedor', 'Botão de atualizar no app do Mac', 0], [null, 'O que falta para o lançamento?', -1], ['prospeccao', 'Dez estúdios para mostrar a Revy', -3], ['desenvolvedor', 'Sons ao enviar e receber', -4], [null, 'Resumo da semana', -5]].map(([agente, titulo, n], i) => ({ id: `c${i}`, agente, titulo, quando: new Date(AGORA + n * 86400000).toISOString() })) : []),
  };
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, agora: () => AGORA, sincronizar: async () => ({ status: 'ok' }), pausaSync: 0, conversas });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${s.address().port}`;
  const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: entrar, senha: 'senha-de-teste-123' }) });
  const [nome, valor] = e.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= await chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, reducedMotion: 'reduce', serviceWorkers: 'block', ...(toque && { isMobile: true, hasTouch: true }) });
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise((ok) => s.close(ok)); });
  await ctx.addCookies([{ name: nome, value: valor, url }, ...(idioma ? [{ name: 'painel_idioma', value: idioma, url }] : [])]);
  await ctx.addInitScript((tm) => { try { localStorage.setItem('revy-tema', tm); } catch {} }, tema);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(AGORA);
  const erros = [];
  p.on('pageerror', (x) => erros.push(x.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erros.push(m.text()); });
  const pedidos = [];
  p.on('request', (r) => { if (r.method() === 'POST') pedidos.push({ rota: new URL(r.url()).pathname, corpo: r.postDataJSON() }); });
  await p.goto(url + rota);
  if (pronto) await p.waitForFunction(() => [...document.querySelectorAll('.grade, .primeiro, .quadros')].some((x) => !x.closest('.esqueleto'))); // o esqueleto tem as mesmas classes
  return { p, raiz, url, ctx, erros, pedidos, semErros: () => assert.deepEqual(erros, []) };
}
