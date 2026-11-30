// Permissões de uma sessão do Claude Code (vão em --settings). Sem terminal ninguém responde a pedido de permissão
// (--permission-prompts none, --permission-mode dontAsk): o que não está em `allow` é negado e o Claude diz o que precisaria.
// `deny` ganha de `allow`. O push é do servidor (ciclo.mjs), então nenhuma sessão empurra nada.
import { join } from "node:path";

const PERMITIDOS = [
  "Read", "Glob", "Grep", "Edit", "Write",
  "Bash(npm run lint)", "Bash(npm run skills:teste)", "Bash(npm test:*)", "Bash(npm run test:*)", "Bash(node --test:*)",
  // git log/show/diff saíram: aceitam --output=<arquivo> e gravam fora da worktree. O Claude lê histórico pelo Read.
  "Bash(git status:*)", "Bash(git add:*)", "Bash(git commit:*)",
  "Bash(git branch --show-current)", "Bash(git rev-parse:*)",
  // cat/head/tail/grep saem: Read e Grep fazem o mesmo sem abrir /proc nem arquivo de credencial.
  "Bash(ls:*)", "Bash(pwd)", "Bash(wc:*)",
  "Bash(gh pr view:*)", "Bash(gh pr list:*)", "Bash(gh pr diff:*)", "Bash(gh pr checks:*)",
];
// repo-travado: só as tools de leitura (a sessão nem tem Bash: execucao.mjs). git log/show/diff aceitam --output, então não entram.
const SOMENTE_LEITURA = ["Read", "Glob", "Grep"];
// Nunca ler o ambiente do processo nem a config do gh/claude.
const SEM_SEGREDO = ["Bash(*/proc/*)", "Read(//proc/**)", "Bash(*.config/gh*)", "Read(//**/.config/gh/**)"];

// Flags de git que gravam arquivo ou executam programa externo, em qualquer subcomando.
const GIT_ESCREVE = ["Bash(*--output*)", "Bash(*--ext-diff*)", "Bash(*--textconv*)", "Bash(git * -o *)", "Bash(git -o *)"];
const NUNCA_PUSH = ["Bash(git push:*)", "Bash(git push*)", "Bash(git * push*)", "Bash(gh pr merge:*)", "Bash(gh repo delete:*)", "Bash(gh repo archive:*)"];
// Dentro do repo-travado: nenhum gh, push em qualquer forma (inclusive embrulhado), nada de mexer no remoto.
const REPO_TRAVADO = ["Bash(*git*push*)", "Bash(gh:*)", "Bash(*gh *)", "Bash(*api.github.com*)", "Bash(git remote:*)", "Bash(git config:*)", "Bash(git * remote*)", "Bash(git * config*)"];

export function configuracaoDaSessao({ repoTravado = false, node, script, reposDir }) {
  const ub = join(reposDir, "repo-travado").replace(/\\/g, "/");
  const caminho = ub.startsWith("/") ? `/${ub}` : ub; // `//` = absoluto na sintaxe de regras do Claude Code
  const deny = [...NUNCA_PUSH, ...GIT_ESCREVE, ...SEM_SEGREDO, `Edit(${caminho}/**)`, `Write(${caminho}/**)`, ...(repoTravado ? [...REPO_TRAVADO, "Edit", "Write", "Bash"] : ["Bash(*repo-travado*)"])];
  return {
    permissions: { allow: repoTravado ? SOMENTE_LEITURA : PERMITIDOS, deny },
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: `"${node}" "${script}" || exit 2` }] }] },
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
export const regraNega = (deny, comando) => { const es = bash(deny); return [comando, ...trechos(comando)].some((t) => es.some((e) => casa(e, t))); };
export const regraPermite = (allow, comando) => { const es = bash(allow); const ts = trechos(comando); return ts.length > 0 && ts.every((t) => es.some((e) => casa(e, t))); };
