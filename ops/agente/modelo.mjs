// Escolha do operador, sem credenciais. O launcher relê a cada geração da config.
import { readFileSync } from 'node:fs';
import { gravarAtomico } from '../comum/util.mjs';
import { arquivoModelo, relativo } from "../comum/caminhos.mjs";

// Perfis confirmados pelo RPC models.list do OpenClaw em 13/10/2026.
// Haiku 5.5 requer OpenClaw >= 2026.10.3 para envio nativo de adaptive/effort.
// Sonnet/Haiku 5.5: platform.claude.com/docs/en/models/{sonnet,haiku}-5-5/overview.
const claude = ['low', 'medium', 'high', 'xhigh', 'max'];
// Ember (Muse Ember 1.1, Meta): grátis por tempo limitado na OpenCode Go (até ~15 dez 2026). O id vive SÓ aqui: quando mudar,
// troca esta linha. Responde no formato do OpenClaw e no da Anthropic (Claude Code). O modelo aceita 1M; declaramos 400 mil
// (JANELA_DE_COMPACTACAO) para ele compactar no mesmo ponto dos outros. O raciocínio dele não
// desliga e "max" é o nível mais alto; só esse fica oferecido no OpenClaw até alguém medir os intermediários.
export const EMBER_ID = 'muse-ember-1.1';
// Toda rodada de agente compacta perto de 400 mil tokens, qualquer motor (pedido do dono, 16 dez 2026). No Claude Code vai por
// CLAUDE_CODE_AUTO_COMPACT_WINDOW (ambiente.mjs, execucao.mjs) e pelo autoCompactWindow do --settings; no OpenClaw, pelo `contexto`
// de MODELOS, que nenhum passa disto. O medidor da conversa mostra este ponto, não a janela do modelo.
export const JANELA_DE_COMPACTACAO = 400000;
export const janelaAteCompactar = (janela) => (Number.isFinite(janela) && janela > 0 ? Math.min(janela, JANELA_DE_COMPACTACAO) : null);
// `contexto` é a janela declarada ao OpenClaw: ele compacta perto dela (menos a reserva de 16 mil da
// compactação). Spec do agente da empresa, seção 1: DeepSeek 400 mil, Claude 200 mil.
// O primeiro é o padrão (opencode-go). O segundo é o mesmo modelo pelo DeepSeek direto (plugin @openclaw/deepseek-provider),
// a reserva: lá o id é `deepseek-flash`, o nome antigo deepseek-v4.1-flash volta 400 (medido em 11 nov 2026).
// Desde 14 dez 2026 os dois ids servem o DeepSeek V4.1 Flash 1214, sem trocar o id. Ele aceita 1M de janela;
// os 400 mil são escolha nossa (custo e velocidade), não o limite do modelo.
// `imagem`: o opencode-go aceita imagem nesse modelo (7 dez 2026: DeepSeek e MiMo acertaram a cor de um PNG; o Muse errou).
// Sem `image` no `input`, o OpenClaw nem manda a foto e o agente responde que não vê.
export const MODELOS = [
  { ref: 'opencode-go/deepseek-v4.1-flash', nome: 'DeepSeek V4.1 Flash 1214', esforcos: ['off', 'low', 'high', 'max'], padrao: 'max', contexto: 400000, imagem: true },
  { ref: 'deepseek/deepseek-flash', nome: 'DeepSeek V4.1 Flash 1214 (direto)', esforcos: ['off', 'low', 'high', 'max'], padrao: 'max', contexto: 400000 },
  { ref: 'anthropic/claude-opus-5-5', nome: 'Claude Opus 5.5', esforcos: claude, padrao: 'medium', contexto: 200000 },
  { ref: 'anthropic/claude-sonnet-5-5', nome: 'Claude Sonnet 5.5', esforcos: claude, padrao: 'high', contexto: 200000 },
  { ref: 'anthropic/claude-haiku-5-5', nome: 'Claude Haiku 5.5', esforcos: claude, padrao: 'medium', contexto: 200000 },
  { ref: `opencode-go/${EMBER_ID}`, nome: 'Muse Ember 1.1', esforcos: ['max'], padrao: 'max', contexto: JANELA_DE_COMPACTACAO },
  { ref: 'opencode-go/muse-spark-1.3-contributor', nome: 'Muse Spark 1.3 Contributor', esforcos: ['minimal', 'low', 'medium', 'high', 'xhigh'], padrao: 'medium', contexto: 256000 },
  { ref: 'opencode-go/mimo-v2.6-flash', nome: 'MiMo V2.6 Flash', esforcos: ['off'], padrao: 'off', fixo: 'Raciocínio sempre ativo. Este modelo não permite ajustar o esforço.', contexto: 256000, imagem: true },
];
// Fora do seletor da conversa: o dono não usa estes modelos. O catálogo e a config do gateway continuam com eles;
// só a lista que o painel oferece esconde. Para voltar a oferecer, tire o ref daqui.
export const FORA_DO_SELETOR = Object.freeze(['opencode-go/muse-spark-1.3-contributor', 'opencode-go/mimo-v2.6-flash']);
export const MODELO_PADRAO = { primary: MODELOS[0].ref, fallbacks: [MODELOS[1].ref] };
// Credencial de cada provedor, uma entrada por provedor: as variáveis que contam como conectado; a primeira é a que
// o gateway lê. O Claude aceita também CLAUDE_API_KEY, o nome do .env do piloto (gateway.sh copia para ANTHROPIC_API_KEY).
// Só DeepSeek e Claude nesta entrega: a GEMINI_API_KEY (hoje a da voz) não conta como modelo conectado.
const CREDENCIAIS = { anthropic: ['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY'], 'opencode-go': ['OPENCODE_API_KEY'], deepseek: ['DEEPSEEK_API_KEY'] };
// Outros nomes que o OpenClaw 2026.9.6 lê para os mesmos provedores (o setup.providers[].envVars de cada plugin e a chave
// de administração da Anthropic). De toda *_API_KEY ele lê também a lista *_API_KEYS e as numeradas *_API_KEY_1.
const APELIDOS = ['ANTHROPIC_OAUTH_TOKEN', 'ANTHROPIC_ADMIN_KEY', 'ANTHROPIC_ADMIN_API_KEY', 'ANTHROPIC_WORKSPACE_ID', 'OPENCODE_ZEN_API_KEY', 'OPENCODE_GO_API_KEY'];
const NOMES_DE_CREDENCIAL = [...Object.values(CREDENCIAIS).flat(), ...APELIDOS];
export const ehCredencialDeModelo = (nome) => NOMES_DE_CREDENCIAL.some((v) => nome === v || (v.endsWith('_API_KEY') && (nome === `${v}S` || nome.startsWith(`${v}_`))));
export const CHAVES_MODELO = Object.fromEntries(Object.entries(CREDENCIAIS).map(([provedor, [variavel]]) => [provedor, variavel]));
// Modelo padrão pelo que está conectado: um por provedor, nessa ordem.
export const PREFERENCIA = ['opencode-go/deepseek-v4.1-flash', 'deepseek/deepseek-flash', 'anthropic/claude-sonnet-5-5'];
// O aviso vai a quem usa o painel: aponta o passo de Configurações (o botão Conectar do chat abre o passo), nunca o terminal.
export const CONECTE_UM_MODELO = 'Conecte um modelo no passo OpenCode ou no passo Claude de Configurações.';
// No app de desktop (modo B) a chave entra pela tela de conectar contas do próprio app. O painel pode estar aberto no
// celular: a frase não diz onde fica o ícone.
export const CONECTE_PELO_APP = 'Conecte um modelo no app do Revy Agents, no computador: abra o menu dele e escolha “Conectar contas”.';
// Com o Claude Code logado o dono já tem um modelo (o Claude): o que falta é só a chave do gateway, para o que roda nele.
export const FALTA_CHAVE_DO_GATEWAY = 'Falta a chave do OpenCode para isto. Conecte no passo OpenCode de Configurações.';
export const FALTA_CHAVE_PELO_APP = 'Falta a chave do OpenCode para isto. Conecte no app do Revy Agents, no computador: menu dele › “Conectar contas”.';
// `claudeCode`: o Claude Code está logado (o turno que pediu o gateway não é o do Claude).
export const conecteUmModelo = (env = process.env, { claudeCode = false } = {}) => {
  const desktop = env.BRAIN_SUPERVISOR === 'desktop';
  if (claudeCode) return desktop ? FALTA_CHAVE_PELO_APP : FALTA_CHAVE_DO_GATEWAY;
  return desktop ? CONECTE_PELO_APP : CONECTE_UM_MODELO;
};

// Seletor da conversa (spec do banco, seção 6): o padrão é o DeepSeek no esforço máximo. O Claude só para quem
// usa o painel (os donos); o Telegram não passa por aqui e fica sempre no modelo do gateway.
export const PADRAO_CONVERSA = { modelo: MODELOS[0].ref, esforco: 'max' };
// Claude Code (binário oficial na VPS, assinatura do dono): fora de MODELOS de propósito. Não passa pelo gateway,
// não entra na config nem no catálogo, e tem rota própria (/api/claude-code/*). Na tela ele é só "Claude": o motor não aparece.
export const CLAUDE_CODE = { ref: 'claude-code', nome: 'Claude', esforcos: claude, padrao: 'high', contexto: 1000000 };
// O modelo do `claude` da conta quando ninguém escolheu outro: o alias `opus`, que segue o Opus mais novo do CLI instalado
// (22 dez 2026, 2.1.354: opus → claude-opus-5-6; sem --model a conta ficava no padrão dela, claude-opus-5-5). Basta
// `claude update` para pegar o próximo. BRAIN_CLAUDE_MODELO troca o alias; "conta" roda sem --model (conta sem o Opus).
export function modeloDoClaudeCode(env = process.env) {
  const v = env.BRAIN_CLAUDE_MODELO?.trim();
  if (!v) return 'opus';
  return v === 'conta' ? null : v;
}
// A versão que o dono escolheu viaja no ref: `claude-code:<versão>`, com o alias do `--model` do CLI. Os nomes soltos (`opus`...)
// são os cards de antes de 11 dez, que rodam todas as etapas nele (ops/esteira/config.mjs): não são o Claude da assinatura daqui.
export const VERSOES_DO_CLAUDE = Object.freeze(['opus', 'sonnet', 'haiku', 'fable']);
export const nomeDaVersao = (versao) => `${CLAUDE_CODE.nome} ${versao[0].toUpperCase()}${versao.slice(1)}`;
// O único lugar que diz se o ref é o Claude da assinatura (conta, login, limites): null se não é; `versao` null quando ninguém
// escolheu, e aí vale modeloDoClaudeCode.
export function versaoDoClaude(ref) {
  if (ref === CLAUDE_CODE.ref) return { versao: null };
  const versao = VERSOES_DO_CLAUDE.find((v) => ref === `${CLAUDE_CODE.ref}:${v}`);
  return versao ? { versao } : null;
}
// O mesmo `claude` (worktree, portão, skills do superpowers), com um modelo do OpenCode Go no lugar do Claude. O OpenCode
// Go fala a API Messages da Anthropic e valida o Claude Code como cliente; a chave vai em x-api-key (ANTHROPIC_API_KEY),
// porque o Bearer (ANTHROPIC_AUTH_TOKEN) é recusado (medido em 7 dez 2026). Só aparece com OPENCODE_API_KEY no ambiente.
// `janela`: o Claude Code não conhece o id e assumiria 1M; CLAUDE_CODE_MAX_CONTEXT_TOKENS corrige (docs, model-config).
const OPENCODE_GO = { baseUrl: 'https://opencode.ai/zen/go', chave: 'OPENCODE_API_KEY' };
export const CLAUDE_CODE_DEEPSEEK = { ref: 'claude-code-deepseek', nome: 'DeepSeek', esforcos: claude, padrao: 'high', contexto: 400000 };
export const PROVEDOR_CLAUDE_CODE_DEEPSEEK = { ...OPENCODE_GO, modelo: 'deepseek-v4.1-flash', janela: 400000 };
export const CLAUDE_CODE_EMBER = { ref: 'claude-code-ember', nome: 'Ember', esforcos: claude, padrao: 'high', contexto: 1000000 };
export const PROVEDOR_CLAUDE_CODE_EMBER = { ...OPENCODE_GO, modelo: EMBER_ID };
// Modelos do esteira/Claude Code que rodam pela chave do OpenCode: ref -> provedor. Sem conta, sem login.
export const PROVEDORES_CLAUDE_CODE = { [CLAUDE_CODE_DEEPSEEK.ref]: PROVEDOR_CLAUDE_CODE_DEEPSEEK, [CLAUDE_CODE_EMBER.ref]: PROVEDOR_CLAUDE_CODE_EMBER };
export const ehClaudeCodeOpencode = (ref) => Object.hasOwn(PROVEDORES_CLAUDE_CODE, ref);
export const SEM_CHAVE_DO_DEEPSEEK = `Este modelo precisa da ${OPENCODE_GO.chave} no .env da VPS.`;
export const ehClaudeCode = (ref) => versaoDoClaude(ref) !== null || ehClaudeCodeOpencode(ref);
export const temClaudeCodeDeepseek = (env = process.env) => Boolean(env[OPENCODE_GO.chave]?.trim());
export const ehClaude = (ref) => String(ref).startsWith('anthropic/');
export const provedorDe = (ref) => String(ref).split('/')[0];
export const conectado = (provedor, env = process.env) => (CREDENCIAIS[provedor] ?? []).some((variavel) => Boolean(env[variavel]?.trim()));
export const provedoresConectados = (env = process.env) => Object.keys(CHAVES_MODELO).filter((provedor) => conectado(provedor, env));
// O modelo só é oferecido com a chave do provedor no ambiente do painel (veio da página Modelos, que saiu).
export const temChave = (ref, env = process.env) => conectado(provedorDe(ref), env);
// Os refs de PREFERENCIA conectados: o primeiro é o primário, os outros (até 2) a reserva. Nenhum conectado: null.
export function modeloDoConectado(env = process.env) {
  const [primary, ...fallbacks] = PREFERENCIA.filter((ref) => temChave(ref, env));
  return primary ? { primary, fallbacks: fallbacks.slice(0, 2) } : null;
}
// Padrão da conversa: o primeiro conectado, no esforço padrão dele. `semClaude` é a volta do teto do Claude.
export function padraoDaConversa(env = process.env, { semClaude = false } = {}) {
  const ref = PREFERENCIA.find((r) => temChave(r, env) && !(semClaude && ehClaude(r)));
  return ref ? { modelo: ref, esforco: MODELOS.find((m) => m.ref === ref).padrao } : null;
}
// O gateway sobe sem modelo conectado (`nenhuma`); com algum conectado, o primário escolhido precisa da chave dele.
export function credencialDoPrimario(raiz, env = process.env) {
  if (!provedoresConectados(env).length) return { estado: 'nenhuma' };
  const provedor = provedorDe(lerModelo(raiz).primary);
  return conectado(provedor, env) ? { estado: 'ok' } : { estado: 'falta', variavel: CHAVES_MODELO[provedor] };
}
// `entrada` (US$ por milhão de tokens) serve ao aviso antes de trocar de modelo; null quando não há preço.
// A tabela vem de quem chama (PRECOS de consumo.mjs): importar daqui fecha um ciclo com crons.mjs.
// O seletor mostra só modelos: DeepSeek, Ember, Claude. O motor (gateway ou Claude Code) o painel escolhe pelo ref.
// A mesma lista para todo agente; a esteira (Desenvolvedor) tem a dela em ops/esteira/config.mjs, com os mesmos nomes.
const NOMES_DO_SELETOR = { deepseek: 'DeepSeek', ember: 'Ember', claude: 'Claude' };
export const opcoesDaConversa = (env = process.env, precos = {}, { claudeCode = false } = {}) => {
  const doGateway = (ref, nome) => { const { esforcos, padrao, contexto } = MODELOS.find((m) => m.ref === ref); return { ref, nome, esforcos, padrao, contexto, entrada: precos[ref]?.entrada ?? null }; };
  const deepseek = ['opencode-go/deepseek-v4.1-flash', 'deepseek/deepseek-flash'].find((ref) => temChave(ref, env));
  const ember = `opencode-go/${EMBER_ID}`;
  const claudeApi = !claudeCode && temChave('anthropic/claude-sonnet-5-5', env) ? 'anthropic/claude-sonnet-5-5' : null;
  return [
    ...(deepseek ? [doGateway(deepseek, NOMES_DO_SELETOR.deepseek)] : []),
    ...(temChave(ember, env) && !FORA_DO_SELETOR.includes(ember) ? [doGateway(ember, NOMES_DO_SELETOR.ember)] : []),
    ...(claudeCode ? [{ ...CLAUDE_CODE, nome: NOMES_DO_SELETOR.claude, entrada: null }] : claudeApi ? [doGateway(claudeApi, NOMES_DO_SELETOR.claude)] : []),
  ];
};
// Um seletor só para todo agente (decisão 6 de "agentes iguais", 20 dez 2026): os mesmos três nomes, na mesma ordem, vindos
// daqui. O tipo do agente só decide por qual motor cada nome roda (o comum usa o gateway para DeepSeek e Ember; quem só roda no
// Claude Code, o Desenvolvedor e a Prospecção, usa o Claude Code para os três) e qual vem marcado. A tela não vê motor nenhum.
// Cada modelo vem com `disponivel` e, quando não roda, o `aviso` do que falta; a tela só deixa escolher o que roda.
export const AVISO_SEM_CHAVE_DEEPSEEK = 'Falta a chave. Conecte no passo OpenCode de Configurações.';
// DeepSeek e Ember sem a chave: o mesmo aviso nos dois, que a tela mostra uma vez só, embaixo deles (seletor-modelo.mjs).
export const AVISO_SEM_CHAVE_DOS_DOIS = 'DeepSeek e Ember usam a mesma chave. Conecte no passo OpenCode de Configurações.';
export const AVISO_SEM_CLAUDE = 'Falta entrar no Claude. Conecte no passo Claude de Configurações.';
export const TIPOS_SO_CLAUDE_CODE = Object.freeze(['desenvolvedor', 'prospeccao']);
const DO_CLAUDE_CODE = [CLAUDE_CODE_DEEPSEEK, CLAUDE_CODE_EMBER, CLAUDE_CODE];
// O que vem marcado numa conversa nova de quem só roda no Claude Code: o Desenvolvedor abre o card no Claude (o padrão da
// esteira, ops/esteira/config.mjs); a Prospecção, no DeepSeek (o padrão do bloco dela, ops/prospeccao/config.mjs).
const PADRAO_DO_TIPO = { desenvolvedor: CLAUDE_CODE.ref, prospeccao: CLAUDE_CODE_DEEPSEEK.ref };
const itemDoSeletor = ({ ref, nome, esforcos, padrao, contexto, entrada = null }, aviso, env) => ({ ref, nome, esforcos: [...esforcos], padrao, contexto, entrada, disponivel: !aviso, aviso: aviso || null, ...(ref === CLAUDE_CODE.ref && versoesDoSeletor(env)) });
// Só o Claude da assinatura: as versões na ordem dos botões e a que vem marcada de fábrica (null: BRAIN_CLAUDE_MODELO fora das quatro).
function versoesDoSeletor(env) {
  const versoes = VERSOES_DO_CLAUDE.map((v) => ({ ref: `${CLAUDE_CODE.ref}:${v}`, nome: nomeDaVersao(v).slice(CLAUDE_CODE.nome.length + 1) }));
  return { versoes, versaoPadrao: versoes[VERSOES_DO_CLAUDE.indexOf(modeloDoClaudeCode(env))]?.ref ?? null };
}
// Os dois sem a chave: um aviso só, que diz que a chave é a mesma.
const juntarAvisos = (modelos) => {
  const semChave = modelos.filter((m) => m.aviso === AVISO_SEM_CHAVE_DEEPSEEK);
  return semChave.length > 1 ? modelos.map((m) => (m.aviso === AVISO_SEM_CHAVE_DEEPSEEK ? { ...m, aviso: AVISO_SEM_CHAVE_DOS_DOIS } : m)) : modelos;
};
// `claudeCode`: o Claude Code existe neste painel (terminalLigado). `tipo`: o de tipoDoAgente ('comum' por padrão).
export function seletorDoTipo(tipo = 'comum', { env = process.env, precos = {}, claudeCode = false } = {}) {
  if (TIPOS_SO_CLAUDE_CODE.includes(tipo)) {
    const modelos = juntarAvisos(DO_CLAUDE_CODE.map((m) => itemDoSeletor({ ...m, nome: NOMES_DO_SELETOR[m === CLAUDE_CODE ? 'claude' : m === CLAUDE_CODE_EMBER ? 'ember' : 'deepseek'] }, ehClaudeCodeOpencode(m.ref) && !temClaudeCodeDeepseek(env) ? AVISO_SEM_CHAVE_DEEPSEEK : null, env)));
    const marcado = modelos.find((m) => m.ref === PADRAO_DO_TIPO[tipo] && m.disponivel) ?? modelos.find((m) => m.disponivel);
    return { modelos, padrao: marcado ? { modelo: marcado.ref, esforco: marcado.padrao } : null };
  }
  // Agente comum: os que rodam são exatamente os de opcoesDaConversa; os que faltam entram avisados, no lugar deles na ordem.
  const rodam = opcoesDaConversa(env, precos, { claudeCode });
  const doNome = (nome) => rodam.find((m) => m.nome === nome);
  const faltando = (ref, nome, aviso) => itemDoSeletor({ ...MODELOS.find((m) => m.ref === ref), nome }, aviso);
  const ember = `opencode-go/${EMBER_ID}`;
  const modelos = juntarAvisos([
    doNome(NOMES_DO_SELETOR.deepseek) ? itemDoSeletor(doNome(NOMES_DO_SELETOR.deepseek)) : faltando(MODELOS[0].ref, NOMES_DO_SELETOR.deepseek, AVISO_SEM_CHAVE_DEEPSEEK),
    ...(FORA_DO_SELETOR.includes(ember) ? [] : [doNome(NOMES_DO_SELETOR.ember) ? itemDoSeletor(doNome(NOMES_DO_SELETOR.ember)) : faltando(ember, NOMES_DO_SELETOR.ember, AVISO_SEM_CHAVE_DEEPSEEK)]),
    doNome(NOMES_DO_SELETOR.claude) ? itemDoSeletor(doNome(NOMES_DO_SELETOR.claude), null, env) : faltando('anthropic/claude-sonnet-5-5', NOMES_DO_SELETOR.claude, AVISO_SEM_CLAUDE),
  ]);
  // Sem chave do gateway, o primeiro que roda (o Claude), como a tela já fazia.
  const primeiro = modelos.find((m) => m.disponivel);
  return { modelos, padrao: padraoDaConversa(env) ?? (primeiro ? { modelo: primeiro.ref, esforco: primeiro.padrao } : null) };
}
// Os três seletores que a tela pode precisar, pelo tipo do agente da conversa (estadoAgentes manda o `tipo`).
export const seletoresDosTipos = (opcoes) => Object.fromEntries(['comum', ...TIPOS_SO_CLAUDE_CODE].map((tipo) => [tipo, seletorDoTipo(tipo, opcoes)]));

// O aviso do topo da conversa: só quando nenhum modelo do seletor roda. O seletor só lista modelo com chave (opcoesDaConversa
// e a lista da esteira), então com o Claude Code logado o Claude está lá e não há o que avisar. `soClaudeCode`: agente que
// só roda no Claude Code (Desenvolvedor, Prospecção); a chave do gateway só conta para ele se for a do OpenCode.
export function avisoDeModelo(env = process.env, { claudeCode = false, soClaudeCode = false } = {}) {
  if (claudeCode) return null;
  if (soClaudeCode ? temClaudeCodeDeepseek(env) : provedoresConectados(env).length) return null;
  return conecteUmModelo(env);
}
// Escolha que veio do navegador: modelo da lista, com chave, e esforço que ele aceita. Sem escolha, o padrão.
export function escolhaDaConversa({ modelo, esforco } = {}, env = process.env) {
  if (modelo === undefined || modelo === null) {
    const padrao = padraoDaConversa(env);
    if (!padrao) throw Object.assign(new Error(conecteUmModelo(env)), { status: 503 });
    return padrao;
  }
  const m = MODELOS.find((x) => x.ref === modelo);
  if (!m || !temChave(m.ref, env)) throw Object.assign(new Error('Modelo indisponível.'), { status: 400 });
  const e = esforco ?? m.padrao;
  if (!m.esforcos.includes(e)) throw Object.assign(new Error('Esforço indisponível para esse modelo.'), { status: 400 });
  return { modelo: m.ref, esforco: e };
}

export function validarModelo(valor, { legado = false } = {}) {
  const permitido = ref => MODELOS.some(m => m.ref === ref) || legado && ref === 'deepseek/deepseek-v4.1-flash';
  if (!valor || typeof valor !== 'object' || Array.isArray(valor) || Object.keys(valor).some(k => !['primary', 'fallbacks', 'thinking'].includes(k)) || !permitido(valor.primary) || !Array.isArray(valor.fallbacks) || valor.fallbacks.length > 2 || valor.fallbacks.some(r => !permitido(r) || r === valor.primary) || new Set(valor.fallbacks).size !== valor.fallbacks.length) throw new Error('configuração de modelo inválida');
  if (valor.thinking !== undefined && (!valor.thinking || typeof valor.thinking !== 'object' || Array.isArray(valor.thinking) || Object.entries(valor.thinking).some(([ref, esforco]) => ![valor.primary, ...valor.fallbacks].includes(ref) || !MODELOS.find(m => m.ref === ref)?.esforcos.includes(esforco)))) throw new Error('esforço de modelo inválido');
  return { primary: valor.primary, fallbacks: [...valor.fallbacks], ...(valor.thinking ? { thinking: { ...valor.thinking } } : {}) };
}

// Config nativa: effort pertence a models[ref].params, fora de model.primary/fallbacks.
export function defaultsModelo(valor) {
  const { primary, fallbacks, thinking = {} } = validarModelo(valor, { legado: true });
  return { model: { primary, fallbacks }, models: Object.fromEntries(MODELOS.map(m => [m.ref, { params: { thinking: thinking[m.ref] ?? m.padrao } }])) };
}

const modelosDe = (provedor, extra) => MODELOS.filter(m => m.ref.startsWith(provedor + '/')).map(m => ({ id: m.ref.split('/')[1], name: m.nome, reasoning: true, ...extra(m) }));
// opencode-go: sobreposição do provider embutido (sem chave: a auth segue por OPENCODE_API_KEY).
// Declarar os modelos evita o "Unknown model" enquanto o catálogo remoto (limite de 5 s) não chega.
export const CATALOGO_MODELOS = {
  providers: {
    // Mesma base e compat do catálogo do plugin; a janela declarada é 400 mil (a API aceita 1 milhão) para a
    // compactação cair no mesmo ponto do opencode-go. O replay do reasoning_content é do plugin, pelo id.
    deepseek: { baseUrl: 'https://api.deepseek.com', api: 'openai-completions', models: modelosDe('deepseek', m => ({
      input: ['text'], contextWindow: m.contexto, maxTokens: 384000,
      compat: { supportsUsageInStreaming: true, supportsReasoningEffort: true, maxTokensField: 'max_tokens' },
    })) },
    anthropic: { models: modelosDe('anthropic', m => ({
      input: ['text', 'image'], contextWindow: m.contexto, maxTokens: 128000,
      thinkingLevelMap: { off: null, minimal: null, low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    })) },
    // O plugin opencode-go tira os níveis de pensamento de compat.supportedReasoningEfforts. Sem ele, trata o
    // modelo como raciocínio fixo (só "off"): o esforço do painel vira off e o reasoning_content é descartado.
    'opencode-go': { baseUrl: 'https://opencode.ai/zen/go/v1', api: 'openai-completions', models: modelosDe('opencode-go', m => ({
      input: m.imagem ? ['text', 'image'] : ['text'], contextWindow: m.contexto, maxTokens: m.ref.includes('deepseek') ? 384000 : 64000,
      ...(!m.fixo && { compat: { supportsReasoningEffort: true, supportedReasoningEfforts: m.esforcos.filter(e => e !== 'off') } }),
    })) },
  },
};

export function lerModelo(raiz) {
  try { return validarModelo(JSON.parse(readFileSync(arquivoModelo(raiz), 'utf8')), { legado: true }); }
  catch (e) { if (e.code === 'ENOENT') return validarModelo(MODELO_PADRAO, { legado: true }); throw new Error(`configuração de modelo inválida em ${relativo.modelo}`); }
}

export function salvarModelo(raiz, valor) {
  const modelo = validarModelo(valor);
  gravarAtomico(arquivoModelo(raiz), JSON.stringify(modelo, null, 2) + '\n');
  return modelo;
}
