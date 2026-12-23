// O que o Claude Code faria com uma ferramenta num turno, para os testes: as permissões da sessão e os hooks de verdade, nesta ordem.
import { spawn } from "node:child_process";
import { raizDoMotor } from "../comum/raizes.mjs";
import { URL_TESTE } from "./banco-teste.mjs";

const casa = (regra, tool) => regra === tool || (regra.endsWith("*") && !regra.includes("(") && tool.startsWith(regra.slice(0, -1)));
const pedidos = async (banco) => (await banco.consultar("select count(*)::int as n from aprovacoes where dados->>'estado' = 'pendente'")).rows[0].n;

/** `o`: o que o `rodar` recebeu. "negou", "pediu" (o hook abriu um pedido e ficou esperando) ou "passou". */
export async function usarNoTurno(o, banco, tool, entrada = {}) {
  const { permissions: { allow, deny }, hooks = {} } = o.settings;
  if (deny.some((r) => casa(r, tool)) || !allow.some((r) => casa(r, tool))) return "negou";
  for (const h of (hooks.PreToolUse ?? []).filter((x) => new RegExp(`^(?:${x.matcher})$`).test(tool)).flatMap((x) => x.hooks)) {
    const antes = await pedidos(banco);
    // Sem o `|| exit 2` e sem shell no meio: matar o hook que espera mata o processo dele.
    const partes = [...h.command.replace(/ \|\| exit 2$/, "").matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    const p = spawn(partes[0], partes.slice(1), { env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, HOME: o.cwd, USERPROFILE: o.cwd, BRAIN_MOTOR: raizDoMotor(), BRAIN_DB_URL: URL_TESTE, BRAIN_DB_ESQUEMA: banco.esquema }, stdio: ["pipe", "ignore", "ignore"] });
    const saiu = new Promise((ok) => p.on("exit", (c) => ok(c ?? "morto")));
    p.stdin.end(JSON.stringify({ hook_event_name: "PreToolUse", tool_use_id: `t-${Math.random()}`, tool_name: tool, tool_input: entrada }));
    for (;;) {
      const fim = await Promise.race([saiu, new Promise((r) => setTimeout(r, 100, "ainda"))]);
      if (fim === 0) break;
      if (fim !== "ainda") return "negou";
      if ((await pedidos(banco)) > antes) { p.kill(); await saiu; return "pediu"; }
    }
  }
  return "passou";
}
