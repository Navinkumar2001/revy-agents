// Permissões de uma sessão do Claude Code (vão em --settings). Sem terminal ninguém responde a pedido de permissão
// (--permission-prompts none, --permission-mode dontAsk): o que não está em `allow` é negado e o Claude diz o que precisaria.
// `deny` ganha de `allow`. O commit e o push são do servidor (ciclo.mjs): o Claude só edita, então nenhuma sessão
// commita nem empurra no modo restrito. A conversa liberada fora do repo-travado roda sem sandbox, com shell livre
// (pedido do Gustavo, 01 dez 2026): sem deny e sem hook; o servidor ainda commita ao fim (ciclo.mjs).
import { join } from "node:path";

const PERMITIDOS = [
  "Read", "Glob", "Grep", "Edit", "Write",
  // git log/show/diff saíram: aceitam --output=<arquivo> e gravam fora da worktree. O Claude lê histórico pelo Read.
  "Bash(git status:*)",
  "Bash(git branch --show-current)", "Bash(git rev-parse:*)",
  // cat/head/tail/grep saem: Read e Grep fazem o mesmo sem abrir /proc nem arquivo de credencial.
  "Bash(ls:*)", "Bash(pwd)", "Bash(wc:*)",
  "Bash(gh pr view:*)", "Bash(gh pr list:*)", "Bash(gh pr diff:*)", "Bash(gh pr checks:*)",
];
// Conversa liberada fora do repo-travado: qualquer Bash, sem deny nem hook (sem sandbox, pedido do Gustavo, 01 dez 2026).
const LIVRE = ["Read", "Glob", "Grep", "Edit", "Write", "Bash"];
// repo-travado: só as tools de leitura (a sessão nem tem Bash: execucao.mjs). git log/show/diff aceitam --output, então não entram.
const SOMENTE_LEITURA = ["Read", "Glob", "Grep"];
// Nunca ler o ambiente do processo nem a config do gh/claude.
const SEM_SEGREDO = ["Bash(*/proc/*)", "Read(//proc/**)", "Bash(*.config/gh*)", "Read(//**/.config/gh/**)"];

// Flags de git que gravam arquivo ou executam programa externo, em qualquer subcomando. Só no git: `jest --outputFile` passa.
const GIT_ESCREVE = ["Bash(git *--output*)", "Bash(git *--ext-diff*)", "Bash(git *--textconv*)", "Bash(git * -o *)", "Bash(git -o *)"];
// O commit é do servidor, como o Gustavo (só no modo restrito: repo-travado liberado e conversa só leitura).
const NUNCA_COMMIT = ["Bash(git add*)", "Bash(git commit*)", "Bash(git * add*)", "Bash(git * commit*)"];
const NUNCA_PUSH = ["Bash(git push:*)", "Bash(git push*)", "Bash(git * push*)", "Bash(gh pr merge:*)", "Bash(gh repo delete:*)", "Bash(gh repo archive:*)"];
// Dentro do repo-travado: nenhum gh, push em qualquer forma (inclusive embrulhado), nada de mexer no remoto.
const REPO_TRAVADO = ["Bash(*git*push*)", "Bash(gh:*)", "Bash(*gh *)", "Bash(*api.github.com*)", "Bash(git remote:*)", "Bash(git config:*)", "Bash(git * remote*)", "Bash(git * config*)"];

// `escrita`: a conversa foi liberada pelo dono (padrão: não, só leitura). Fora do repo-travado, liberada = shell livre
// (LIVRE, sem deny nem hook). No repo-travado liberado o trabalho passa, mas o deny do repo-travado (gh, API do GitHub,
// remoto) continua, e o hook recebe a marca --escrita.
// Ferramentas do Playwright MCP que rodam Node ou leem arquivo local: o --caps só soma, então o corte é aqui.
// run_code_unsafe executa JS no processo do MCP; file_upload e drop (paths) mandam qualquer arquivo da VPS para uma página.
export const NAVEGADOR_NEGADO = ["mcp__navegador__browser_run_code_unsafe", "mcp__navegador__browser_file_upload", "mcp__navegador__browser_drop"];

export function configuracaoDaSessao({ repoTravado = false, escrita = false, navegador = false, node, script, reposDir }) {
  const leitura = !escrita;
  const extras = navegador ? ["mcp__navegador__*"] : [];
  if (!leitura && !repoTravado) return { permissions: { allow: [...LIVRE, ...extras], deny: navegador ? NAVEGADOR_NEGADO : [] } };
  const ub = join(reposDir, "repo-travado").replace(/\\/g, "/");
  const caminho = ub.startsWith("/") ? `/${ub}` : ub; // `//` = absoluto na sintaxe de regras do Claude Code
  const doUB = repoTravado ? REPO_TRAVADO : [];
  const deny = [...NUNCA_PUSH, ...NUNCA_COMMIT, ...GIT_ESCREVE, ...SEM_SEGREDO, `Edit(${caminho}/**)`, ...doUB, ...(leitura ? ["Edit", "Write", "Bash"] : []), ...(navegador ? NAVEGADOR_NEGADO : [])];
  const marca = repoTravado && escrita ? " --escrita" : "";
  return {
    permissions: { allow: [...(leitura ? SOMENTE_LEITURA : PERMITIDOS), ...extras], deny },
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
