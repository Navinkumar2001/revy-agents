// A tela Configurar com um agente inventado, para os testes de medida: as páginas saem do servidor de verdade e as leituras da API
// daqui, com nomes, contas e estados que a pasta temporária não teria.
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { arquivoAgentes, relativo } from '../../ops/comum/caminhos.mjs';
import { PERSONAGENS } from '../../ops/agente/agentes.mjs';
import { seletoresDosTipos } from '../../ops/agente/modelo.mjs';
import { ESTEIRA_PADRAO } from '../../ops/esteira/config.mjs';
import { PROSPECCAO_PADRAO } from '../../ops/prospeccao/config.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';

export const CHROME = encontrarChrome();
const conta = (toolkit, apelido, endereco) => ({ id: `${toolkit}_${apelido.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')}`, toolkit, apelido, endereco, marca: ['gmail', 'googlecalendar', 'googledrive', 'googlesheets', 'notion', 'instagram', 'outlook', 'github', 'slack'].includes(toolkit) ? `/marcas/composio/${toolkit}.svg` : null });
export const CONTAS = [
  conta('gmail', 'Pessoal', 'ana@example.com'), conta('gmail', 'Trabalho', 'ana@northwind.example'), conta('gmail', 'Estúdio', 'oi@anastudio.example'), conta('googlecalendar', 'Pessoal', 'ana@example.com'), conta('googlecalendar', 'Trabalho', 'ana@northwind.example'),
  conta('outlook', 'Trabalho', 'ana.reis@outlook.example'), conta('github', 'Estúdio', 'ana-studio'), conta('googledrive', 'Pessoal', 'ana@example.com'), conta('notion', 'Espaço do estúdio'), conta('instagram', 'Estúdio', '@anastudio.example'),
];
const MAIS = [conta('googlesheets', 'Caixa 2026'), conta('slack', 'Northwind', 'northwind.slack.example'), conta('microsoft_teams', 'Northwind'), { id: 'navegador', toolkit: 'navegador', apelido: '', marca: null }];
const todasMenos = (...fora) => CONTAS.filter((c) => !fora.includes(c.id));
const comum = { papel: '', grupo: '', aprende: true, terminal: false, contas: [], sempre: [], quem: [{ pessoa: 'ana', nome: 'Ana', canais: ['telegram'] }], tipo: 'comum' };
export const AGENTES = {
  revy: { ...comum, id: 'revy', revy: true, nome: 'Revy', personagem: 'revy', faz: 'Seu agente do dia a dia: lembretes, anotações e qualquer pedido.', instrucoes: 'Responda curto e comece pela resposta.\n\nToda manhã, olhe minha agenda e os e-mails não lidos e diga as três coisas que importam.\n\nSe um cliente escrever, prepare a resposta no meu tom: simpático, direto, sem exclamação.', contas: todasMenos('instagram_estudio'),
    sempre: [{ acao: 'composio__googlecalendar_create_event@ca_2', frase: 'criar um evento na Google Agenda (Trabalho)' }, { acao: 'composio__notion_update_page@ca_9', frase: 'atualizar no Notion (Espaço do estúdio)' }] },
  financas: { ...comum, id: 'financas', nome: 'Finanças', personagem: 'financas', papel: 'Contador', grupo: 'Estúdio', faz: 'Acompanha notas e contas e fecha o mês comigo.', instrucoes: 'Confira as notas que chegam todo dia e lance na planilha "Caixa 2026".\n\nDois dias antes de uma conta vencer, me lembre com o valor e o link.\n\nNunca arredonde valores.',
    contas: [CONTAS[2], CONTAS[7], { id: 'googlesheets_velha', toolkit: 'googlesheets', apelido: 'Caixa 2025' }], sempre: [{ acao: 'composio__googledrive_create_file@ca_8', frase: 'criar um arquivo no Google Drive (Pessoal)' }] },
  desenvolvedor: { ...comum, id: 'desenvolvedor', terminal: true, tipo: 'desenvolvedor', nome: 'Desenvolvedor', personagem: 'trabalho', faz: 'Leva um pedido de código até a PR.', instrucoes: 'Trabalhe por cards.\nSó pergunte com botões de resposta.', contas: [CONTAS[6]], esteira: { etapas: { ...ESTEIRA_PADRAO?.etapas } } },
  vendas: { ...comum, id: 'vendas', tipo: 'prospeccao', nome: 'Prospecção', personagem: 'prospeccao', faz: 'Acha negócios no Google Maps, monta a fila e prepara a abordagem.', instrucoes: '', prospeccao: structuredClone(PROSPECCAO_PADRAO) },
  conteudo: { ...comum, id: 'conteudo', nome: 'Conteúdo', personagem: 'divulgacao', grupo: 'Estúdio', faz: 'Escreve os posts.', instrucoes: '' },
};
// Tudo comprido de uma vez: nome, papel, grupo, contas, serviços e modelo no limite que o servidor aceita.
const LONGO = 'Atendimento ao Cliente do Estúdio Norte';
export const COMPRIDO = { ...AGENTES.financas, id: 'comprido', terminal: true, nome: LONGO, papel: 'Coordenadora Geral A', grupo: 'Relacionamento com clientes A', faz: 'Responde quem escreve, organiza os pedidos por prioridade, avisa a equipe do que está atrasado e fecha cada conversa com um resumo.',
  contas: [{ ...CONTAS[0], apelido: 'Caixa compartilhada do atendimento da matriz', endereco: 'atendimento.compartilhado.matriz@northwind-studio.example' }, ...CONTAS.slice(1), ...MAIS],
  sempre: ['gmail_send_email', 'googlecalendar_create_event', 'notion_update_page', 'slack_send_message', 'googledrive_create_file'].map((a) => ({ acao: `composio__${a}@ca_1`, frase: 'mandar um e-mail pelo Gmail com o resumo da semana (Caixa compartilhada do atendimento da matriz)' })) };
export const SENHA = 'senha-de-teste-123';
const NOMES = ['revy', 'financas', 'desenvolvedor', 'vendas', 'conteudo'];

let navegador;
export const fecharNavegador = async () => { await (await navegador)?.close(); navegador = undefined; };
// `api(caminho, corpo, padrao)` pode trocar uma resposta: devolve { status, json } ou undefined para a de sempre.
export async function montarTela(t, { api = () => undefined, idioma = 'pt', tema = 'dark', quem = 'ana' } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'configurar-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado', 'marcas', 'composio'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true, desenvolvedor: true, prospeccao: true } }));
  const gente = (bia) => writeFile(join(raiz, relativo.pessoas), JSON.stringify({ ana: { dono: true }, bia: { agentes: ['financas'], ...bia } }));
  await gente({ dono: true }); // só dono entra com senha: a Bia entra e depois deixa de ser
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: '', instrucoes: '', contas: [] } } }));
  definirSenha(raiz, quem, SENHA);
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar: async () => ({ json: async () => ({}) }) });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: quem, senha: 'senha-de-teste-123' }) });
  await gente({});
  const [nome, valor] = entrada.headers.get('set-cookie').split(';')[0].split('=');
  navegador ??= chromium.launch({ executablePath: CHROME, headless: true });
  const ctx = await (await navegador).newContext({ viewport: { width: 1440, height: 900 } });
  t.after(async () => { await ctx.close(); s.closeAllConnections(); await new Promise((r) => s.close(r)); });
  const biscoitos = (lingua) => ctx.addCookies([{ name: nome, value: valor, url }, { name: 'painel_idioma', value: lingua, url }]);
  await biscoitos(idioma);
  await ctx.addInitScript((x) => { if (!localStorage.getItem('revy-tema')) localStorage.setItem('revy-tema', x); }, tema);
  const seletores = seletoresDosTipos({ env: { OPENCODE_API_KEY: 'x', DEEPSEEK_API_KEY: 'x' }, claudeCode: true });
  // Quem não é dono fala com o servidor de verdade: é ele que recusa.
  const real = quem !== 'ana', posts = [], agentes = structuredClone({ ...AGENTES, comprido: COMPRIDO });
  const daLista = () => NOMES.map((i) => { const { instrucoes: _, sempre: __, terminal: ___, ...a } = agentes[i]; return a; });
  const resposta = (u, corpo) => {
    const p = u.pathname, id = u.searchParams.get('id') ?? corpo?.id;
    if (p === '/api/agentes') return { agentes: id ? (agentes[id] ? [agentes[id]] : []) : daLista(), csrf: 'x' };
    if (p === '/api/agentes/opcoes') return { contas: agentes.opcoes ?? (agentes.muitas ? [...agentes.comprido.contas] : CONTAS), personagens: [...PERSONAGENS], modelos: [], marcas: {}, seletores, grupos: ['Estúdio'], desenvolvedor: true, prospeccao: true, etapasNoAr: ['grill', 'produto', 'design', 'dev', 'qa', 'review', 'seguranca'], skills: { grill: ['grilling'] }, esteiraPadrao: ESTEIRA_PADRAO, opcoesDaProspeccao: { modelos: seletores.prospeccao.modelos, contas: [], contaPadrao: null }, csrf: 'x' };
    if (p === '/api/rotinas') return { rotinas: [{ id: 'r1', agente: 'revy', nome: 'Resumo da manhã', quando: 'Dias úteis, 08:00', ligada: true }, { id: 'r2', agente: 'revy', nome: 'Revisão da semana', quando: 'Sextas, 17:30', ligada: true }, { id: 'r3', agente: 'financas', nome: 'Contas a vencer', quando: 'Todo dia, 09:00', ligada: true }, { id: 'r4', agente: 'comprido', nome: 'Conferir os pedidos atrasados e avisar a equipe', quando: 'Horário personalizado', personalizado: true, horario: '0 8 */2 * *', ligada: false }] };
    if (p === '/api/pessoas') return { pessoas: [{ id: 'ana', nome: 'Ana', papel: 'dono', agentes: 'todos', telegram: true }, { id: 'marco', nome: 'Marco', papel: 'colaborador', agentes: ['financas', 'comprido'], whatsapp: true }] };
    if (p === '/api/perfil') return { id: 'ana', nome: 'Ana', escolhas: { revy: { modelo: 'claude-code:opus', esforco: 'high' }, comprido: { modelo: 'claude-code:sonnet', esforco: 'xhigh' } }, csrf: 'x' };
    if (p === '/api/perfil/memoria') return { quem: [], lembro: [], areas: [], agentes: [{ id: 'revy', itens: Array(24).fill({}) }, { id: 'financas', itens: Array(9).fill({}) }, { id: 'comprido', itens: Array(128).fill({}) }] };
    if (p === '/api/agentes/telegram') return { configurado: id === 'revy', bot: id === 'revy' ? { usuario: 'northwind_revy_bot', link: 'https://t.me/northwind_revy_bot' } : null, conectado: id === 'revy' ? true : null, falta: null, grupo: false, sugestao: { nome: 'Finanças', usuario: 'financas_k3f9_bot' }, csrf: 'x' };
    if (p === '/api/canal-whatsapp') return u.searchParams.get('agente') === 'financas' ? { estado: 'conectado', numero: '+5511955500142', texto: 'Finanças responde por lá', csrf: 'x' } : { estado: 'desligado', numero: null, csrf: 'x' };
    if (p === '/api/canal-whatsapp/andamento') return { estado: 'parado' };
    if (p === '/api/prospeccao/vendas/config') return { nichos: ['Óticas', 'Pet shops', 'Marcenarias'].map((nome, i) => ({ slug: `n${i}`, nome, canal: 'whatsapp', estado: i === 2 ? 'pausado' : 'ativo', cidades: ['Canoas', 'Esteio'], molde: true, previa: 'nada' })), listas: { franquias: [], regiao: [], cidades: [], ignorar: [], persona: null }, textos: [], csrf: 'x' };
    if (p === '/api/prospeccao/vendas/conexao') return { estado: 'ligada', final: '0177', csrf: 'x' };
    if (p === '/api/prospeccao/vendas/controle') return { liberado: true, envioLigado: true, pausado: false, csrf: 'x' };
    return null;
  };
  await ctx.route((u) => u.pathname.startsWith('/api/'), async (r) => {
    const q = r.request(), u = new URL(q.url()), corpo = q.method() === 'POST' ? q.postDataJSON() : null;
    if (corpo) posts.push({ rota: u.pathname, corpo, csrf: q.headers()['x-painel-csrf'] });
    if (real) return r.continue().catch(() => {});
    const outra = await api(u.pathname, corpo, { posts, agentes });
    if (outra) return r.fulfill({ status: outra.status ?? 200, json: outra.json }).catch(() => {});
    if (u.pathname === '/api/agentes/autonomia' && corpo?.autonomia === 'sozinho' && corpo.senha !== SENHA) return r.fulfill({ status: 403, json: { erro: 'Senha errada.' } }).catch(() => {});
    if (u.pathname === '/api/agentes/autonomia' && corpo?.autonomia) agentes[corpo.id].autonomia = corpo.autonomia;
    if (corpo) return r.fulfill({ json: u.pathname === '/api/agentes/melhorar' ? { faz: COMPRIDO.faz, instrucoes: 'Responda com calma.\n'.repeat(30) } : u.pathname === '/api/agentes/autonomia' ? { id: corpo.id, autonomia: corpo.autonomia ?? 'pergunta' } : { id: corpo.id ?? 'x' } }).catch(() => {});
    const json = resposta(u, corpo);
    return json ? r.fulfill({ json }).catch(() => {}) : r.continue().catch(() => {});
  });
  await ctx.route((u) => /\/telegram\/(parear\/)?qr$/.test(u.pathname), (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><path fill="#fff" d="M0 0h29v29H0z"/><path d="M4 4h7v7H4zM18 4h7v7h-7zM4 18h7v7H4zM14 14h3v3h-3z"/></svg>' }));
  await ctx.route((u) => u.pathname.startsWith('/marcas/composio/'), (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#4285F4"/></svg>' }));
  const p = await ctx.newPage();
  return { p, ctx, url, posts, agentes, biscoitos,
    abrir: async (id, fim = '') => { await p.goto(`${url}/agente?id=${id}${fim}`); await p.locator('.cf-apps :is(button,a)').first().waitFor(); await p.waitForFunction(() => document.querySelector('#abre-pessoas small')?.textContent && document.querySelector('#abre-rotinas small')?.textContent); await p.evaluate(() => document.fonts.ready); } };
}
