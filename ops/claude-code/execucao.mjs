// Roda o `claude` oficial sem terminal (`-p`), com saída em fluxo (stream-json), e entrega cada evento a quem chamou.
// Só o binário oficial, logado com a assinatura do dono. Nada de Agent SDK nem de chave de API (termos da Anthropic).
import { spawn } from "node:child_process";
import { criarFluxo } from "./fluxo.mjs";
import { homedir } from "node:os";
import { ambienteDoFilho, ambienteLivre } from "./ambiente.mjs";

// Chaves de API no ambiente fariam o Claude Code cobrar da API em vez de usar a assinatura.
export const SEM_CHAVE = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN_API_KEY"];

// --restricted: ignora settings de user/project/local, confina as tools de arquivo às pastas de trabalho e só deixa
// uma pessoa aprovar escrita em settings/git/config de tools (sem terminal, ninguém: negado). --strict-mcp-config: nenhum MCP.
// As nossas regras entram só por --settings. Conversa só leitura (sem a liberação do dono): sem Bash nem escrita.
export const TOOLS = "Bash,Read,Edit,Write,Glob,Grep";
export const TOOLS_LEITURA = "Read,Glob,Grep";
export function argumentos({ sessao, primeira, settings, esforco, extraDirs = [], leitura = false, mcpConfig = null }) {
  return [
    "-p", "--output-format", "stream-json", "--verbose",
    "--restricted", "--strict-mcp-config", ...(mcpConfig ? ["--mcp-config", JSON.stringify(mcpConfig)] : []),
    "--tools", leitura ? TOOLS_LEITURA : TOOLS,
    "--permission-mode", "dontAsk", "--permission-prompts", "none",
    "--settings", JSON.stringify(settings ?? {}),
    ...(primeira ? ["--session-id", sessao] : ["--resume", sessao]),
    ...(esforco ? ["--effort", esforco] : []),
    ...extraDirs.flatMap((d) => ["--add-dir", d]),
  ];
}

const cancelado = () => Object.assign(new Error("cancelado"), { cancelado: true });

// `binArgs` vai antes dos argumentos (os testes usam `node claude-falso.mjs`). O prompt vai pelo stdin: as flags
// de lista (--allowedTools <tools...>) engoliriam um prompt posicional.
export function rodar({ bin, binArgs = [], cwd, texto, sessao, primeira, settings, esforco, extraDirs, leitura = false, livre = false, mcpConfig = null, sinal, aoEvento = () => {}, aoSessao = () => {}, env = {}, tempoMax = 30 * 60_000 }) {
  return new Promise((ok, falha) => {
    if (sinal?.aborted) return falha(cancelado());
    // Ambiente por allowlist (ambiente.mjs): nada do .env nem GH_TOKEN. `env` são só os extras explícitos de quem chamou.
    // `livre` (conversa liberada, sem sandbox): o ambiente inteiro do painel e a home como pasta de trabalho extra.
    const ambiente = { ...(livre ? ambienteLivre(process.env) : ambienteDoFilho(process.env)), ...env };
    for (const k of SEM_CHAVE) delete ambiente[k];
    // Com a pasta de uma conta, o login é o dela: um token OAuth do painel ganharia da pasta e rodaria tudo numa conta só.
    if (env?.CLAUDE_CONFIG_DIR) delete ambiente.CLAUDE_CODE_OAUTH_TOKEN;
    let filho;
    try { filho = spawn(bin, [...binArgs, ...argumentos({ sessao, primeira, settings, esforco, extraDirs: livre ? [...(extraDirs ?? []), homedir()] : extraDirs, leitura, mcpConfig })], { cwd, env: ambiente, stdio: ["pipe", "pipe", "pipe"], windowsHide: true }); } catch (e) { return falha(e); }
    const fluxo = criarFluxo({ cwd });
    let resto = "", erros = "", terminou = false, abortado = false;
    const fim = (f) => { if (terminou) return; terminou = true; clearTimeout(relogio); sinal?.removeEventListener("abort", aoAbortar); f(); };
    // Só rejeita quando o filho já morreu: a próxima mensagem não começa com o anterior ainda mexendo na worktree.
    const aoAbortar = () => { abortado = true; filho.kill(); };
    const relogio = setTimeout(() => { filho.kill(); fim(() => falha(new Error("o Claude Code passou do tempo máximo"))); }, tempoMax);
    sinal?.addEventListener("abort", aoAbortar, { once: true });
    let avisouSessao = false;
    const emitir = (l) => { const eventos = fluxo.linha(l); if (!avisouSessao && fluxo.sessao()) { avisouSessao = true; try { aoSessao(fluxo.sessao()); } catch { /* idem */ } } for (const e of eventos) { try { aoEvento(e); } catch { /* o painel não derruba o turno */ } } };
    filho.stdout.setEncoding("utf8");
    filho.stdout.on("data", (p) => { resto += p; let i; while ((i = resto.indexOf("\n")) >= 0) { emitir(resto.slice(0, i)); resto = resto.slice(i + 1); } });
    filho.stderr.on("data", (p) => { erros = (erros + p).slice(-2000); });
    filho.on("error", (e) => fim(() => falha(e)));
    filho.on("close", (codigo) => fim(() => {
      if (abortado) return falha(cancelado());
      emitir(resto);
      const r = fluxo.resultado();
      // Sem `result`, mas com o limite da assinatura recusado no fluxo: o erro leva o limite para o painel dizer quando volta.
      const comLimite = (e) => (r.limite ? Object.assign(e, { limite: r.limite, ...(r.janelas && { janelas: r.janelas }) }) : e);
      if (!r.completo && codigo !== 0) return falha(comLimite(new Error(erros.trim().split("\n").pop() || `o claude saiu com código ${codigo}`)));
      if (!r.completo) return falha(comLimite(new Error("o fluxo do Claude Code acabou sem resultado")));
      ok(r);
    }));
    filho.stdin.on("error", () => {});
    filho.stdin.end(texto);
  });
}
