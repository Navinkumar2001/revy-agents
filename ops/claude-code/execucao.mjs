// Roda o `claude` oficial sem terminal (`-p`), com saída em fluxo (stream-json), e entrega cada evento a quem chamou.
// Só o binário oficial, logado com a assinatura do dono. Nada de Agent SDK nem de chave de API da Anthropic (termos dela).
// A exceção é o `provedor` (Claude Code com DeepSeek do OpenCode Go): a chave é a do OpenCode e só vai para a base dele.
import { spawn, spawnSync } from "node:child_process";
import { contextoECache, criarFluxo, usoDoTranscript } from "./fluxo.mjs";
import { homedir, tmpdir } from "node:os";
import { closeSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { lideraGrupo, matarArvore } from "../comum/arvore.mjs";
import { COMPACTACAO, ambienteDoFilho, ambienteLivre, ambienteRestrito } from "./ambiente.mjs";
import { JANELA_DE_COMPACTACAO, modeloDoClaudeCode } from "../agente/modelo.mjs";
import { ambienteDoAjudante } from "../agente/ajudantes.mjs";
import { TEMPO_MAX_DO_TURNO_MS } from "./tempo-do-turno.mjs";
import { porQueNao } from "./so-na-pasta.mjs";

// Chaves de API no ambiente fariam o Claude Code cobrar da API em vez de usar a assinatura.
export const SEM_CHAVE = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN_API_KEY"];

// --restricted: ignora settings de user/project/local, confina as tools de arquivo às pastas de trabalho e só deixa
// uma pessoa aprovar escrita em settings/git/config de tools (sem terminal, ninguém: negado). --strict-mcp-config: nenhum MCP.
// As nossas regras entram só por --settings. Conversa só leitura (sem a liberação do dono): sem Bash nem escrita.
// Skill: as skills dos plugins de `pluginDirs` (superpowers, vendor/superpowers). Ela só carrega texto; o que a skill
// mandar fazer continua preso às outras tools e às permissões da sessão.
// ToolSearch: sem ela na lista, o Claude Code não adia as tools dos MCPs e manda o esquema de todas em cada chamada. Com as contas
// do Desenvolvedor eram 457 tools, uns 385 mil tokens por chamada (13 dez 2026); com ela, o esquema só entra quando a tool é usada.
// Ela só carrega esquema: quem autoriza a chamada continua sendo a permissão e o hook de aprovação.
export const TOOLS = "Bash,Read,Edit,Write,Glob,Grep,Skill,ToolSearch";
export const TOOLS_LEITURA = "Read,Glob,Grep,Skill,ToolSearch";
// Chat sem shell (app de desktop com `terminal: false` e `claudeSemTerminal`): as TOOLS menos o Bash. O --restricted prende
// Read/Edit/Write à worktree da conversa e à pasta do agente; web e conexões vêm pelos MCPs da entrada. `null` = o cálculo de sempre (argumentos).
export const TOOLS_SEM_SHELL = TOOLS.split(",").filter((t) => t !== "Bash").join(",");
export const toolsDoChat = ({ semShell = false, leitura = false, ajudantes = false } = {}) =>
  semShell ? `${leitura ? TOOLS_LEITURA : TOOLS_SEM_SHELL}${ajudantes ? ",Agent" : ""}` : null;
// Etapas da esteira (Desenvolvedor): um `claude` por etapa, stdin aberto, perguntas pelo protocolo de controle.
// Valores da sonda da Task 4 (PC, 2.1.341); a coluna da VPS está pendente: se mudar, muda aqui, numa linha.
// `manual`: o AskUserQuestion chega como control_request e o resto sai das regras do --settings.
export const MODO_DA_ESTEIRA = "manual";
// O `interrupt` termina o turno com um `result` (error_during_execution, is_error): conta como o da mensagem interrompida.
export const INTERRUPT_GERA_RESULT = true;
// Sonda Q3 (PC e VPS): uma `user` enviada com o turno rodando entra nesse mesmo turno (um `result` só, num_turns maior).
// Só ganha `result` próprio o pedido inicial e a primeira mensagem depois de um `interrupt`. O `result` traz
// `queued_turn_count`: num `result` comum ele manda (é o que o claude ainda tem na fila); sem o campo, vale a contagem.
export const TOOLS_ESTEIRA = `${TOOLS},AskUserQuestion,Agent`;
// Review e Segurança do card: só leitura, com ajudantes (que herdam a lista). Sem Bash, Edit, Write nem MCP, o processo não tem com que
// mudar o repo; quem grava o relatório é o servidor (site/servidor/claude-code.mjs, rodarEtapa).
export const TOOLS_CONFERENCIA = `${TOOLS_LEITURA},Agent`;
// Etapa do card do chat antes do plano aprovado: lê o repo e grava os arquivos do card, sem terminal (so-na-pasta.mjs).
export const TOOLS_DO_PLANO = "Read,Write,Edit,Glob,Grep,Skill,ToolSearch,AskUserQuestion,Agent";
// Rotina por evento (revisão de PR sem ninguém olhando): Bash (que passa pelo hook da rotina) e leitura, sem Edit nem Write.
// Read/Glob/Grep não passam por hook: quem os prende ao cwd e aos --add-dir é o --restricted (sonda de 15 dez, 2.1.347).
export const TOOLS_ROTINA = "Bash,Read,Glob,Grep,Skill,ToolSearch";
// Compactação automática de toda sessão do painel: perto de 400 mil tokens o Claude Code resume a conversa e segue. Sem isto ela só
// viria perto do 1M do modelo, e cada chamada relê o contexto inteiro. Modelo com janela menor usa a dele. Vai duas vezes: no
// --settings (autoCompactWindow, quem passar o seu valor ganha) e no ambiente (CLAUDE_CODE_AUTO_COMPACT_WINDOW, ambiente.mjs).
export const COMPACTAR_EM = JANELA_DE_COMPACTACAO;
// `ajudantes` (módulo `subagentes`): o chat ganha `Agent`, na escrita e no só leitura; a esteira já tem.
// `ferramentas`: a lista do --tools dada por quem chamou (a rotina), no lugar do cálculo por modo.
// `parciais` (só o chat do painel): a resposta chega em pedaços (`stream_event`), que o fluxo junta em eventos `parcial`.
// `entradaAberta` (o chat do painel): a entrada em stream-json, como na esteira, para a mensagem escrita no meio do turno entrar
// na próxima pausa; o resto (--restricted, dontAsk, tools) segue o do chat. `--replay-user-messages`: cada `user` que o claude lê
// volta no stdout (isReplay). Sonda de 20 dez 2026 (PC, 2.1.353): a do meio do turno volta só quando ele a lê, depois do
// tool_result do passo em curso, e não na hora em que chegou ao stdin. A esteira também pede o eco: a etapa do card corta o
// bloco e responde à mensagem do meio pela mesma leitura do chat (site/servidor/meio-do-turno.mjs).
export function argumentos({ sessao, primeira, settings, esforco, extraDirs = [], leitura = false, mcpConfig = null, pluginDirs = [], modelo = null, sistema = null, esteira = false, entradaAberta = false, ajudantes = false, ferramentas = null, parciais = false, soNaPasta = null, configDoRepo = true }) {
  return [
    "-p", ...(esteira || entradaAberta ? ["--input-format", "stream-json"] : []), "--output-format", "stream-json", "--verbose", ...(esteira || entradaAberta ? ["--replay-user-messages"] : []), ...(parciais ? ["--include-partial-messages"] : []),
    ...(esteira ? [] : ["--restricted"]), "--strict-mcp-config", ...(mcpConfig ? ["--mcp-config", typeof mcpConfig === "string" ? mcpConfig : JSON.stringify(mcpConfig)] : []),
    // O repo não é do motor: um hook ou uma permissão escritos nas settings dele valeriam aqui. Só as da conta entram.
    ...(soNaPasta || !configDoRepo ? ["--setting-sources", "user"] : []),
    "--tools", ferramentas ?? (esteira ? TOOLS_ESTEIRA : `${leitura ? TOOLS_LEITURA : TOOLS}${ajudantes ? ",Agent" : ""}`),
    ...pluginDirs.flatMap((d) => ["--plugin-dir", d]),
    ...(modelo ? ["--model", modelo] : []),
    ...(sistema ? ["--append-system-prompt", sistema] : []),
    ...(esteira ? ["--permission-prompts", "host", "--permission-prompt-tool", "stdio", "--permission-mode", MODO_DA_ESTEIRA] : ["--permission-mode", "dontAsk", "--permission-prompts", "none"]),
    "--settings", JSON.stringify({ autoCompactWindow: COMPACTAR_EM, ...settings }),
    ...(primeira ? ["--session-id", sessao] : ["--resume", sessao]),
    ...(esforco ? ["--effort", esforco] : []),
    ...extraDirs.flatMap((d) => ["--add-dir", d]),
  ];
}

// Modo restrito (rodadas da prospecção, que leem dado de terceiro): nenhuma tool interna (`--tools ""`), só o MCP da rodada
// (`--strict-mcp-config`) e só as tools dele (`--allowedTools`, e o deny de INTERNAS no --settings). Sem --add-dir,
// --plugin-dir nem --resume: cada rodada é uma sessão nova, com stdin fechado.
// Sonda da Task 9 (teste/sonda-restrita.mjs), PC 2.1.341 e VPS 2.1.332: o init lista só `mcp__rodada__eco`, modo dontAsk;
// hook, skill e .mcp.json da pasta e do CLAUDE_CONFIG_DIR ficam de fora (no PC, o --debug-file também não mostra busca
// de CLAUDE.md). Versão nova do claude: rodar a sonda de novo.
export function argumentosRestritos({ sessao, tools, mcpConfig, settings, sistema = null, esforco = null, modelo = null }) {
  return [
    "-p", "--output-format", "stream-json", "--verbose", "--restricted", "--strict-mcp-config", "--mcp-config", typeof mcpConfig === "string" ? mcpConfig : JSON.stringify(mcpConfig),
    // Sem comando de barra: um texto de lead que comece com `/` não dispara comando embutido.
    "--disable-slash-commands", "--tools", "", "--allowedTools", tools.join(","), "--permission-mode", "dontAsk", "--permission-prompts", "none",
    "--settings", JSON.stringify(settings), "--session-id", sessao,
    ...(modelo ? ["--model", modelo] : []),
    ...(sistema ? ["--append-system-prompt", sistema] : []),
    ...(esforco ? ["--effort", esforco] : []),
  ];
}

const TEM_SYSTEMD_RUN = existsSync("/usr/bin/systemd-run") || existsSync("/bin/systemd-run");

// Na VPS cada `claude` roda num scope do systemd do usuário: passou de MemoryMax, morre ele e não o gateway; com
// oom_score_adj 1000 ele é a primeira vítima se a máquina toda apertar (mesmo padrão de skills-qualidade.mjs).
// O `systemd-run --user` só acha o systemd com XDG_RUNTIME_DIR, então o env do systemd-run leva as duas variáveis do painel.
// O scope herda esse ambiente: se o do filho não tinha XDG_RUNTIME_DIR, o `env -u` tira de novo antes do claude.
// `teto` "0" ou vazio desliga. Fora do linux, sem systemd-run ou sem XDG_RUNTIME_DIR no ambiente do painel roda direto:
// sem essa variável o `systemd-run --user` falha, e uma conversa sem teto vale mais que todas falhando.
// Sonda única por processo do painel: se o systemd-run recusa o teto (delegação do controller de memória, MemorySwapMax, bus),
// todo turno falharia antes do exec. Falhou: avisa uma vez e passa a rodar direto, sem teto.
// Sem isto, um processo do scope morto por memória (o teste ou o Chrome que o claude abriu) faz o systemd parar o scope inteiro,
// com o claude junto (código 143, card 24). Assim morre só o que estourou, e o claude vê o comando falhar.
const OOM_SO_O_CULPADO = ["-p", "OOMPolicy=continue"];
let sondaSystemd = null;
export function reiniciarSondaSystemd() { sondaSystemd = null; }
export function sondarSystemdReal({ teto, envPainel }) {
  try {
    const r = spawnSync("systemd-run", ["--user", "--scope", "--quiet", "--collect", "-p", `MemoryMax=${teto}`, "-p", "MemorySwapMax=1G", ...OOM_SO_O_CULPADO, "--", "true"], { env: envPainel, encoding: "utf8", timeout: 10_000 });
    if (r && r.status === 0 && !r.error) return { ok: true };
    const motivo = (r?.error?.message || String(r?.stderr ?? "").trim().split("\n")[0] || `status ${r?.status}`);
    return { ok: false, motivo };
  } catch (e) { return { ok: false, motivo: e.message }; }
}
export function comandoDoClaude({ bin, binArgs = [], args = [], ambiente, teto, unidade, plataforma = process.platform, temSystemdRun = TEM_SYSTEMD_RUN, envPainel = process.env, sondar = sondarSystemdReal }) {
  const direto = { comando: bin, args: [...binArgs, ...args], env: ambiente };
  if (plataforma !== "linux" || !temSystemdRun || !teto || teto === "0" || !envPainel.XDG_RUNTIME_DIR) return direto;
  if (sondaSystemd === null) {
    const s = sondar({ teto, envPainel });
    const ok = s === true || s?.ok === true;
    sondaSystemd = ok;
    if (!ok) console.warn(`Claude Code: o systemd-run recusou o teto de memória (${s?.motivo ?? "sem detalhe"}); os claude rodam sem teto até reiniciar o painel.`);
  }
  if (!sondaSystemd) return direto;
  const tinhaSystemd = "XDG_RUNTIME_DIR" in ambiente;
  const env = { ...ambiente };
  for (const k of ["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"]) if (envPainel[k] !== undefined) env[k] = envPainel[k];
  return {
    comando: "systemd-run",
    args: ["--user", "--scope", "--quiet", "--collect", `--unit=${unidade}`, "--description=claude", "-p", `MemoryMax=${teto}`, "-p", "MemorySwapMax=1G", ...OOM_SO_O_CULPADO, "choom", "-n", "1000", "--",
      ...(tinhaSystemd ? [] : ["env", "-u", "XDG_RUNTIME_DIR", "-u", "DBUS_SESSION_BUS_ADDRESS"]), bin, ...binArgs, ...args],
    env,
  };
}

// `--description` fixo: sem ele a descrição da unidade é a linha de comando inteira, que leva o --mcp-config com segredo, e o journal registra.
// Scope do systemd: `systemctl --user stop` derruba tudo o que está no cgroup. Fora dele, a árvore de processos.
// O nome leva `.scope`: sem sufixo o systemctl procura um `.service` que não existe.
export function matarArvoreDoClaude({ filho, unidade, escopo, env, executar = spawnSync }) {
  if (escopo) { try { executar("systemctl", ["--user", "stop", `${unidade}.scope`], { env, timeout: 5_000, stdio: "ignore" }); } catch { /* o filho cai abaixo */ } }
  matarArvore(filho);
}

// Fim de uma etapa da esteira: o que o `claude` deixou vivo (MCP, Chromium do QA, servidor de dev) cai junto.
// Assíncrono (o `close` roda no laço do painel): `systemctl --user stop` com spawn e teto de 5 s. Fora do scope, no POSIX,
// o sinal vai para o grupo que o filho liderava; no Windows não há grupo nem systemd, e o taskkill síncrono não roda aqui.
// Nunca rejeita: devolve quando o systemctl sai, falha ou estoura o teto.
export function pararArvoreDoClaude({ filho, unidade, escopo, env, executar = spawn, plataforma = process.platform }) {
  if (escopo) {
    return new Promise((pronto) => {
      let p;
      try { p = executar("systemctl", ["--user", "stop", `${unidade}.scope`], { env, timeout: 5_000, stdio: "ignore", windowsHide: true }); } catch { return pronto(); }
      p.once("error", () => pronto());
      p.once("close", () => pronto());
    });
  }
  if (lideraGrupo(plataforma) && filho?.pid) { try { process.kill(-filho.pid, "SIGKILL"); } catch { /* o grupo já acabou */ } }
  return Promise.resolve();
}

// O transcript da sessão: <config>/projects/<cwd com tudo que não é letra ou número trocado por "-">/<sessão>.jsonl (o nome
// que o Claude Code dá à pasta); caminho longo demais ganha outro nome, e aí procura a sessão nas pastas de projects/.
// Lê só o fim (MAX_FIM_DO_TRANSCRIPT): a última chamada está lá. Qualquer falha devolve null: o medidor fica sem número.
const MAX_FIM_DO_TRANSCRIPT = 4 * 1024 * 1024;
export function contextoDoTranscript({ configDir, cwd, sessao }) {
  try {
    const projetos = join(configDir, "projects");
    const arquivo = `${sessao}.jsonl`;
    let caminho = join(projetos, String(cwd).replace(/[^a-zA-Z0-9]/g, "-"), arquivo);
    if (!existsSync(caminho)) caminho = readdirSync(projetos).map((d) => join(projetos, d, arquivo)).find((c) => existsSync(c));
    if (!caminho) return null;
    const fd = openSync(caminho, "r");
    try {
      const tamanho = fstatSync(fd).size, n = Math.min(tamanho, MAX_FIM_DO_TRANSCRIPT), buf = Buffer.alloc(n);
      readSync(fd, buf, 0, n, tamanho - n);
      const u = usoDoTranscript(buf.toString("utf8"));
      return u ? contextoECache(u) : null;
    } finally { closeSync(fd); }
  } catch { return null; }
}

// Onde está o transcript de uma sessão, para o log de quando o --resume não a acha: o caminho esperado (pasta do cwd) e, se não
// estiver lá, outra pasta de projects/ que tenha `<sessão>.jsonl`. Só diagnóstico: nenhuma decisão do turno depende disto.
export function ondeEstaASessao({ configDir, cwd, sessao }) {
  const projetos = join(configDir, "projects"), arquivo = `${sessao}.jsonl`;
  const esperado = join(projetos, String(cwd).replace(/[^a-zA-Z0-9]/g, "-"), arquivo);
  try {
    if (existsSync(esperado)) return `o transcript existe em ${esperado}`;
    if (!existsSync(projetos)) return `não há ${projetos}`;
    const achado = readdirSync(projetos).map((d) => join(projetos, d, arquivo)).find((c) => existsSync(c));
    return achado ? `o transcript está em ${achado}, não em ${esperado}` : `nenhum ${arquivo} em ${projetos} (esperado em ${esperado})`;
  } catch (e) { return `não consegui procurar o transcript (${e?.message ?? e})`; }
}

// Morto de fora (SIGKILL ou SIGTERM que o painel não mandou): na prática, falta de memória. O código sozinho não diz nada ao dono.
export const motivoDaSaida = (codigo) => (codigo === 137 || codigo === 143 || codigo === null
  ? "O computador encerrou o Claude no meio do trabalho, provavelmente por falta de memória. Tente de novo."
  : `o claude saiu com código ${codigo}`);

const cancelado = () => Object.assign(new Error("cancelado"), { cancelado: true });

// `binArgs` vai antes dos argumentos (os testes usam `node claude-falso.mjs`). O prompt vai pelo stdin: as flags
// de lista (--allowedTools <tools...>) engoliriam um prompt posicional.
// `modelo`: alias do card (--model); sem ele, `modeloDoClaudeCode()` (o Opus mais novo); com `provedor` os dois são ignorados.
// `provedor` ({ baseUrl, chave, modelo }): o Claude Code fala com outra API no formato da Anthropic (OpenCode Go). A chave
// entra depois da limpeza do SEM_CHAVE e o token OAuth do painel sai, para nada cair na assinatura por engano.
// `esteira`: o prompt vai como linha `user` e o stdin fica aberto até o último `result` (contagem acima de rodar). `aoControle({ enviar, interromper })`
// recebe os dois comandos logo depois do spawn. `silencioMax`: sem linha no stdout por esse tempo, o filho morre; o relógio
// fica parado enquanto uma pergunta espera resposta (`aoPergunta({ id, perguntas })` devolve `{ answers }` ou null).
// Na esteira, o `close` chama `parar` uma vez e só resolve ou rejeita depois dele: quem chamou recebe a etapa com o scope
// já parado. `matar` (síncrono) segue para o corte e o cancelamento.
// `restrito` + `tools`: argumentosRestritos e ambienteRestrito (cwd = pasta da rodada, com `tmp/`); vale o `tempoMax`.
// `soNaPasta` (a esteira, card do chat antes do plano aprovado): a pasta do card, a única em que se grava; terminal e rede são negados.
// `configDoRepo: false` (card num repo que não é da casa): nada do .claude/ do repo vale, só o CLAUDE.md e as regras dele, como texto.
// `entradaAberta` (o chat do painel): o mesmo stdin aberto e o mesmo `aoControle({ enviar, interromper })` da esteira, com o
// relógio, as permissões e o fechamento do chat. `enviar(texto, id)`: quando o claude lê aquela mensagem, `aoLida(id)`.
// Pergunta de permissão (`can_use_tool`) não vem no dontAsk do chat; se vier, é negada: só a esteira responde a elas.
// Turno respondido (esteira ou entrada aberta: chegou o último `result` e o stdin fechou) com o processo ainda vivo: o claude
// espera uma tarefa em segundo plano que ninguém vai ler. Depois de `esperaDoFechamento` a árvore para e a resposta vai; o
// `tempoMax` ou o silêncio que pegam esse processo também entregam. Corte no meio do turno segue falhando.
export function rodar({ bin, binArgs = [], cwd, texto, sessao, primeira, settings, esforco, extraDirs, leitura = false, livre = false, mcpConfig = null, pluginDirs = [], provedor = null, modelo = null, sistema = null, ajudantes = false, ferramentas = null, parciais = false, soNaPasta = null, configDoRepo = true, sinal, aoEvento = () => {}, aoSessao = () => {}, env = {}, esteira = false, entradaAberta = false, aoLida = () => {}, aoPergunta = null, aoControle = () => {}, aoProcesso = () => {}, silencioMax = 30 * 60_000, tempoMax = TEMPO_MAX_DO_TURNO_MS, matar = matarArvoreDoClaude, parar = pararArvoreDoClaude, esperaDoFechamento = 10_000, teto = process.env.CLAUDE_MEMORIA_MAX ?? "2500M", temSystemdRun = TEM_SYSTEMD_RUN, restrito = false, tools = [] }) {
  return new Promise((ok, falha) => {
    if (sinal?.aborted) return falha(cancelado());
    if (restrito && (esteira || entradaAberta)) return falha(new Error("o modo restrito não roda como esteira"));
    // Stdin em stream-json, com o controle e o eco das mensagens lidas: a esteira e o chat com entrada aberta.
    const emFluxo = esteira || entradaAberta, comEco = emFluxo;
    // TMPDIR/TEMP do ambiente restrito apontam para <pasta>/tmp: a pasta precisa existir antes do claude subir.
    if (restrito) { try { mkdirSync(join(cwd, "tmp"), { recursive: true }); } catch (e) { return falha(e); } }
    // Ambiente por allowlist (ambiente.mjs): nada do .env nem GH_TOKEN. `env` são só os extras explícitos de quem chamou.
    // `livre` (conversa liberada, sem sandbox): o ambiente inteiro do painel e a home como pasta de trabalho extra.
    // `restrito` (rodadas da prospecção): o ambiente mínimo de ambienteRestrito; de `env` só vale a pasta da conta, e
    // `livre`, `extraDirs`, `pluginDirs` e a home não entram.
    const ambiente = restrito
      ? ambienteRestrito(process.env, { pasta: cwd, provedor, configDir: env?.CLAUDE_CONFIG_DIR })
      : { ...(livre ? ambienteLivre(process.env) : ambienteDoFilho(process.env)), ...env };
    if (!restrito) {
      for (const k of SEM_CHAVE) delete ambiente[k];
      // O card sobe cópias da app para testar, e a do próprio painel herdava o banco de verdade (card 25). Quem precisa dele (MCP e
      // hook do brain) lê do .env do workspace.
      // O workspace do painel também não: os testes do repo do card o leriam no lugar do deles e cairiam à toa (cards 29 e 30).
      if (esteira) for (const k of ["BRAIN_DB_URL", "BRAIN_WORKSPACE", "BRAIN_RAIZ"]) delete ambiente[k];
      // Com a pasta de uma conta, o login é o dela: um token OAuth do painel ganharia da pasta e rodaria tudo numa conta só.
      if (env?.CLAUDE_CONFIG_DIR) delete ambiente.CLAUDE_CODE_OAUTH_TOKEN;
      if (provedor) {
        delete ambiente.CLAUDE_CODE_OAUTH_TOKEN;
        ambiente.ANTHROPIC_BASE_URL = provedor.baseUrl;
        ambiente.ANTHROPIC_API_KEY = provedor.chave;
        // O Claude Code não conhece o id do modelo e assumiria 1M: a janela real vai pela variável da doc (model-config).
        if (provedor.janela) ambiente.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(provedor.janela);
        Object.assign(ambiente, ambienteDoAjudante(provedor));
      }
    }
    // Sem as settings do repo o claude também deixa de ler o CLAUDE.md dele: com a pasta em --add-dir e esta variável ele volta (só o
    // texto; hook, permissão, MCP, skill e ajudante do repo seguem de fora). Medido no 2.1.358.
    const soOTexto = !configDoRepo && !soNaPasta && !restrito;
    if (soOTexto) ambiente.CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD = "1";
    // Depois dos extras de quem chamou: nenhum `env` tira a compactação dos 400 mil.
    Object.assign(ambiente, COMPACTACAO);
    let filho;
    const unidade = `brain-claude-${randomUUID()}`;
    // O --mcp-config leva o token da Composio: no argv qualquer processo da máquina o lê pelo `ps`. Vai num arquivo
    // 0600 dentro de uma pasta 0700 própria, que some quando o claude sai (ou não chega a nascer).
    let pastaMcp = null;
    const limparMcp = () => { if (pastaMcp) { try { rmSync(pastaMcp, { recursive: true, force: true }); } catch { /* o tmp limpa */ } pastaMcp = null; } };
    let mcpArquivo = null;
    if (mcpConfig) {
      try {
        pastaMcp = mkdtempSync(join(tmpdir(), "brain-mcp-"));
        mcpArquivo = join(pastaMcp, "mcp.json");
        writeFileSync(mcpArquivo, JSON.stringify(mcpConfig), { mode: 0o600 });
      } catch (e) { limparMcp(); return falha(e); }
    }
    // Sem provedor e sem modelo pedido, o Opus mais novo (modeloDoClaudeCode); com provedor, só o modelo dele.
    const modeloDoTurno = provedor ? (provedor.modelo ?? null) : (modelo ?? modeloDoClaudeCode());
    const comando = comandoDoClaude({
      bin, binArgs, teto, unidade, temSystemdRun, ambiente,
      args: restrito
        ? argumentosRestritos({ sessao, tools, mcpConfig: mcpArquivo, settings, sistema, esforco, modelo: modeloDoTurno })
        : argumentos({ sessao, primeira, settings, esforco, extraDirs: [...(extraDirs ?? []), ...(soOTexto ? [cwd] : []), ...(livre ? [homedir()] : [])], leitura, esteira, entradaAberta, mcpConfig: mcpArquivo, pluginDirs, modelo: modeloDoTurno, sistema, ajudantes, ferramentas, parciais, soNaPasta, configDoRepo }),
    });
    try { filho = spawn(comando.comando, comando.args, { cwd, env: comando.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: lideraGrupo() && comando.comando !== "systemd-run" }); } catch (e) { limparMcp(); return falha(e); }
    // Sem scope (desktop): o pid vai para quem precisa achar este claude se o painel cair (retomar-chat.mjs). No scope a subida
    // do painel já para todos (pararEscoposOrfaos).
    if (comando.comando !== "systemd-run" && filho?.pid) { try { aoProcesso({ pid: filho.pid }); } catch { /* só não fica registrado */ } }
    const fluxo = criarFluxo({ cwd, turnos: esteira, modeloDoAjudante: provedor?.modelo ?? null, trace: true, parciais });
    let cortado = null, entradaFechada = false, resto = "", erros = "", terminou = false, abortado = false, respondido = false, folga = null;
    const fim = (f) => { if (terminou) return; terminou = true; limparMcp(); clearTimeout(relogio); clearTimeout(total); clearTimeout(folga); sinal?.removeEventListener("abort", aoAbortar); f(); };
    // Só rejeita quando o filho já morreu: a próxima mensagem não começa com o anterior ainda mexendo na worktree.
    const matarTudo = () => matar({ filho, unidade, escopo: comando.comando === "systemd-run", env: comando.env });
    const aoAbortar = () => { abortado = true; matarTudo(); };
    // Estourou o relógio: mata a árvore e só rejeita depois do `close` (a próxima mensagem não começa com o filho
    // ainda mexendo na worktree); se o `close` nunca vier, rejeita depois de `esperaDoFechamento`. Turno já respondido
    // não rejeita: entrega o resultado (decidir).
    const cortar = (msg) => {
      if (terminou || cortado) return;
      cortado = msg;
      matarTudo();
      setTimeout(() => fim(() => { if (!respondido) return falha(new Error(msg)); try { decidir(null); } catch (e) { falha(e); } }), esperaDoFechamento).unref();
    };
    // `pendentes`: quantos `result` ainda vêm. `interrompendo`: mandou `interrupt` e o result dele ainda não chegou.
    let relogio = null, perguntasAbertas = 0, pendentes = emFluxo ? 1 : 0, interrompendo = false, contouDepois = false;
    // Com eco: as `user` mandadas e ainda não lidas, na ordem ({ id, texto }; o pedido vai sem id). O eco é casado pelo texto, e
    // não só pela ordem: um eco que não é de nenhuma delas (o histórico de um --resume, por exemplo) não marca a errada.
    const aLer = [{ id: null, texto }];
    // Com eco: as do dono lidas depois do último `result` de turno (o do interrupt não conta: a mandada junto abre o turno
    // seguinte), que estão num turno ainda sem `result`. O processo que morre antes dele não respondeu a elas: voltam em
    // `semResposta`, para o painel as tratar como não lidas.
    let lidasSemResult = [];
    // Esteira: só o silêncio (sem teto de relógio). Demais usos: teto de relógio como sempre, sem silêncio.
    const armar = () => {
      if (!esteira || cortado) return;
      clearTimeout(relogio);
      if (terminou || perguntasAbertas > 0) return;
      relogio = setTimeout(() => cortar("o Claude Code ficou 30 min sem responder"), silencioMax);
    };
    const total = esteira ? null : setTimeout(() => cortar("o Claude Code passou do tempo máximo"), tempoMax);
    sinal?.addEventListener("abort", aoAbortar, { once: true });
    let avisouSessao = false;
    const escrever = (o) => { if (!filho.stdin.destroyed && filho.stdin.writable) filho.stdin.write(JSON.stringify(o) + "\n"); };
    const usuario = (t) => escrever({ type: "user", message: { role: "user", content: t } });
    const responder = (id, resposta) => escrever({ type: "control_response", response: { subtype: "success", request_id: id, response: resposta } });
    const aoPedido = async (o) => {
      const id = o.request_id, r = o.request ?? {}, input = r.input ?? {};
      if (r.tool_name !== "AskUserQuestion") {
        const motivo = soNaPasta ? porQueNao(soNaPasta, r.tool_name, input) : null;
        return responder(id, motivo ? { behavior: "deny", message: motivo } : { behavior: "allow", updatedInput: input });
      }
      perguntasAbertas++; armar();
      let resp = null;
      try { resp = aoPergunta ? await aoPergunta({ id, perguntas: input.questions }) : null; } catch { resp = null; }
      perguntasAbertas--; armar();
      // Abortado (preempção, prazo, cancelar): nada vai ao stdin de um processo que está morrendo.
      if (terminou || abortado || sinal?.aborted) return;
      responder(id, resp?.answers ? { behavior: "allow", updatedInput: { ...input, answers: resp.answers } } : { behavior: "deny", message: "o dono não respondeu" });
    };
    // Só a esteira e o chat com entrada aberta têm controle: a linha é lida uma vez para achar `control_request`, o eco e `result`.
    const controle = (l) => {
      if (!emFluxo || !l) return;
      let o; try { o = JSON.parse(l); } catch { return; }
      if (o?.type === "control_request" && o.request?.subtype === "can_use_tool") {
        if (esteira) aoPedido(o); else responder(o.request_id, { behavior: "deny", message: "sem perguntas de permissão nesta sessão" });
      } else if (comEco && o?.type === "user" && o.isReplay === true) {
        const c = o.message?.content, i = aLer.findIndex((m) => m.texto === c);
        const id = i >= 0 ? aLer.splice(i, 1)[0].id : null;
        if (id !== null) {
          lidasSemResult.push(id);
          try { aoLida(id); } catch { /* quem chamou não derruba o turno */ }
        }
      } else if (o?.type === "result") {
        const fila = typeof o.queued_turn_count === "number" ? o.queued_turn_count : null;
        const doInterrupt = interrompendo && INTERRUPT_GERA_RESULT;
        interrompendo = false; contouDepois = false;
        if (!doInterrupt) lidasSemResult = [];
        pendentes--;
        // Result comum com o campo: o claude diz o que falta. Result do interrupt: a mensagem mandada junto talvez ainda
        // não tenha sido lida, então o campo só pode segurar o stdin aberto, nunca fechar antes da contagem.
        if (fila !== null) pendentes = doInterrupt ? Math.max(pendentes, fila) : fila;
        if (pendentes <= 0 && !entradaFechada) {
          entradaFechada = true; respondido = true; filho.stdin.end();
          folga = setTimeout(() => cortar("o Claude Code respondeu e não saiu"), esperaDoFechamento);
        }
      }
    };
    // --resume de sessão com tarefa em segundo plano que morreu com o processo anterior: antes de ler o pedido, o claude abre um
    // turno vazio para o aviso dela e dá um `result` só dele (`origin.kind: "task-notification"`). Não é a resposta ao pedido: não
    // conta nem vai ao fluxo. Fechar ali cortava o turno de verdade no `esperaDoFechamento`.
    const avisoDeTarefa = (l) => {
      if (!emFluxo || !aLer.some((m) => m.id === null) || !l.includes('"task-notification"')) return false;
      try { const o = JSON.parse(l); return o?.type === "result" && o.origin?.kind === "task-notification"; } catch { return false; }
    };
    const emitir = (l) => { if (avisoDeTarefa(l)) return; controle(l); const eventos = fluxo.linha(l); if (!avisouSessao && fluxo.sessao()) { avisouSessao = true; try { aoSessao(fluxo.sessao()); } catch { /* idem */ } } for (const e of eventos) { try { aoEvento(e); } catch { /* o painel não derruba o turno */ } } };
    filho.stdout.setEncoding("utf8");
    filho.stdout.on("data", (p) => { armar(); resto += p; let i; while ((i = resto.indexOf("\n")) >= 0) { emitir(resto.slice(0, i)); resto = resto.slice(i + 1); } });
    filho.stderr.on("data", (p) => { erros = (erros + p).slice(-2000); });
    filho.on("error", (e) => fim(() => falha(e)));
    // Parado depois de um `result` (turno anterior): o que o processo já gastou vai no erro, e a esteira conta o processo.
    const comGasto = (e) => { const g = fluxo.resultado().gasto; return g ? Object.assign(e, { gasto: g }) : e; };
    const decidir = (codigo) => {
      if (abortado) return falha(comGasto(cancelado()));
      if (cortado && !respondido) return falha(comGasto(new Error(cortado)));
      emitir(resto);
      const r = fluxo.resultado();
      // Sem `result`, mas com o limite da assinatura recusado no fluxo: o erro leva o limite para o painel dizer quando volta.
      const comLimite = (e) => (r.limite ? Object.assign(e, { limite: r.limite, ...(r.janelas && { janelas: r.janelas }) }) : e);
      if (!r.completo && codigo !== 0) return falha(comLimite(new Error(erros.trim().split("\n").pop() || motivoDaSaida(codigo))));
      if (!r.completo) return falha(comLimite(new Error("o fluxo do Claude Code acabou sem resultado")));
      // Provedor sem usage por chamada no fluxo (DeepSeek): o contexto da última chamada vem do transcript, já fechado.
      if (r.uso && r.uso.contexto === null) {
        const doTranscript = contextoDoTranscript({ configDir: comando.env.CLAUDE_CONFIG_DIR || join(comando.env.HOME || homedir(), ".claude"), cwd, sessao: r.sessao ?? sessao });
        if (doTranscript?.contexto) r.uso = { ...r.uso, ...doTranscript };
      }
      // Turno aberto por mensagem do dono depois de um `result` e cortado antes do dele (o processo morreu): o `result` que o
      // fluxo guarda é o anterior, e a resposta seria a de antes, calada sobre a mensagem. Ela volta como sem resposta.
      if (comEco && lidasSemResult.length) r.semResposta = [...lidasSemResult];
      ok(r);
    };
    filho.on("close", (codigo) => fim(() => {
      if (!esteira) return decidir(codigo);
      let parado;
      try { parado = Promise.resolve(parar({ filho, unidade, escopo: comando.comando === "systemd-run", env: comando.env })); } catch { parado = Promise.resolve(); }
      parado.catch(() => {}).then(() => { try { decidir(codigo); } catch (e) { falha(e); } });
    }));
    filho.stdin.on("error", () => {});
    if (!emFluxo) filho.stdin.end(texto);
    else {
      usuario(texto);
      try {
        aoControle({
          // Com o turno rodando a mensagem entra nele e não conta; depois do `interrupt` a primeira abre turno próprio.
          enviar: (t, id = null) => {
            if (entradaFechada || terminou) return false;
            if (interrompendo && !contouDepois) { pendentes++; contouDepois = true; }
            usuario(t); if (comEco) aLer.push({ id, texto: t }); return true;
          },
          interromper: () => {
            if (entradaFechada || terminou) return;
            if (!INTERRUPT_GERA_RESULT) pendentes--;
            interrompendo = true; contouDepois = false;
            escrever({ type: "control_request", request_id: `interromper-${randomUUID()}`, request: { subtype: "interrupt" } });
          },
        });
      } catch { /* quem chamou não derruba o filho */ }
    }
    armar();
  });
}
