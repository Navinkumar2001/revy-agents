#!/usr/bin/env node
// Git automático do brain: commita o que está pendente na pasta, um commit por
// pasta privada (e um para o compartilhado), e empurra. É o único processo que roda
// git na máquina; o timer e o painel chamam este mesmo script, e a trava impede os dois juntos.
//
// Todo commit sai como o dono (config/identidade-git.json, campo `padrao`), autor e committer,
// sem marca de agente (spec de 30 nov 2026). A mensagem vem de quem chama (a aprovação monta
// uma por tipo de proposta) ou, sem ela, diz o que mudou: "Update MEMORY.md".
//
// Uso:
//   node ops/empresa/git-sync.mjs                                              timer
//   node ops/empresa/git-sync.mjs --apenas a,b --mensagem "Add skill x"        aprovação
//
// Sai com 0 quando correu bem (inclusive sem rede) e com 2 quando há alerta.
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ambienteDeAutor, identidadeDe } from "../comum/identidade.mjs";

const TRAVA_VELHA_MS = 10 * 60 * 1000;
const LIMITE_OFFLINE_MS = 60 * 60 * 1000;
const TAMANHO_MAXIMO = 1024 * 1024;

// O valor casado nunca sai daqui: só o tipo e a linha.
const SEGREDOS = [
  ["chave privada", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["token do GitHub", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["chave de API", /\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,})/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["endereço secreto de agenda", /calendar\.google\.com\/calendar\/ical\/\S+\/private-[0-9a-f]+/i],
];
const ATRIBUICAO = /\b(?:senha|password|passwd|secret|segredo|token|api[_-]?key|chave)\b["']?\s*[:=]\s*["']?([^\s"'`<>]{12,})/i;

export function acharSegredos(texto, primeiraLinha = 1) {
  const achados = [];
  texto.split(/\r?\n/).forEach((linha, i) => {
    let tipo = SEGREDOS.find(([, re]) => re.test(linha))?.[0];
    const valor = linha.match(ATRIBUICAO)?.[1];
    // Valor com letra e número juntos: separa credencial de frase comum.
    if (!tipo && valor && /[A-Za-z]/.test(valor) && /\d/.test(valor)) tipo = "senha ou token";
    if (tipo) achados.push({ linha: primeiraLinha + i, tipo });
  });
  return achados;
}

// O que está em privado/<pessoa>/ pertence a essa pessoa e vai num commit só dela. O resto é
// compartilhado e vai num commit à parte.
export function donoDoCaminho(caminho) {
  const m = caminho.match(/^privado\/([^/]+)\//);
  return m && /^[a-z][a-z0-9-]*$/.test(m[1]) ? m[1] : null;
}

function git(raiz, args, { env = {}, entrada } = {}) {
  const r = spawnSync("git", args, {
    cwd: raiz,
    encoding: "utf8",
    input: entrada,
    timeout: 120_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env },
  });
  return { ok: r.status === 0, saida: (r.stdout ?? "").trimEnd(), erro: (r.stderr ?? "").trim() };
}

// O brain tem cópia no GitHub? Lá estão todos os projetos (projetos-do-agente.mjs). Sem saber responder, vale que tem: git que
// falhou e apelido de ssh (`git@pessoal:dono/repo`), que pode ser o GitHub. Remoto que é pasta e outro servidor com nome não contam.
export function brainNoGithub(raiz) {
  const r = git(raiz, ["remote", "-v"]);
  if (!r.ok) return !/not a git repository/i.test(r.erro);
  return r.saida.split("\n").filter(Boolean).some((l) => {
    const url = l.split("\t")[1]?.replace(/ \((?:fetch|push)\).*$/, "") ?? "";
    if (/^(?:file:|[/.~]|[A-Za-z]:[\\/])/.test(url)) return false;
    const servidor = /^[a-z+]+:\/\/(?:[^@/]*@)?([^/:]+)/i.exec(url)?.[1] ?? /^(?:[^@/]*@)?([^/:]+):/.exec(url)?.[1] ?? "";
    return /github/i.test(servidor) || !servidor.includes(".");
  });
}

function exigir(raiz, args, opcoes) {
  const r = git(raiz, args, opcoes);
  if (!r.ok) throw new Error(`git ${args.join(" ")} falhou: ${r.erro}`);
  return r.saida;
}

// `velha`: depois de quanto tempo a trava é de quem morreu com ela na mão.
export function pegarTrava(caminho, agora, velha = TRAVA_VELHA_MS) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const fd = openSync(caminho, "wx");
      writeFileSync(fd, `${process.pid} ${new Date(agora).toISOString()}\n`);
      closeSync(fd);
      return true;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      let idade;
      try {
        idade = Date.now() - statSync(caminho).mtimeMs;
      } catch {
        continue; // sumiu entre o open e o stat: tenta de novo
      }
      if (idade < velha) return false;
      rmSync(caminho, { force: true });
    }
  }
  return false;
}

function pendentes(raiz) {
  const saida = exigir(raiz, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);
  return saida.split("\0").filter(Boolean).map((item) => ({
    estado: item.slice(0, 2),
    caminho: item.slice(3),
  }));
}

// Em arquivo novo examina tudo; em arquivo já versionado, só as linhas que entram.
function segredosDoArquivo(raiz, { estado, caminho }) {
  if (estado.includes("D")) return [];
  const alvo = join(raiz, caminho);
  // Pasta inteira não rastreada (um .git aninhado faz o git listar a pasta, não os arquivos): não há texto a ler.
  if (!existsSync(alvo) || statSync(alvo).isDirectory() || statSync(alvo).size > TAMANHO_MAXIMO) return [];
  if (estado === "??" || estado.includes("A")) {
    const texto = readFileSync(alvo, "utf8");
    return texto.includes("\0") ? [] : acharSegredos(texto);
  }
  const achados = [];
  let linha = 0;
  for (const l of git(raiz, ["diff", "HEAD", "-U0", "--no-color", "--", caminho]).saida.split("\n")) {
    const bloco = l.match(/^@@ -\S+ \+(\d+)/);
    if (bloco) linha = Number(bloco[1]);
    else if (l.startsWith("+") && !l.startsWith("+++")) achados.push(...acharSegredos(l.slice(1), linha++));
  }
  return achados;
}

// Sem mensagem de quem chamou: o verbo pelo que aconteceu (só novos, só apagados ou o resto) e até 3 caminhos.
export function mensagemDosArquivos(itens) {
  const verbo = itens.every((i) => i.estado === "??" || i.estado.includes("A")) ? "Add"
    : itens.every((i) => i.estado.includes("D")) ? "Delete" : "Update";
  const caminhos = itens.map((i) => i.caminho).sort();
  return `${verbo} ${caminhos.slice(0, 3).join(", ")}${caminhos.length > 3 ? ` (+${caminhos.length - 3})` : ""}`;
}

function commitar(raiz, comoDono, itens, mensagem) {
  const arquivos = itens.map((i) => i.caminho).sort();
  exigir(raiz, ["add", "-A", "--", ...arquivos]);
  if (git(raiz, ["diff", "--cached", "--quiet"]).ok) return null;
  exigir(raiz, ["-c", "commit.gpgsign=false", "commit", "-q", "-m", mensagem ?? mensagemDosArquivos(itens), "--", ...arquivos], { env: comoDono });
  return { arquivos, sha: exigir(raiz, ["rev-parse", "HEAD"]) };
}

function rebaseEmAndamento(gitDir) {
  return existsSync(join(gitDir, "rebase-merge")) || existsSync(join(gitDir, "rebase-apply"));
}

function executar({ raiz, gitDir, mensagem, remoto, agora, apenas }) {
  const r = { status: "limpo", commits: [], retidos: [], alertas: [] };
  const estadoArq = join(gitDir, "brain-sync-estado.json");
  const estado = existsSync(estadoArq) ? JSON.parse(readFileSync(estadoArq, "utf8")) : {};
  const antigos = estado.alertas ?? {};
  estado.alertas = {};
  const alertar = (tipo, detalhe) => {
    const chave = `${tipo}:${detalhe}`;
    estado.alertas[chave] = antigos[chave] ?? new Date(agora).toISOString();
    r.alertas.push({ tipo, detalhe, novo: !antigos[chave], desde: estado.alertas[chave] });
  };

  // Execução anterior morreu no meio do rebase: desfaz e recomeça do trabalho local.
  if (rebaseEmAndamento(gitDir)) git(raiz, ["rebase", "--abort"]);

  // Sem a identidade não sai commit (lança antes do primeiro); o rebase ainda usa a do git da máquina.
  let identidade = null, semIdentidade = null;
  try { identidade = identidadeDe(raiz, null); } catch (e) { semIdentidade = e; }
  const comoDono = identidade ? ambienteDeAutor(identidade) : {};

  const grupos = new Map();
  // `apenas` restringe a rodada a alguns caminhos (pasta termina em "/"). É como a
  // aprovação commita só o que ela mexeu, num commit só, com a mensagem que ela montou.
  const dentro = (caminho) => !apenas || apenas.some((a) => (a.endsWith("/") ? caminho.startsWith(a) : caminho === a));
  for (const item of pendentes(raiz)) {
    if (!dentro(item.caminho)) continue;
    const achados = segredosDoArquivo(raiz, item);
    if (achados.length) {
      r.retidos.push(...achados.map((a) => ({ arquivo: item.caminho, ...a })));
      continue;
    }
    // Um commit por pasta privada: reverter o de uma pessoa não mexe no de outra.
    const grupo = mensagem ? "" : donoDoCaminho(item.caminho) ?? "";
    grupos.set(grupo, [...(grupos.get(grupo) ?? []), item]);
  }
  if (grupos.size && semIdentidade) throw semIdentidade;
  for (const grupo of [...grupos.keys()].sort()) {
    const commit = commitar(raiz, comoDono, grupos.get(grupo), mensagem);
    if (commit) r.commits.push(commit);
  }
  for (const arquivo of new Set(r.retidos.map((x) => x.arquivo))) {
    const linhas = r.retidos.filter((x) => x.arquivo === arquivo).map((x) => `${x.linha} (${x.tipo})`).join(", ");
    alertar("segredo", `${arquivo}: linha ${linhas}. Ficou fora do commit.`);
  }

  const ramo = exigir(raiz, ["symbolic-ref", "--short", "HEAD"]);
  const offline = (detalhe) => {
    estado.offlineDesde ??= new Date(agora).toISOString();
    if (agora - Date.parse(estado.offlineDesde) > LIMITE_OFFLINE_MS) {
      alertar("sem-push", `sem conseguir falar com o remoto desde ${estado.offlineDesde}`);
    }
    r.status = "offline";
    r.detalhe = detalhe;
  };

  // Workspace local, sem remoto: o commit acima basta, e falta de remoto não é queda de rede.
  if (!git(raiz, ["remote", "get-url", remoto]).ok) {
    delete estado.offlineDesde;
    r.status = "local";
    writeFileSync(estadoArq, JSON.stringify(estado, null, 2));
    return r;
  }

  const fetch = git(raiz, ["fetch", "-q", remoto]);
  if (!fetch.ok) {
    offline(fetch.erro);
  } else {
    const alvo = `${remoto}/${ramo}`;
    const temRemoto = git(raiz, ["rev-parse", "-q", "--verify", `refs/remotes/${alvo}`]).ok;
    const contar = (faixa) => Number(exigir(raiz, ["rev-list", "--count", faixa]));
    const puxou = temRemoto && contar(`HEAD..${alvo}`) > 0;
    let conflito = false;
    if (puxou) {
      const rebase = git(raiz, ["rebase", "--autostash", alvo], { env: comoDono });
      if (!rebase.ok) {
        // Nada se perde: o rebase é desfeito e os commits locais ficam como estavam.
        git(raiz, ["rebase", "--abort"]);
        conflito = true;
        alertar("conflito", `o ramo ${ramo} divergiu do remoto e o rebase automático não resolveu`);
        r.status = "conflito";
      }
    }
    if (!conflito) {
      const aEnviar = temRemoto ? contar(`${alvo}..HEAD`) : 1;
      const push = aEnviar ? git(raiz, ["push", "-q", "-u", remoto, `HEAD:${ramo}`]) : { ok: true };
      if (push.ok) {
        delete estado.offlineDesde;
        r.status = r.commits.length || aEnviar || puxou ? "ok" : "limpo";
      } else {
        offline(push.erro);
      }
    }
  }

  writeFileSync(estadoArq, JSON.stringify(estado, null, 2));
  return r;
}

export function sync({ raiz = process.cwd(), mensagem, remoto = "origin", agora = Date.now(), apenas } = {}) {
  raiz = resolve(raiz);
  // Uma linha só; vazia vale como ausente.
  mensagem = String(mensagem ?? "").split(/\r?\n/)[0].trim() || undefined;
  const gitDir = resolve(raiz, exigir(raiz, ["rev-parse", "--git-dir"]));
  // `.git/brain-sync-pausado` segura a rodada automática (refactor em andamento na main, por exemplo);
  // a aprovação, que só commita o que ela mexeu (`apenas`), continua.
  if (!apenas && existsSync(join(gitDir, "brain-sync-pausado"))) return { status: "pausado", commits: [], retidos: [], alertas: [] };
  const trava = join(gitDir, "brain-sync.lock");
  if (!pegarTrava(trava, agora)) return { status: "ocupado", commits: [], retidos: [], alertas: [] };
  try {
    return executar({ raiz, gitDir, mensagem, remoto, agora, apenas });
  } finally {
    rmSync(trava, { force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (nome) => {
    const i = process.argv.indexOf(nome);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  // --apenas a,b: só esses caminhos, como faz a aprovação de uma proposta; --mensagem: a do commit.
  const r = sync({ raiz: arg("--raiz"), mensagem: arg("--mensagem"), apenas: arg("--apenas")?.split(",").filter(Boolean) });
  console.log(JSON.stringify(r));
  process.exit(r.alertas.length ? 2 : 0);
}
