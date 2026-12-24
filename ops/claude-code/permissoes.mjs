// Permissões de uma sessão do Claude Code (vão em --settings). Sem terminal ninguém responde a pedido de permissão
// (--permission-prompts none, --permission-mode dontAsk): o que não está em `allow` é negado e o Claude diz o que precisaria.
// `deny` ganha de `allow`. O commit e o push são do servidor (ciclo.mjs): o Claude só edita, então nenhuma sessão
// commita nem empurra no modo restrito. Toda conversa liberada (repo só leitura inclusive) roda sem sandbox, com shell livre
// (decisão do dono, 01 dez 2026; repo só leitura liberado também): sem deny e sem hook; o servidor ainda commita ao fim (ciclo.mjs).
import { join } from "node:path";
import { argumentoDoHook, listaSoLeitura, nomeDaPasta } from "./so-leitura.mjs";
import { TIMEOUT_DO_HOOK_S } from "./aprovacao-espera.mjs";

// Conversa liberada (qualquer repo, só leitura incluso): qualquer Bash, sem deny nem hook (sem sandbox, decisão do dono, 01 dez 2026).
const LIVRE = ["Read", "Glob", "Grep", "Edit", "Write", "Bash"];
// Repo só leitura: só as tools de leitura (a sessão nem tem Bash: execucao.mjs). git log/show/diff aceitam --output, então não entram.
const SOMENTE_LEITURA = ["Read", "Glob", "Grep"];
// Nunca ler o ambiente do processo nem a config do gh/claude.
const SEM_SEGREDO = ["Bash(*/proc/*)", "Read(//proc/**)", "Bash(*.config/gh*)", "Read(//**/.config/gh/**)",
  // A sessão do WhatsApp pessoal (ops/conexoes/whatsapp-pessoal/comum.mjs): quem tem esses arquivos tem o WhatsApp da pessoa.
  "Bash(*whatsapp-pessoal*sessoes*)", "Bash(*whatsapp-pessoal*servico.json*)", "Read(//**/whatsapp-pessoal/*/sessoes/**)", "Read(//**/whatsapp-pessoal/*/servico.json)"];

// Flags de git que gravam arquivo ou executam programa externo, em qualquer subcomando. Só no git: `jest --outputFile` passa.
const GIT_ESCREVE = ["Bash(git *--output*)", "Bash(git *--ext-diff*)", "Bash(git *--textconv*)", "Bash(git * -o *)", "Bash(git -o *)"];
// O commit é do servidor, como o dono (só no modo restrito: conversa só leitura).
const NUNCA_COMMIT = ["Bash(git add*)", "Bash(git commit*)", "Bash(git * add*)", "Bash(git * commit*)"];
const NUNCA_PUSH = ["Bash(git push:*)", "Bash(git push*)", "Bash(git * push*)", "Bash(gh pr merge:*)", "Bash(gh repo delete:*)", "Bash(gh repo archive:*)"];
// Dentro de um repo só leitura: nenhum gh, push em qualquer forma (inclusive embrulhado), nada de mexer no remoto.
const DO_SO_LEITURA = ["Bash(*git*push*)", "Bash(gh:*)", "Bash(*gh *)", "Bash(*api.github.com*)", "Bash(git remote:*)", "Bash(git config:*)", "Bash(git * remote*)", "Bash(git * config*)"];

// `escrita`: a conversa foi liberada pelo dono (padrão: não, só leitura). Liberada = shell livre em qualquer repo
// (LIVRE, sem deny nem hook). O repo só leitura segue com o deny dele e o hook.
// `soLeitura`: a lista do cliente (repos.soLeitura). Cada pasta dela fica sem Edit, e a lista vai ao hook pelo comando.
// Ferramentas do Playwright MCP que rodam Node ou leem arquivo local: o --caps só soma, então o corte é aqui.
// run_code_unsafe executa JS no processo do MCP; file_upload e drop (paths) mandam qualquer arquivo da VPS para uma página.
export const NAVEGADOR_NEGADO = ["mcp__navegador__browser_run_code_unsafe", "mcp__navegador__browser_file_upload", "mcp__navegador__browser_drop"];

// Um padrão por servidor de conta (composio e logins diretos): a Task 1.5 liga o hook de aprovação neles, todos.
export const padroesDeConexao = (conexoes) => (Array.isArray(conexoes) ? conexoes : []).map((n) => `mcp__${n}__*`);

const escaparRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const aspas = (s) => `"${s}"`;

// Hook de aprovação das conexões (Task 1.5): casa todo servidor de conta (composio e logins diretos), nos dois modos.
// Sem `aprovacao`, qualquer conexão lança: a escrita nunca fica sem o "sim". Os argumentos vão no comando, não na entrada do hook.
// `navegador`: o do chat passa também pelo hook, que só pergunta quando o agente age sozinho. O próprio da etapa do card (QA), sem login de ninguém, fica de fora.
function hookDeAprovacao({ conexoes, navegador, aprovacao, node }) {
  if (!conexoes.length && !(navegador && aprovacao)) return null;
  if (!aprovacao?.script || !Array.isArray(aprovacao.args)) throw new Error("composio sem hook de aprovação");
  const args = [...aprovacao.args, "--conexoes", conexoes.join(",")];
  const matcher = `mcp__(?:${[...conexoes, ...(navegador ? ["navegador"] : [])].map(escaparRegex).join("|")})__.*`, cmd = `${aspas(node)} ${aspas(aprovacao.script)} ${args.map(aspas).join(" ")}`;
  return {
    PreToolUse: { matcher, hooks: [{ type: "command", command: `${cmd} || exit 2`, timeout: TIMEOUT_DO_HOOK_S }] },
    PostToolUseFailure: { matcher, hooks: [{ type: "command", command: cmd }] }, // acerta o registro de uso
  };
}

// Ajudantes (módulo `subagentes`): `ajudantes-hook.mjs` conta os `Agent` abertos por conversa, antes e depois de cada um.
// No `init` a tool vem como `Task` e no `tool_use` como `Agent` (sonda do card 4): o matcher pega as duas.
// `ajudantes.limite` (só a etapa do card): vai ao hook em `--limite`; sem ele o hook usa o LIMITE do chat.
function hooksDosAjudantes({ ajudantes, node }) {
  if (!ajudantes) return {};
  const cmd = [node, ajudantes.script, "--pasta", ajudantes.pasta, ...(ajudantes.limite ? ["--limite", String(ajudantes.limite)] : [])].map(aspas).join(" ");
  const h = (command) => [{ matcher: "Agent|Task", hooks: [{ type: "command", command }] }];
  return { PreToolUse: h(`${cmd} || exit 2`), PostToolUse: h(cmd), PostToolUseFailure: h(cmd) };
}

// `ajudantes` ({ script, pasta, limite? }) ou null: com ele, `Agent` entra no allow e o hook dos ajudantes entra nos dois modos.
export function configuracaoDaSessao({ repoTravado = false, soLeitura = [], escrita = false, navegador = false, vigiaNavegador = false, prospeccao = false, aprende = false, rotina = false, equipe = false, pesquisa = false, conexoes = [], aprovacao = null, ajudantes = null, node, script, reposDir }) {
  const lista = Array.isArray(conexoes) ? conexoes : [];
  const extras = [...(navegador ? ["mcp__navegador__*"] : []), ...(prospeccao ? ["mcp__prospeccao__*"] : []), ...(aprende ? ["mcp__memoria__aprender"] : []), ...(rotina ? ["mcp__rotina__propor_cron", "mcp__rotina__crons"] : []), ...(equipe ? ["mcp__equipe__perguntar_ao_agente"] : []), ...(pesquisa ? ["mcp__pesquisa__web_search", "mcp__pesquisa__web_fetch"] : []), ...(ajudantes ? ["Agent"] : []), ...padroesDeConexao(lista)];
  const hookConexao = hookDeAprovacao({ conexoes: lista, navegador: navegador && vigiaNavegador, aprovacao, node });
  const aj = hooksDosAjudantes({ ajudantes, node });
  const pre = [...(hookConexao ? [hookConexao.PreToolUse] : []), ...(aj.PreToolUse ?? [])];
  const falha = [...(hookConexao ? [hookConexao.PostToolUseFailure] : []), ...(aj.PostToolUseFailure ?? [])];
  const depois = { ...aj, ...(falha.length && { PostToolUseFailure: falha }) };
  if (escrita) return { permissions: { allow: [...LIVRE, ...extras], deny: navegador ? NAVEGADOR_NEGADO : [] }, ...(pre.length && { hooks: { ...depois, PreToolUse: pre } }) };
  const listaSL = listaSoLeitura(soLeitura);
  const semEdit = listaSL.map((s) => {
    const ub = join(reposDir, nomeDaPasta(s)).replace(/\\/g, "/");
    return `Edit(${ub.startsWith("/") ? `/${ub}` : ub}/**)`; // `//` = absoluto na sintaxe de regras do Claude Code
  });
  const doUB = repoTravado ? DO_SO_LEITURA : [];
  const deny = [...NUNCA_PUSH, ...NUNCA_COMMIT, ...GIT_ESCREVE, ...SEM_SEGREDO, ...semEdit, ...doUB, "Edit", "Write", "Bash", ...(navegador ? NAVEGADOR_NEGADO : [])];
  return {
    permissions: { allow: [...SOMENTE_LEITURA, ...extras], deny },
    hooks: { ...depois, PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: `"${node}" "${script}"${argumentoDoHook(listaSL)} || exit 2` }] }, ...pre] },
  };
}

// Etapa que só confere (Review e Segurança do card): segunda trava do TOOLS_CONFERENCIA (execucao.mjs), que já tira da sessão toda tool
// que escreve ou roda comando. O `deny` ganha do `allow` e do sim automático da esteira, e vale também nos ajudantes.
// `mcp__*`: o --strict-mcp-config não segura as tools que um plugin da conta registra (visto com o claude de verdade, 23 dez 2026).
export function configuracaoDaConferencia({ ajudantes = null, node }) {
  const aj = hooksDosAjudantes({ ajudantes, node });
  return {
    permissions: { allow: ["Read", "Glob", "Grep", ...(ajudantes ? ["Agent"] : [])], deny: ["Bash", "PowerShell", "Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "mcp__*", ...SEM_SEGREDO.filter((r) => r.startsWith("Read("))] },
    ...(ajudantes && { hooks: aj }),
  };
}

// Onde o motor e a conta guardam token, em qualquer pasta do servidor. As skills da conta (~/.claude/skills) seguem legíveis.
const SEM_TOKEN_DO_MOTOR = ["Read(//**/.env)", "Read(//**/.env.*)", "Read(//**/.credentials.json)", "Read(//**/.claude.json)", "Read(~/.claude.json)", "Read(~/.claude/projects/**/*.jsonl)", "Read(//**/.ssh/**)", "Read(~/.ssh/**)",
  "Read(//**/.git-credentials)", "Read(//**/.netrc)", "Read(//**/_netrc)", "Read(//**/GitHub CLI/**)", "Read(//**/.openclaw/**)", "Read(//**/brain-mcp-*/**)", "Read(//**/canal-interno.json)", "Read(//dev/fd/**)"];

// O chat do Desenvolvedor que cuida das tarefas: só lê, e as mudanças vão para a equipe pelas tools tarefa_*. O `deny` ganha do `allow` e
// vale também nos ajudantes. As conexões seguem com o hook de aprovação que já vinha na sessão. O `Read` do allow abre o servidor inteiro:
// `estado/` e `config/` da `raiz` são do sistema (PASTAS_INTERNAS, ops/comum/caminhos.mjs) e guardam os tokens do motor.
export function configuracaoDoChatDeTarefas({ raiz, ...sessao }) {
  const base = configuracaoDaSessao({ ...sessao, escrita: false }), daRaiz = ["estado/**", "config/**", ".env"].map((p) => `Read(${dentroDe(raiz)}/${p})`);
  return { ...base, permissions: { allow: [...base.permissions.allow, "mcp__tarefas__*"], deny: [...new Set([...base.permissions.deny, "PowerShell", "NotebookEdit", ...SEM_TOKEN_DO_MOTOR, ...daRaiz])] } };
}

// Etapa de um card do chat antes de o dono aprovar o plano: o pedido pode ter saído de um texto que o chat leu, e ninguém o confirmou. Sem
// terminal, rede nem MCP (uma conexão pode ter terminal remoto); gravar não está no allow: quem decide é so-na-pasta.mjs, no hook e no painel.
// `disableSkillShellExecution`: o texto de uma skill pode trazer comando para rodar ao abrir. A pasta do card fica em estado/, então aqui os
// arquivos com token são negados um a um.
export function configuracaoDoPlano({ ajudantes = null, node, hook, pasta, raiz }) {
  const aj = hooksDosAjudantes({ ajudantes, node }), daRaiz = ["estado/*.json", "estado/*.log", "estado/conexoes/**", "estado/delegacoes/**", "estado/backups/**", "estado/claude-code/**", "estado/turnos-do-chat/**", "config/**", ".env"];
  const trava = { matcher: "Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Monitor|WebFetch|WebSearch|mcp__.*", hooks: [{ type: "command", command: `${[node, hook, "--pasta", pasta].map(aspas).join(" ")} || exit 2` }] };
  return {
    permissions: {
      allow: ["Read", "Glob", "Grep", ...(ajudantes ? ["Agent"] : [])],
      deny: ["Bash", "PowerShell", "NotebookEdit", "WebFetch", "WebSearch", "mcp__*", ...SEM_SEGREDO.filter((r) => r.startsWith("Read(")), ...SEM_TOKEN_DO_MOTOR, ...daRaiz.map((p) => `Read(${dentroDe(raiz)}/${p})`)],
    },
    hooks: { ...aj, PreToolUse: [trava, ...(aj.PreToolUse ?? [])] },
    disableSkillShellExecution: true,
  };
}

// Sessão do `claude` de uma rotina por evento (revisão de PR sem ninguém olhando; Task 2.3). Só leitura e Bash, e o Bash passa
// por `rotina-hook.mjs` (classificar): leitura passa, o resto pede o "sim" do dono ou nega. `deny` ganha de `allow`.
// Read/Glob/Grep não entram em `allow`: a leitura no cwd e nos --add-dir já vale, e um `Read` solto abriria o servidor todo.
// `args` é um objeto com os argumentos do hook; a função cita cada valor (o `sh -c` do hook não pode ler nada deles).
// `args.raiz` é o workspace: o `config/` dele fica negado.
// O claude da rotina tem o GH_TOKEN no ambiente. Read/Glob/Grep não passam pelo hook: o --restricted já os prende ao cwd e aos
// --add-dir (sonda de 15 dez, Claude Code 2.1.347: fora deles nega mesmo com allow). Estas regras são a segunda camada, para um
// --add-dir largo demais: nas duas formas (`//` absoluto com `**`, e `~`), que a sonda viu valerem para Read, Glob e Grep.
const SEM_SEGREDO_DA_ROTINA = ["Read(//**/.env)", "Read(//**/.env.*)", "Read(//**/.claude/**)", "Read(//**/.claude-contas/**)", "Read(//**/.ssh/**)",
  "Read(~/.claude/**)", "Read(~/.claude-contas/**)", "Read(~/.ssh/**)", "Read(~/.config/gh/**)", "Read(//**/GitHub CLI/**)", "Read(//dev/fd/**)",
  "Read(~/.git-credentials)", "Read(//**/.git-credentials)", "Read(~/.netrc)", "Read(//**/.netrc)",
  "Bash(*/.env)", "Bash(*/.env *)", "Bash(* .env)", "Bash(* .env *)", "Bash(.env*)", "Bash(*.claude/*)", "Bash(*.claude-contas*)", "Bash(*.ssh/*)",
  "Bash(*.git-credentials*)", "Bash(*.netrc*)", "Bash(*/dev/fd/*)"];
const SEM_REDE_E_AJUDANTE = ["WebFetch", "WebSearch", "Agent", "Task", "NotebookEdit"];
const SEM_TOKEN = ["Bash(gh auth*)", "Bash(*GH_TOKEN*)", "Bash(*GITHUB_TOKEN*)", "Bash(printenv*)", "Bash(env)"];

// Aspa simples POSIX: nada dentro dela é lido pelo shell ($(...), crase, ;, ", \). Recusa vazio e caractere de controle.
const aspaSimples = (v, nome) => {
  if (typeof v !== "string" || v === "" || /\p{Cc}/u.test(v)) throw new Error(`configuracaoDaRotina: ${nome} vazio, sem texto ou com caractere de controle`);
  return `'${v.replaceAll("'", "'\\''")}'`;
};
const ARGS_DA_ROTINA = ["raiz", "entrada", "sessao", "cron", "cwd", "cabeca", "repo", "pr"];
const ARGS_OPCIONAIS = new Set(["cabeca", "repo", "pr"]);

// Começo fixo do comando do hook: sem o token no ambiente (o hook só classifica e abre o pedido; não usa o GH_TOKEN que o
// claude da rotina herdou), o node, o script e a raiz. `rodarRotina` confere as settings contra ele.
export const prefixoDoHookDaRotina = ({ node, hook, raiz }) => `env -u GH_TOKEN -u GITHUB_TOKEN ${aspaSimples(node, "node")} ${aspaSimples(hook, "hook")} --raiz ${aspaSimples(raiz, "raiz")}`;

// `args`: objeto { raiz, entrada, sessao, cron, cwd, cabeca?, repo?, pr? }; a função monta `--k 'v'` em ordem fixa.
export function configuracaoDaRotina({ node, hook, args }) {
  if (!args || typeof args !== "object") throw new Error("configuracaoDaRotina: args é um objeto");
  const fora = Object.keys(args).find((k) => !ARGS_DA_ROTINA.includes(k));
  if (fora) throw new Error(`configuracaoDaRotina: argumento desconhecido ${fora}`);
  const linha = ARGS_DA_ROTINA.filter((k) => k !== "raiz").filter((k) => !(ARGS_OPCIONAIS.has(k) && (args[k] === undefined || args[k] === null))).map((k) => `--${k} ${aspaSimples(String(args[k] ?? ""), k)}`).join(" ");
  const raiz = args.raiz;
  const dir = typeof raiz === "string" && raiz ? raiz.replace(/\\/g, "/").replace(/\/+$/, "") : null;
  const comandoDoHook = `${prefixoDoHookDaRotina({ node, hook, raiz: String(args.raiz ?? "") })} ${linha}`;
  const doConfig = dir ? [`Read(${dir.startsWith("/") ? `/${dir}` : dir}/config/**)`, `Bash(*${dir}/config*)`] : []; // `//` = absoluto
  return {
    permissions: {
      allow: ["Bash"],
      deny: ["Edit", "Write", ...SEM_REDE_E_AJUDANTE, ...NUNCA_PUSH, ...NUNCA_COMMIT, ...GIT_ESCREVE, ...SEM_SEGREDO, ...SEM_SEGREDO_DA_ROTINA, ...doConfig, ...SEM_TOKEN],
    },
    hooks: {
      PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: `${comandoDoHook} || exit 2`, timeout: TIMEOUT_DO_HOOK_S }] }],
      PostToolUseFailure: [{ matcher: "Bash", hooks: [{ type: "command", command: comandoDoHook }] }], // acerta o registro de uso
    },
  };
}

// Chat do dono com o agente de Prospecção: lê o brain, escreve só na pasta do agente, não tem terminal. Parte da sessão
// liberada (o hook de aprovação das conexões e o dos ajudantes vêm dela) e troca o allow: sem `Bash`, com `Edit`/`Write`
// só em `<pastaDoAgente>/**` (`//` = absoluto). `deny` ganha de `allow`: o Edit solto NÃO entra no deny, senão negaria a pasta.
// `webNativa: false` (o modelo não é o Claude): a pesquisa do Claude Code volta vazia como se tivesse dado certo; fica só a do MCP `pesquisa`.
// `mcp` (módulo ligado): soma as tools do MCP `prospeccao_agente`. Segredo, config/ e .env seguem negados para ler e escrever.
// `//` = absoluto. No Windows `C:/x` vira `//c/x` (a forma que o Claude Code espera para a letra da unidade).
const dentroDe = (p) => {
  const d = String(p).replace(/\\/g, "/").replace(/\/+$/, "");
  const unidade = /^([A-Za-z]):(\/.*)?$/.exec(d);
  if (unidade) return `//${unidade[1].toLowerCase()}${unidade[2] ?? ""}`;
  return d.startsWith("/") ? `/${d}` : d;
};
const WEB_NATIVA = ["WebFetch", "WebSearch"];
export function configuracaoDoAgenteProspeccao({ pastaDoAgente, raiz, mcp = false, webNativa = true, ...sessao }) {
  if (typeof pastaDoAgente !== "string" || !pastaDoAgente || typeof raiz !== "string" || !raiz) throw new Error("configuracaoDoAgenteProspeccao: falta pastaDoAgente e raiz");
  const base = configuracaoDaSessao({ ...sessao, escrita: true });
  const pasta = dentroDe(pastaDoAgente), cfg = dentroDe(raiz);
  const allow = [...base.permissions.allow.filter((r) => !["Bash", "Edit", "Write"].includes(r)), `Edit(${pasta}/**)`, `Write(${pasta}/**)`, ...(webNativa ? WEB_NATIVA : []), ...(mcp ? ["mcp__prospeccao_agente__*"] : [])];
  // O AGENTE.md vira o sistema do próximo turno: o agente não o reescreve (deny ganha do allow da pasta).
  const proibido = ["Edit", "Write"].flatMap((t) => [`${t}(${pasta}/AGENTE.md)`, `${t}(${cfg}/config/**)`, `${t}(//**/.env)`, `${t}(//**/.env.*)`, `${t}(//**/.claude/**)`]);
  const deny = [...new Set([...base.permissions.deny, "Bash", "NotebookEdit", ...(webNativa ? [] : WEB_NATIVA), ...SEM_SEGREDO, ...SEM_SEGREDO_DA_ROTINA, `Read(${cfg}/config/**)`, "Read(./config/**)", "Read(./.env)", "Read(./.env.*)", ...proibido])];
  return { ...base, permissions: { allow, deny } };
}

// O AGENTE.md vira o sistema do próximo turno: o agente grava na pasta dele, menos nesse arquivo (o deny ganha do allow).
// Só vale para Edit e Write; quem tem Bash ainda alcança o arquivo, e a sincronização o regrava do registro.
export function semReescreverOAgente(settings, pasta) {
  const regras = ["Edit", "Write"].map((t) => `${t}(${dentroDe(pasta)}/AGENTE.md)`);
  return { ...settings, permissions: { ...settings.permissions, deny: [...new Set([...(settings.permissions?.deny ?? []), ...regras])] } };
}

// Agente que não vê todos os projetos (ops/empresa/projetos-do-agente.mjs), por cima da sessão que ele já teria: arquivo só na worktree
// recortada (`cwd`), na pasta dele e na temporária da conversa, e o Bash só dentro da caixa do Claude Code. O perfil de quem vê todos
// não passa por aqui.
// `caixa: false` (máquina sem bubblewrap): sem Bash nenhum. `gitDoClone`: o git do repo da conversa quando ela não é do brain, que o
// Bash lê e não grava. `lidas`: as pastas da skill e do projeto escolhidos. `extras`: o que o Bash precisa ler da home (o node dela).
// - Na caixa a home, o workspace, os clones e as temporárias somem, e as pastas da conversa voltam uma a uma. O `.git` do brain, as
//   sessões do Claude, o .env e as chaves ficam atrás disso. Numa worktree o Claude Code abre sozinho o git do clone: por isso ele e o do
//   brain são fechados pelo nome também.
// - `/run` tem o socket do Docker e do systemd do usuário, que rodariam comando fora da caixa.
// - A rede sai pelo proxy do Claude Code, que não alcança este computador (painel, gateway, banco).
// - Sem caixa na hora do comando ele não roda (`failIfUnavailable`), nem fora dela (`allowUnsandboxedCommands`).
const SO_DE_FORA = ["localhost", "*.localhost", "127.0.0.1", "0.0.0.0", "[::1]", "169.254.169.254", "host.docker.internal"];
const DO_PROVEDOR = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"];
export function configuracaoDoRestrito(settings, { cwd, pasta, tmp, raiz, reposDir, caixa, lidas = [], gitDoClone = null, extras = [] }) {
  for (const [nome, v] of Object.entries({ cwd, pasta, raiz, reposDir, ...(caixa && { tmp }) })) if (typeof v !== "string" || !v) throw new Error(`configuracaoDoRestrito: falta ${nome}`);
  const barra = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, ""), limpas = (ps) => [...new Set(ps.filter(Boolean).map(barra))];
  const { allow = [], deny = [] } = settings.permissions ?? {}, dele = [cwd, pasta, tmp].filter(Boolean), dentro = (tools, ps) => ps.flatMap((p) => tools.map((t) => `${t}(${dentroDe(p)}/**)`));
  const gits = limpas([`${barra(cwd)}/.git`, `${barra(raiz)}/.git`, gitDoClone]);
  const daRaiz = [".git/**", ".env", ".env.*", "estado/**", "config/**"].map((p) => `Read(${dentroDe(raiz)}/${p})`);
  return {
    ...settings,
    permissions: {
      ...settings.permissions,
      allow: [...allow.filter((r) => !["Read", "Glob", "Grep", "Edit", "Write", "Bash"].includes(r)), ...dentro(["Edit", "Write"], dele), ...(caixa ? ["Bash"] : [])],
      deny: [...new Set([...deny, "NotebookEdit", "PowerShell", "Monitor", ...(caixa ? [] : ["Bash"]), ...daRaiz, ...["Edit", "Write"].flatMap((t) => [`${t}(${dentroDe(cwd)}/.git)`, `${t}(${dentroDe(cwd)}/.git/**)`])])],
      blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true,
    },
    disableSkillShellExecution: true, // o texto da skill rodaria comando ao abrir
    ...(caixa && { sandbox: {
      enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false, autoAllowBashIfSandboxed: false, excludedCommands: [],
      filesystem: {
        denyRead: limpas(["~", raiz, reposDir, "/tmp", "/var/tmp", "/run", "/var/log", `${barra(raiz)}/.git`]),
        allowRead: limpas([...dele, ...lidas, ...extras, gitDoClone]),
        allowWrite: limpas(dele),
        denyWrite: gits,
      },
      credentials: { envVars: DO_PROVEDOR.map((name) => ({ name, mode: "deny" })) },
      network: { allowedDomains: ["*"], deniedDomains: SO_DE_FORA },
    } }),
  };
}

// Pastas que o chat só lê (o --add-dir da skill e do projeto escolhidos: site/servidor/contexto-da-conversa.mjs). Edit e Write
// nelas vão para o `deny`, que ganha do `allow` da sessão liberada. Sem pastas, as settings voltam como vieram.
export function soLeituraEm(settings, pastas = []) {
  if (!pastas.length) return settings;
  const regras = pastas.flatMap((p) => ["Edit", "Write"].map((t) => `${t}(${dentroDe(p)}/**)`));
  return { ...settings, permissions: { ...settings.permissions, deny: [...new Set([...(settings.permissions?.deny ?? []), ...regras])] } };
}

// Modelo do casamento de `Bash(...)`: `prefixo:*` casa o comando começando por ele; `*` em qualquer outro lugar é curinga.
// Comando composto (&&, ||, ;, |) é avaliado trecho a trecho, e também inteiro (para os curingas largos pegarem `bash -c "..."`).
// É só uma prova de cobertura dos nossos testes; quem aplica de verdade é o Claude Code.
const trechos = (c) => c.split(/&&|\|\||;|\||\n/).map((t) => t.trim()).filter(Boolean);
const escapar = (s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
function casa(especificacao, trecho) {
  if (especificacao.endsWith(":*")) { const p = especificacao.slice(0, -2); return trecho === p || trecho.startsWith(p + " "); }
  if (!especificacao.includes("*")) return trecho === especificacao;
  return new RegExp(`^${especificacao.split("*").map(escapar).join(".*")}$`, "s").test(trecho);
}
const bash = (regras) => regras.map((r) => /^Bash\((.*)\)$/s.exec(r)?.[1]).filter((r) => r !== undefined);
// `Bash` sem parênteses é a tool inteira: casa qualquer comando.
export const regraNega = (deny, comando) => { if (deny.includes("Bash")) return true; const es = bash(deny); return [comando, ...trechos(comando)].some((t) => es.some((e) => casa(e, t))); };
export const regraPermite = (allow, comando) => { const es = bash(allow); const ts = trechos(comando); return ts.length > 0 && (allow.includes("Bash") || ts.every((t) => es.some((e) => casa(e, t)))); };

// Modo restrito (rodadas da prospecção): só as tools MCP da rodada. `--tools ""` já tira as internas; o deny é a segunda trava.
export const INTERNAS = ["Bash", "Read", "Edit", "Write", "Glob", "Grep", "WebFetch", "WebSearch", "Skill", "Agent", "Task", "NotebookEdit", "TodoWrite"];
export function configuracaoRestrita(tools) {
  return { permissions: { allow: tools, deny: INTERNAS } };
}
