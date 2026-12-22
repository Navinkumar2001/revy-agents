// O lado do painel do validador que fica aberto (ops/agente/validador-config.mjs, por `gateway.sh --validador`): um
// processo por painel, aberto quando a tela que salva agente abre (`aquecer`) ou no primeiro pedido, e fechado depois
// de `ociosoMs` sem uso (uns 300 MB enquanto aberto). Os pedidos andam um por vez.
//
// `validar()` resolve com a resposta da validação aceita, rejeita com `recusada: true` quando o OpenClaw recusou a
// config, e com `indisponivel: true` quando não deu para validar aqui (validador não sobe, caiu, passou do prazo, ou o
// .env/OpenClaw mudaram desde a subida): aí quem pede valida pelo CLI, como antes.
// `jaValidada()`: a config em uso e o .env são os mesmos da última validação aceita (sha256 dos dois).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";
import { MARCA } from "../agente/validador-config.mjs";

export const OCIOSO_MS = 10 * 60_000;
const PRAZO_MS = 120_000;
const hash = (texto) => createHash("sha256").update(texto).digest("hex");
const lerOuNada = (arquivo) => { try { return readFileSync(arquivo, "utf8"); } catch { return null; } };
const indisponivel = (motivo) => Object.assign(new Error(`validador indisponível: ${motivo}`), { indisponivel: true });

const GATEWAY_SH = scriptDoMotor("ops/agente/gateway.sh", { barra: true });
const abrirPeloGateway = (raiz) => spawn("bash", [GATEWAY_SH, "--validador"], { cwd: raiz, env: ambienteComRaizes(raiz), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });

export function criarValidador({ raiz, ociosoMs = OCIOSO_MS, prazoMs = PRAZO_MS, abrir = () => abrirPeloGateway(raiz) } = {}) {
  let filho = null, relogio = null, seq = 0, fila = Promise.resolve(), aceita = null;
  // Os pedidos esperando resposta, por processo: o que sai só derruba os dele.
  const esperandoDe = new WeakMap();
  const largar = (f, motivo) => { const esperando = esperandoDe.get(f); for (const p of esperando.values()) { clearTimeout(p.prazo); p.reject(indisponivel(motivo)); } esperando.clear(); };
  // Fecha pelo stdin (o validador sai sozinho; no Windows matar o bash não mata o node dele) e só depois mata.
  function fechar() {
    clearTimeout(relogio);
    const f = filho; filho = null;
    if (!f) return;
    try { f.stdin.end(); } catch { /* já fechou */ }
    setTimeout(() => { try { f.kill(); } catch { /* já saiu */ } }, 5000).unref();
    largar(f, "fechado");
  }
  const adiarFechamento = () => { clearTimeout(relogio); relogio = setTimeout(fechar, ociosoMs); relogio.unref(); };

  function abrirSeFechado() {
    if (filho) return filho;
    const f = abrir(); filho = f;
    const esperando = new Map(); esperandoDe.set(f, esperando);
    let resto = "", erros = "";
    f.stdout.setEncoding("utf8");
    f.stdout.on("data", (d) => {
      resto += d;
      for (let i; (i = resto.indexOf("\n")) >= 0;) {
        const linha = resto.slice(0, i).replace(/\r$/, ""); resto = resto.slice(i + 1);
        if (!linha.startsWith(MARCA)) continue;
        let r; try { r = JSON.parse(linha.slice(MARCA.length)); } catch { continue; }
        const p = esperando.get(r.id);
        if (p) { esperando.delete(r.id); clearTimeout(p.prazo); p.resolve(r); }
      }
    });
    f.stderr.setEncoding("utf8");
    f.stderr.on("data", (d) => { erros = (erros + d).slice(-2000); });
    f.stdin.on("error", () => {});
    const saiu = () => { if (filho === f) { filho = null; clearTimeout(relogio); } largar(f, erros.trim().split("\n").pop() || "o validador saiu"); };
    f.on("exit", saiu); f.on("error", saiu);
    // O painel não espera o validador para sair.
    f.unref?.(); for (const s of [f.stdin, f.stdout, f.stderr]) s?.unref?.();
    return f;
  }

  function pedir() {
    const f = abrirSeFechado(), id = ++seq, esperando = esperandoDe.get(f);
    return new Promise((resolve, reject) => {
      const prazo = setTimeout(() => { esperando.delete(id); reject(indisponivel("passou do prazo")); if (filho === f) fechar(); }, prazoMs);
      // O prazo fica com ref: enquanto há pedido esperando, o processo não sai (o validador e os pipes não seguram o painel).
      esperando.set(id, { resolve, reject, prazo });
      f.stdin.write(JSON.stringify({ id }) + "\n");
    });
  }

  async function validarAgora() {
    adiarFechamento();
    let r;
    try { r = await pedir(); } finally { if (filho) adiarFechamento(); }
    if (r.velho) { fechar(); throw indisponivel(r.erro ?? "o .env ou o OpenClaw mudaram"); }
    if (!r.ok) { aceita = null; throw Object.assign(new Error(r.erro || "config recusada"), { recusada: true }); }
    aceita = { caminho: r.caminho, config: r.config, arquivoEnv: r.arquivoEnv, env: r.env };
    return r;
  }

  const validar = () => { const vez = fila.then(validarAgora); fila = vez.catch(() => {}); return vez; };

  return {
    validar,
    jaValidada() {
      if (!aceita) return false;
      const config = lerOuNada(aceita.caminho), env = lerOuNada(aceita.arquivoEnv);
      return config !== null && hash(config) === aceita.config && hash(env ?? "") === aceita.env;
    },
    // A tela que salva agente abriu: sobe o validador (e valida a config em uso) para o salvar achar tudo carregado.
    aquecer() { if (filho) adiarFechamento(); else { abrirSeFechado(); validar().catch(() => {}); } },
    parar: fechar,
    get aberto() { return filho !== null; },
  };
}
