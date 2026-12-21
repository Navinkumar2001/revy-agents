// Paridade do chat (`enviar`) e da etapa do card (`rodarEtapa`): o que cada caso entrega ao `rodar` (o `claude` oficial),
// comparado com o registro guardado em claude-code-paridade.json. É a rede de proteção do plano "miolo comum card/chat":
// enquanto a refatoração só move código, o registro não muda nem um byte.
//
// O `rodar` aqui é falso: grava as opções que recebe (args e flags, settings e permissões, MCP na ordem, ambiente, cwd e
// pastas extras, prompt de sistema, notas do pedido e sessão) e também o argv que o `argumentos` de execucao.mjs monta com elas,
// do mesmo jeito que o `rodar` de verdade. Caminhos temporários, a pasta do motor, a home, o node e os segredos viram marcadores,
// para o registro ser o mesmo em qualquer máquina (PC Windows, Actions em Linux).
//
// Regravar: ATUALIZAR_PARIDADE=1 node --test site/servidor/claude-code-paridade.test.mjs
// Regravar é aceitar uma mudança no que o `claude` recebe: a PR que regrava diz qual diferença do JSON é de propósito e por quê.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarClaudeCode } from './claude-code.mjs';
import { argumentos, COMPACTAR_EM, SEM_CHAVE } from '../../ops/claude-code/execucao.mjs';
import { COMPACTACAO, ambienteDoFilho, ambienteLivre } from '../../ops/claude-code/ambiente.mjs';
import { ambienteDoAjudante } from '../../ops/agente/ajudantes.mjs';
import { definirBrain, esforcoDaEtapa, modeloDaEtapa } from '../../ops/esteira/config.mjs';
import { pastasDoNavegador } from '../../ops/esteira/pasta.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { raizDoMotor } from '../../ops/comum/raizes.mjs';

const REGISTRO = fileURLToPath(new URL('./claude-code-paridade.json', import.meta.url));
const ATUALIZAR = process.env.ATUALIZAR_PARIDADE === '1';
const BRAIN = 'acme/cerebro';
definirBrain(BRAIN);

const CONVERSA = '3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const SESSAO_DA_ETAPA = '6f5e4d3c-2b1a-4c9d-8e7f-a1b2c3d4e5f6';
const PESSOA = 'ana';
// Agentes de id inventado: nada aqui depende do nome de um agente de verdade.
const COMUM = 'zk-comum-41', DEV = 'zk-dev-77', DEV_CONEXOES = 'zk-dev-conexoes-78', PROSP = 'zk-prosp-52';
// Segredos falsos: no registro viram <segredo:NOME>. O ambiente do painel também é falso (o real muda por máquina).
const SEGREDOS = { OPENCODE_API_KEY: 'oc-segredo-teste-1', COMPOSIO_MCP_URL_TESTE: 'https://composio.invalid/mcp/segredo-2', COMPOSIO_MCP_TOKEN_TESTE: 'tok-segredo-teste-3', GH_TOKEN: 'gho_segredo-teste-4', ANTHROPIC_API_KEY: 'sk-ant-segredo-teste-5', CLAUDE_CODE_OAUTH_TOKEN: 'oauth-segredo-teste-6' };
const ENV_DO_PAINEL = { PATH: '/usr/local/bin:/usr/bin', HOME: '/home/painel', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', XDG_RUNTIME_DIR: '/run/user/1000', ...SEGREDOS };
const MCP_ARQUIVO = '<mcp>/mcp.json';
const sondaDosNavegadores = async () => [{ id: 'vps-playwright', ok: true }, { id: 'pc-playwright', ok: false }];

// ---------- workspace de teste ----------
function montarRaiz(t, { cliente = {}, aprende = [], contasClaude = false } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'cc-paridade-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  mkdirSync(join(raiz, 'config'), { recursive: true });
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ terminal: true, repos: { donos: ['acme'], soLeitura: [] }, esteira: { donosMain: ['acme'], orgsBarradas: [], qaBarrado: [] }, ...cliente, modulos: { ...(contasClaude && { contasClaude: true }), ...cliente.modulos } }));
  writeFileSync(join(raiz, 'config', 'contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ [PESSOA]: { dono: true } }));
  const agentes = {
    [COMUM]: { nome: 'Comum', personagem: 'ideias', faz: 'Ajuda no dia a dia.', instrucoes: 'Seja breve.', contas: ['gmail_a'] },
    [DEV]: { nome: 'Programa', personagem: 'trabalho', faz: 'Faz código.', instrucoes: 'Seja direto.', contas: [], esteira: { etapas: {} } },
    [DEV_CONEXOES]: { nome: 'Programa com contas', personagem: 'trabalho', faz: 'Faz código.', instrucoes: 'Seja direto.', contas: ['gmail_a', 'navegador'], esteira: { etapas: {} } },
    [PROSP]: { nome: 'Caça', personagem: 'prospeccao', faz: 'Acha clientes.', instrucoes: 'Pesquise antes.', contas: [], prospeccao: {} },
  };
  for (const id of aprende) agentes[id].aprende = true;
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes }));
  writeFileSync(join(raiz, 'config', 'integracoes.json'), JSON.stringify({ composio: { url: '${COMPOSIO_MCP_URL_TESTE}', headers: { Authorization: 'Bearer ${COMPOSIO_MCP_TOKEN_TESTE}' }, modo: 'leitura', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } } }));
  writeFileSync(join(raiz, 'config', 'composio-contas.json'), JSON.stringify({ migrado: true, contas: { gmail_a: { toolkit: 'gmail', dona: PESSOA, apelido: 'a' } }, pendentes: [] }));
  mkdirSync(join(raiz, 'privado', PESSOA), { recursive: true });
  writeFileSync(join(raiz, 'privado', PESSOA, 'MEMORY.md'), '# Memória\n\n- 2026-12-18: prefere resposta curta\n');
  for (const [id, a] of Object.entries(agentes)) {
    mkdirSync(join(raiz, 'privado', PESSOA, 'agentes', id), { recursive: true });
    writeFileSync(join(raiz, 'privado', PESSOA, 'agentes', id, 'AGENTE.md'), `# ${a.nome}\n\n${a.faz}\n\n## Instruções\n\n${a.instrucoes}\n`);
    writeFileSync(join(raiz, 'privado', PESSOA, 'agentes', id, 'MEMORY.md'), '# Memória\n\n- 2026-12-18: PR sempre em inglês\n');
  }
  // Skill e projeto, para o caso do chat com contexto.
  for (const s of ['anotar', 'orcar']) { mkdirSync(join(raiz, 'Skills', s), { recursive: true }); writeFileSync(join(raiz, 'Skills', s, 'SKILL.md'), `# ${s}\n`); }
  writeFileSync(join(raiz, 'SKILLS.md'), '| Skill | Quando |\n|---|---|\n| `anotar` | anota |\n| `orcar` | orça |\n');
  mkdirSync(join(raiz, 'Projects', 'casa-lima', 'arquivos'), { recursive: true });
  writeFileSync(join(raiz, 'Projects', 'casa-lima', 'projeto.json'), JSON.stringify({ nome: 'Casa Lima', descricao: '', icone: 'C', cor: '#112233', obra: null, colaboradores: [], skills: ['orcar'], criado: '2026-10-18' }));
  writeFileSync(join(raiz, 'Projects', 'casa-lima', 'INSTRUCOES.md'), 'Fale do orçamento.\n');
  return raiz;
}

// Ciclo falso e determinístico: worktree fixa dentro da raiz, a conversa de card fica marcada como no ciclo de verdade.
function cicloFalso(raiz, { navegador = 'nenhum', iniciada = false } = {}) {
  const estados = new Map();
  return {
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa, repo, card = null }) => {
      const antes = estados.get(conversa), ja = antes?.iniciada ?? iniciada;
      estados.set(conversa, { nome: repo?.nome ?? null, repoTravado: Boolean(repo?.repoTravado), iniciada: ja, ...((card ?? antes?.card) != null && { card: card ?? antes.card }) });
      return { cwd: join(raiz, 'wt', conversa), branch: card != null ? `card/${card}` : 'claude/3a1b2c4d', ub: Boolean(repo?.repoTravado), primeira: !ja };
    },
    iniciou: (c) => { estados.get(c).iniciada = true; },
    parou: () => {}, consumirParado: () => false,
    guardar: async () => ({ guardou: false }),
    fechar: async () => ({ mudou: false }),
    limparParadas: async () => [],
    navegador: () => navegador,
  };
}

function criar(raiz, { ciclo, rodar, env = {} }) {
  return criarClaudeCode({ raiz, env: { ...SEGREDOS, ...env }, home: join(raiz, 'casa'), estadoPassos: () => join(raiz, 'passos'), login: async () => ({ estado: 'logado', dica: '' }), ciclo, rodar, reposDir: join(raiz, 'repos'), clonar: async () => {}, atualizar: async () => ({ ok: true }), segredos: () => Object.values(SEGREDOS), disponiveis: sondaDosNavegadores });
}

// ---------- o que o rodar recebe, sem nada que mude por máquina ----------
// Funções viram marcador (só importa se vieram); os caminhos e segredos são trocados no normalizador().
const FUNCOES = ['aoEvento', 'aoSessao', 'aoControle', 'aoLida', 'aoPergunta', 'aoProcesso'];
const ehFuncao = (v) => typeof v === 'function';

// O ambiente do filho como o `rodar` de verdade o monta (execucao.mjs, fora do modo restrito), a partir do ambiente falso do painel.
// É uma cópia daquelas linhas: o plano não mexe no execucao.mjs; se mexer, esta cópia muda junto.
function ambienteDoClaude(o) {
  const env = o.env ?? {};
  const ambiente = { ...(o.livre ? ambienteLivre(ENV_DO_PAINEL) : ambienteDoFilho(ENV_DO_PAINEL, { ghConfigDir: '<gh-vazio>' })), ...env };
  for (const k of SEM_CHAVE) delete ambiente[k];
  if (env.CLAUDE_CONFIG_DIR) delete ambiente.CLAUDE_CODE_OAUTH_TOKEN;
  if (o.provedor) {
    delete ambiente.CLAUDE_CODE_OAUTH_TOKEN;
    ambiente.ANTHROPIC_BASE_URL = o.provedor.baseUrl;
    ambiente.ANTHROPIC_API_KEY = o.provedor.chave;
    if (o.provedor.janela) ambiente.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(o.provedor.janela);
    Object.assign(ambiente, ambienteDoAjudante(o.provedor));
  }
  Object.assign(ambiente, COMPACTACAO);
  return Object.fromEntries(Object.keys(ambiente).sort().map((k) => [k, ambiente[k]]));
}

// O argv que o `rodar` de verdade passaria ao `claude` (a mesma chamada de execucao.mjs). O --settings e o
// --append-system-prompt são conferidos aqui contra os campos `settings` e `sistema` e viram marcador, para não repetir.
function argvDoClaude(o) {
  const args = argumentos({ sessao: o.sessao, primeira: o.primeira, settings: o.settings, esforco: o.esforco, extraDirs: o.livre ? [...(o.extraDirs ?? []), homedir()] : o.extraDirs, leitura: o.leitura, esteira: o.esteira, entradaAberta: o.entradaAberta, mcpConfig: o.mcpConfig ? MCP_ARQUIVO : null, pluginDirs: o.pluginDirs, modelo: o.provedor ? (o.provedor.modelo ?? null) : (o.modelo ?? null), sistema: o.sistema, ajudantes: o.ajudantes, ferramentas: o.ferramentas, parciais: o.parciais });
  return args.map((a, i) => {
    if (args[i - 1] === '--settings') { assert.equal(a, JSON.stringify({ autoCompactWindow: COMPACTAR_EM, ...o.settings })); return `<settings + autoCompactWindow ${COMPACTAR_EM}>`; }
    if (args[i - 1] === '--append-system-prompt') { assert.equal(a, o.sistema); return '<sistema>'; }
    return a;
  });
}

function registroDe(o) {
  const opcoes = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === 'sinal') opcoes.sinal = v ? '<sinal>' : null;
    else if (FUNCOES.includes(k)) opcoes[k] = ehFuncao(v) ? '<função>' : v ?? null;
    else if (!['bin', 'binArgs'].includes(k)) opcoes[k] = v;
  }
  return {
    args: argvDoClaude(o),
    ordemDoMcp: o.mcpConfig ? Object.keys(o.mcpConfig.mcpServers) : null,
    ambiente: ambienteDoClaude(o),
    opcoes: Object.fromEntries(Object.keys(opcoes).sort().map((k) => [k, opcoes[k]])),
  };
}

// Troca caminhos por marcadores (o mais longo antes: a raiz temporária mora dentro da home no Windows) e segredos por
// <segredo:NOME>. Cada caminho entra cru, com barras normais e na forma das regras de permissão do Windows (//c/...).
function normalizador(raiz) {
  const bases = [[raiz, '<raiz>'], [raizDoMotor(), '<motor>'], [process.execPath, '<node>'], [homedir(), '<homedir>'], [tmpdir(), '<tmp>']];
  const trocas = [];
  for (const [p, m] of bases) {
    const barras = p.replace(/\\/g, '/');
    trocas.push([p, m], [barras, m]);
    const u = /^([A-Za-z]):(\/.*)$/.exec(barras);
    if (u) trocas.push([`//${u[1].toLowerCase()}${u[2]}`, `/${m}`]);
  }
  trocas.sort((a, b) => b[0].length - a[0].length);
  const segredos = Object.entries(SEGREDOS).sort((a, b) => b[1].length - a[1].length);
  const usuario = `como o usuário ${userInfo().username}`;
  const texto = (s) => {
    let r = s;
    for (const [nome, valor] of segredos) r = r.split(valor).join(`<segredo:${nome}>`);
    for (const [de, para] of trocas) r = r.split(de).join(para);
    // O resto do caminho depois de um marcador sai com barra normal (no Windows o join usa \).
    r = r.replace(/(<(?:raiz|motor|node|homedir|tmp)>)([\\/][^\s"'`,;)\]]*)/g, (_, m, resto) => m + resto.replace(/\\/g, '/'));
    return r.split(usuario).join('como o usuário <usuario>');
  };
  const ir = (v) => {
    if (typeof v === 'string') return texto(v);
    if (Array.isArray(v)) return v.map(ir);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [texto(k), ir(x)]));
    return v;
  };
  return ir;
}

// ---------- os casos ----------
// chat: as mesmas opções que a rota do painel passa ao enviar (ouvirNoMeio, aoMeio, aoProcesso).
// `env(raiz)`: o que o ambiente do painel tem a mais nesse caso (o app de desktop põe BRAIN_SUPERVISOR e as pastas de dados).
const chat = (nome, { pedido = {}, raiz: r = {}, ciclo: c = {}, env = () => ({}) } = {}) => ({ nome, tipo: 'chat', pedido, raiz: r, ciclo: c, env });
// etapa: o card como a esteira o entrega ao rodarEtapa (modelo e esforço já pela etapa, a pasta do card em extraDirs).
const etapa = (nome, e, { card = {}, raiz: r = {}, ciclo: c = {}, navegador = false, primeira = true } = {}) => ({ nome, tipo: 'etapa', etapa: e, card, raiz: r, ciclo: c, navegador, primeira });

const CASOS = [
  chat('chat: Revy, assinatura na conta pessoal'),
  chat('chat: Revy sem terminal (app de desktop)', { raiz: { cliente: { terminal: false, claudeSemTerminal: true } } }),
  chat('chat: Revy na conta trabalho (contas ligadas)', { pedido: { conta: 'trabalho' }, raiz: { contasClaude: true } }),
  chat('chat: Revy com navegador da conversa', { ciclo: { navegador: 'vps-playwright' } }),
  chat('chat: Revy com navegador da conversa fora do ar', { ciclo: { navegador: 'pc-playwright' } }),
  chat('chat: Revy no app de desktop com o navegador do app', { ciclo: { navegador: 'local-playwright' }, raiz: { cliente: { terminal: false, claudeSemTerminal: true } },
    env: (r) => ({ BRAIN_SUPERVISOR: 'desktop', PAINEL_PORT: '8790', PLAYWRIGHT_BROWSERS_PATH: join(r, 'dados', 'navegadores'), BRAIN_NAVEGADOR_PERFIL: join(tmpdir(), 'cc-paridade-dados', 'navegador-perfil') }) }),
  chat('chat: Revy retomando a sessão', { ciclo: { iniciada: true } }),
  chat('chat: agente comum', { pedido: { agente: COMUM } }),
  chat('chat: agente comum com Aprende', { pedido: { agente: COMUM }, raiz: { aprende: [COMUM] } }),
  chat('chat: agente comum com skill e projeto', { pedido: { agente: COMUM, skill: 'anotar', chamada: true, projeto: 'casa-lima' } }),
  chat('chat: agente comum com subagentes e rotinas ligados', { pedido: { agente: COMUM }, raiz: { cliente: { modulos: { subagentes: true, rotinas: true } } } }),
  chat('chat: agente comum no DeepSeek', { pedido: { agente: COMUM, modelo: 'claude-code-deepseek', esforco: 'high' } }),
  chat('chat: agente comum no Ember', { pedido: { agente: COMUM, modelo: 'claude-code-ember', esforco: 'max' } }),
  chat('chat: Desenvolvedor fora de card', { pedido: { agente: DEV, esforco: 'high' } }),
  chat('chat: Desenvolvedor fora de card com Aprende', { pedido: { agente: DEV }, raiz: { aprende: [DEV] } }),
  chat('chat: Desenvolvedor fora de card no DeepSeek', { pedido: { agente: DEV, modelo: 'claude-code-deepseek' } }),
  chat('chat: Prospecção', { pedido: { agente: PROSP } }),
  chat('chat: Prospecção com Aprende', { pedido: { agente: PROSP }, raiz: { aprende: [PROSP] } }),
  ...['grill', 'produto', 'design', 'dev', 'qa', 'review', 'seguranca'].map((e) => etapa(`etapa ${e}: assinatura`, e)),
  etapa('etapa grill: com Aprende', 'grill', { raiz: { aprende: [DEV] } }),
  etapa('etapa dev: com Aprende', 'dev', { raiz: { aprende: [DEV] } }),
  etapa('etapa qa: com Aprende', 'qa', { raiz: { aprende: [DEV] } }),
  etapa('etapa dev: navegador próprio', 'dev', { navegador: true }),
  etapa('etapa qa: navegador próprio', 'qa', { navegador: true }),
  etapa('etapa dev: navegador da conversa', 'dev', { card: { agente: DEV_CONEXOES }, ciclo: { navegador: 'vps-playwright' } }),
  etapa('etapa dev: navegador da conversa fora do ar', 'dev', { card: { agente: DEV_CONEXOES }, ciclo: { navegador: 'pc-playwright' } }),
  etapa('etapa dev: agente com conexões', 'dev', { card: { agente: DEV_CONEXOES } }),
  etapa('etapa qa: agente com conexões', 'qa', { card: { agente: DEV_CONEXOES } }),
  etapa('etapa review: agente com conexões e Aprende', 'review', { card: { agente: DEV_CONEXOES }, raiz: { aprende: [DEV_CONEXOES] } }),
  etapa('etapa grill: DeepSeek', 'grill', { card: { modelo: 'claude-code-deepseek', esforco: 'max' } }),
  etapa('etapa dev: DeepSeek', 'dev', { card: { modelo: 'claude-code-deepseek', esforco: 'max' } }),
  etapa('etapa qa: DeepSeek', 'qa', { card: { modelo: 'claude-code-deepseek', esforco: 'max' } }),
  etapa('etapa dev: Ember', 'dev', { card: { modelo: 'claude-code-ember', esforco: 'max' } }),
  etapa('etapa dev: conta trabalho (contas ligadas)', 'dev', { card: { conta: 'trabalho' }, raiz: { contasClaude: true } }),
  etapa('etapa dev: card antigo com alias de modelo', 'dev', { card: { modelo: 'opus' } }),
  etapa('etapa dev: card do brain', 'dev', { card: { repo: BRAIN } }),
  etapa('etapa dev: retomando a sessão', 'dev', { primeira: false }),
  etapa('etapa dev: subagentes e rotinas ligados', 'dev', { raiz: { cliente: { modulos: { subagentes: true, rotinas: true } } } }),
];

async function rodarCaso(t, caso) {
  const raiz = montarRaiz(t, caso.raiz);
  const recebidas = [];
  const rodar = async (o) => { recebidas.push(o); return { texto: 'feito', textos: ['feito'], erro: null, sessao: o.sessao, uso: null }; };
  const cc = criar(raiz, { ciclo: cicloFalso(raiz, caso.ciclo), rodar, env: caso.env?.(raiz) });
  if (caso.tipo === 'chat') {
    await cc.enviar({ texto: 'Pedido do dono', conversa: CONVERSA, pessoa: PESSOA, ouvirNoMeio: true, aoMeio: () => {}, aoProcesso: () => {}, ...caso.pedido });
  } else {
    const base = { numero: 7, conversa: CONVERSA, pessoa: PESSOA, agente: DEV, repo: 'acme/app', conta: 'pessoal', titulo: 'Botão de exportar', modelo: 'claude-code', esforco: 'high', ...caso.card };
    const card = { ...base, esforco: esforcoDaEtapa(base, caso.etapa), modelo: modeloDaEtapa(base, caso.etapa) };
    const pastaDoCard = join(raiz, 'estado', 'esteira', '7');
    mkdirSync(pastaDoCard, { recursive: true });
    await cc.rodarEtapa({ card, etapa: caso.etapa, texto: `PEDIDO DA ETAPA ${caso.etapa}`, sessao: SESSAO_DA_ETAPA, primeira: caso.primeira, extraDirs: [pastaDoCard], sinal: new AbortController().signal, aoPergunta: async () => null, aoControle: () => {}, aoEvento: () => {}, ...(caso.navegador && { navegador: pastasDoNavegador(raiz, 7) }) });
  }
  assert.equal(recebidas.length, 1, `${caso.nome}: um processo só`);
  return normalizador(raiz)(registroDe(recebidas[0]));
}

test('paridade: o que o chat e a etapa do card entregam ao claude é o mesmo do registro guardado', async (t) => {
  const atual = {};
  for (const caso of CASOS) atual[caso.nome] = JSON.parse(JSON.stringify(await rodarCaso(t, caso)));
  // Nada de caminho de máquina nem segredo pode sobrar no registro.
  const json = JSON.stringify(atual, null, 2);
  for (const valor of Object.values(SEGREDOS)) assert.ok(!json.includes(valor), 'segredo no registro');
  for (const p of [tmpdir(), homedir(), raizDoMotor()]) for (const f of [p, p.replace(/\\/g, '/')]) assert.ok(!json.includes(f), `caminho de máquina no registro: ${f}`);
  if (ATUALIZAR) { writeFileSync(REGISTRO, `${json}\n`); return; }
  assert.ok(existsSync(REGISTRO), 'sem registro: rode com ATUALIZAR_PARIDADE=1 para gravar');
  const guardado = JSON.parse(readFileSync(REGISTRO, 'utf8'));
  assert.deepEqual(Object.keys(atual), Object.keys(guardado), 'a lista de casos mudou: regrave com ATUALIZAR_PARIDADE=1 e justifique na PR');
  // Caso a caso: a falha diz qual caso mudou e mostra a diferença dele.
  // O deepEqual mostra a diferença; a comparação do texto pega também a ordem das chaves (a ordem do MCP e das settings).
  for (const nome of Object.keys(guardado)) {
    const aviso = `paridade quebrou em "${nome}". Se a mudança é de propósito, regrave com ATUALIZAR_PARIDADE=1 e justifique a diferença na PR.`;
    assert.deepEqual(atual[nome], guardado[nome], aviso);
    assert.equal(JSON.stringify(atual[nome]), JSON.stringify(guardado[nome]), `${aviso} (ordem das chaves)`);
  }
});
