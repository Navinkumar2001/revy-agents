// Permissões de uma sessão do Claude Code (vão em --settings). Sem terminal ninguém responde a pedido de permissão
// (--permission-prompts none, --permission-mode dontAsk): o que não está em `allow` é negado e o Claude diz o que precisaria.
// `deny` ganha de `allow`. O commit e o push são do servidor (ciclo.mjs): o Claude só edita, então nenhuma sessão
// commita nem empurra. O sandbox deixa gravar a pasta da worktree, e nela o .git é um arquivo: o servidor nunca o segue
// (GIT_DIR/GIT_WORK_TREE explícitos e conferência do ponteiro em ciclo.mjs).
import { homedir } from "node:os";
import { join } from "node:path";

// Executar teste é rodar código que o modelo escreveu: só dentro do sandbox (spec de 30 nov 2026, C2 da revisão do #9).
export const EXECUTORES = ["Bash(npm run lint)", "Bash(npm run skills:teste)", "Bash(npm test:*)", "Bash(npm run test:*)", "Bash(node --test:*)"];
const PERMITIDOS = [
  "Read", "Glob", "Grep", "Edit", "Write",
  // git log/show/diff saíram: aceitam --output=<arquivo> e gravam fora da worktree. O Claude lê histórico pelo Read.
  "Bash(git status:*)",
  "Bash(git branch --show-current)", "Bash(git rev-parse:*)",
  // cat/head/tail/grep saem: Read e Grep fazem o mesmo sem abrir /proc nem arquivo de credencial.
  "Bash(ls:*)", "Bash(pwd)", "Bash(wc:*)",
  "Bash(gh pr view:*)", "Bash(gh pr list:*)", "Bash(gh pr diff:*)", "Bash(gh pr checks:*)",
];
// Conversa liberada com o sandbox ligado (pedido do Gustavo, 30 nov 2026: "quero que fique muito livre"): qualquer Bash.
// Quem limita é a caixa (grava só na worktree, sem ler segredo, sem socket Unix); o deny e o hook continuam por cima.
const LIVRE = ["Read", "Glob", "Grep", "Edit", "Write", "Bash"];
// repo-travado: só as tools de leitura (a sessão nem tem Bash: execucao.mjs). git log/show/diff aceitam --output, então não entram.
const SOMENTE_LEITURA = ["Read", "Glob", "Grep"];
// Nunca ler o ambiente do processo nem a config do gh/claude.
const SEM_SEGREDO = ["Bash(*/proc/*)", "Read(//proc/**)", "Bash(*.config/gh*)", "Read(//**/.config/gh/**)"];

// Flags de git que gravam arquivo ou executam programa externo, em qualquer subcomando. Só no git: `jest --outputFile` passa.
const GIT_ESCREVE = ["Bash(git *--output*)", "Bash(git *--ext-diff*)", "Bash(git *--textconv*)", "Bash(git * -o *)", "Bash(git -o *)"];
// O commit é do servidor, como o Gustavo. Com o Bash livre isso tem que estar no deny (antes bastava ficar fora do allow).
const NUNCA_COMMIT = ["Bash(git add*)", "Bash(git commit*)", "Bash(git * add*)", "Bash(git * commit*)"];
const NUNCA_PUSH = ["Bash(git push:*)", "Bash(git push*)", "Bash(git * push*)", "Bash(gh pr merge:*)", "Bash(gh repo delete:*)", "Bash(gh repo archive:*)"];
// Dentro do repo-travado: nenhum gh, push em qualquer forma (inclusive embrulhado), nada de mexer no remoto.
const REPO_TRAVADO = ["Bash(*git*push*)", "Bash(gh:*)", "Bash(*gh *)", "Bash(*api.github.com*)", "Bash(git remote:*)", "Bash(git config:*)", "Bash(git * remote*)", "Bash(git * config*)"];

// Sandbox do Claude Code (docs de 30 nov 2026). failIfUnavailable: sem bubblewrap/socat no Linux ele rodaria sem caixa e
// calado. allowUnsandboxedCommands false: nada de dangerouslyDisableSandbox. autoAllowBashIfSandboxed false: o allow decide.
// Gravar: o padrão (pasta de trabalho e TMPDIR) e o cache do npm da caixa; nunca o .git do clone (denyWrite: numa worktree
// o Claude Code libera gravar ali, medido na VPS com o 2.1.332, e um filter plantado na config rodaria no git add do
// servidor, fora da caixa). Ler: lista de permissão (revisão final, C1): a home inteira negada (~/.openclaw, perfil do
// navegador, .env dos clones, temporários do backup em ~/.cache/gustavo-brain-backup...), e só volta a pasta de trabalho,
// o .git do clone dela, o node do nvm, o .gitconfig e o cache do npm. O /tmp fica legível: o proxy de rede da caixa é um
// socket em /tmp, e negá-lo trava toda conexão. Conferido na VPS: git, npm e rede funcionam; home, .env do clone, /proc de
// outro processo e o .git do clone (gravação) não. Rede: toda (pedido do Gustavo, 30 nov 2026; 127.0.0.1 continua fora).
// Risco aceito: texto malicioso que o Claude lê pode fazê-lo mandar código para fora.
// Cache do npm só da caixa. ~/.npm e ~/.cache são usados fora dela (o navegador do brain fica em ~/.cache): gravar lá
// deixaria a sessão plantar arquivo que roda fora do sandbox.
export const cacheNpmDaCaixa = (home = homedir()) => `${String(home).replace(/\\/g, "/").replace(/\/+$/, "")}/.cache/claude-code-sandbox/npm`;
// Ambiente extra da sessão com caixa: o fetch do Node só usa o proxy do sandbox (HTTPS_PROXY) com NODE_USE_ENV_PROXY.
export const ambienteDaCaixa = (home = homedir()) => ({ NODE_USE_ENV_PROXY: "1", npm_config_cache: cacheNpmDaCaixa(home) });

const barras = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "");

// `cwd`: a worktree da conversa; `clone`: o clone principal dela (do .git dele a worktree lê objetos e refs; gravar, não).
// Sem eles, nada da pasta de trabalho volta a ser legível (fail-closed).
export function blocoSandbox(raiz, { home = homedir(), cwd = null, clone = null } = {}) {
  const gitDoClone = clone ? [`${barras(clone)}/.git`] : [];
  return {
    enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false, autoAllowBashIfSandboxed: false, excludedCommands: [],
    filesystem: {
      denyRead: ["~", `${raiz}/.env`, `${raiz}/estado`, `${raiz}/privado`],
      allowRead: [...(cwd ? [barras(cwd)] : []), ...gitDoClone, "~/.nvm", "~/.gitconfig", cacheNpmDaCaixa(home)],
      allowWrite: [cacheNpmDaCaixa(home)],
      denyWrite: gitDoClone,
    },
    network: { allowedDomains: ["*"] },
  };
}

// `sandbox`: null (desligado: lista curta, executores de teste fora) ou { raiz, cwd, clone, home? } (ligado, depois de
// verificado na VPS: Bash livre). Ligado, quem chama passa ambienteDaCaixa(home) ao rodar e cria a pasta do cache do npm.
// `escrita`: a conversa foi liberada pelo dono (padrão: não, só leitura). No repo-travado liberado o trabalho passa, mas o
// deny do repo-travado (gh, API do GitHub, remoto) continua, e o hook recebe a marca --escrita.
// Ferramentas do Playwright MCP que rodam Node fora da caixa ou leem arquivo local: o --caps só soma, então o corte é aqui.
// run_code_unsafe executa JS no processo do MCP; file_upload e drop (paths) mandam qualquer arquivo da VPS para uma página.
export const NAVEGADOR_NEGADO = ["mcp__navegador__browser_run_code_unsafe", "mcp__navegador__browser_file_upload", "mcp__navegador__browser_drop"];

export function configuracaoDaSessao({ repoTravado = false, escrita = false, navegador = false, node, script, reposDir, sandbox = null }) {
  const leitura = !escrita;
  const ub = join(reposDir, "repo-travado").replace(/\\/g, "/");
  const caminho = ub.startsWith("/") ? `/${ub}` : ub; // `//` = absoluto na sintaxe de regras do Claude Code
  const doUB = repoTravado ? REPO_TRAVADO : [];
  const deny = [...NUNCA_PUSH, ...NUNCA_COMMIT, ...GIT_ESCREVE, ...SEM_SEGREDO, `Edit(${caminho}/**)`, ...doUB, ...(leitura ? ["Edit", "Write", "Bash"] : repoTravado ? [] : ["Bash(*repo-travado*)"]), ...(navegador ? NAVEGADOR_NEGADO : [])];
  const marca = repoTravado && escrita ? " --escrita" : "";
  return {
    permissions: { allow: [...(leitura ? SOMENTE_LEITURA : sandbox ? LIVRE : PERMITIDOS), ...(navegador ? ["mcp__navegador__*"] : [])], deny },
    ...(sandbox && !leitura ? { sandbox: blocoSandbox(barras(sandbox.raiz), { home: sandbox.home, cwd: sandbox.cwd, clone: sandbox.clone }) } : {}),
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: `"${node}" "${script}"${marca} || exit 2` }] }] },
  };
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
