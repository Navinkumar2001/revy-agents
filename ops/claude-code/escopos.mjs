// Scopes `brain-claude-*` vivem fora do cgroup do painel e sobrevivem ao restart dele.
// Só o serviço do painel roda o `claude`, então na subida do serviço todo scope existente é órfão. Um processo fora
// do serviço (uma conversa liberada rodando o server na mão) não pode parar os scopes dos claude vivos.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { comandoDoClaude, pararArvoreDoClaude } from "./execucao.mjs";
import { existsSync, readFileSync } from "node:fs";

const TEM_SYSTEMD_RUN = existsSync("/usr/bin/systemd-run") || existsSync("/bin/systemd-run");

const lerCgroup = () => readFileSync("/proc/self/cgroup", "utf8");

export function pararEscoposOrfaos({ plataforma = process.platform, executar = spawnSync, temSystemdRun = TEM_SYSTEMD_RUN, prefixoUnits = "brain-", cgroup = lerCgroup } = {}) {
  if (plataforma !== "linux" || !temSystemdRun) return { parados: 0 };
  let doServico = false;
  try {
    doServico = String(cgroup()).split("\n").some((linha) => linha.trim().endsWith(`/${prefixoUnits}painel.service`));
  } catch { /* sem cgroup legível: não dá para provar que é o serviço */ }
  if (!doServico) {
    console.log("Painel: fora do serviço do painel, scopes de claude não são tocados.");
    return { parados: 0, pulado: "fora do serviço do painel" };
  }
  try {
    const lista = executar("systemctl", ["--user", "list-units", "--type=scope", "--plain", "--no-legend", "brain-claude-*"], { encoding: "utf8" });
    if (!lista || lista.status !== 0) return { parados: 0 };
    const unidades = String(lista.stdout ?? "").split("\n")
      .map((linha) => linha.trim().split(/\s+/)[0])
      .filter((nome) => nome && nome.startsWith("brain-claude-") && nome.endsWith(".scope"));
    if (!unidades.length) return { parados: 0 };
    const r = executar("systemctl", ["--user", "stop", ...unidades], { encoding: "utf8", timeout: 30_000 });
    return { parados: r && r.status === 0 ? unidades.length : 0 };
  } catch {
    return { parados: 0 };
  }
}

// O lint, os testes e o `npm ci` do servidor rodam código que o modelo escreveu: num scope próprio, com o teto de memória do `claude`,
// quem estoura morre ali e não derruba o painel. O nome casa com o que o pararEscoposOrfaos para na subida. Fora do Linux com systemd o
// comando volta como veio (`escopo: false`). O shell do scope conta, no fim, se o sistema matou alguém dele por memória: sem isso o
// `node --test` só diz que um teste falhou.
const MARCA_DE_MEMORIA = "revy-sem-memoria-";
export const FALTOU_MEMORIA = "Faltou memória para os testes, e o sistema encerrou um processo deles. Isso não é um teste que falhou.";
export function comandoNoEscopo({ bin, args = [], ambiente, teto = process.env.CLAUDE_MEMORIA_MAX ?? "2500M", spawn, ...sonda }) {
  const id = randomUUID(), unidade = `brain-claude-checagem-${id}`, marca = `${MARCA_DE_MEMORIA}${id}`;
  const roteiro = `"$@"\nc=$?\ngrep -q '^oom_kill [1-9]' "/sys/fs/cgroup$(cut -d: -f3- /proc/self/cgroup)/memory.events" 2>/dev/null && echo ${marca} >&2\nexit $c`;
  const c = comandoDoClaude({ bin: "/bin/sh", args: ["-c", roteiro, "sh", bin, ...args], ambiente, teto, unidade, ...sonda });
  const semLer = ({ saida }) => ({ semMemoria: false, saida });
  if (c.comando !== "systemd-run") return { comando: bin, args, env: ambiente, unidade, escopo: false, parar: async () => {}, lerFim: semLer };
  let parada = null;
  return {
    ...c, unidade, escopo: true,
    // Para o que sobrou no scope (tempo esgotado, Parar, servidor que o teste deixou). Uma vez só; nunca rejeita.
    parar: () => (parada ??= pararArvoreDoClaude({ unidade, escopo: true, env: c.env, ...(spawn && { executar: spawn }) })),
    // `codigo` null: o próprio shell morreu por sinal, e quem chamou não o matou.
    lerFim: ({ codigo, saida }) => ({ semMemoria: codigo !== 0 && (codigo === null || saida.includes(marca)), saida: saida.replace(`${marca}\n`, "") }),
  };
}
