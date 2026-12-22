// Roda o comando de checagem do repo depois de cada volta do Dev. Teto de tempo: passou, mata a árvore e conta como falha.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { ambienteDoFilho } from "../claude-code/ambiente.mjs";
import { portaoPadrao } from "../claude-code/ciclo.mjs";
import { FALTOU_MEMORIA, comandoNoEscopo } from "../claude-code/escopos.mjs";
import { lideraGrupo, matarArvore } from "../comum/arvore.mjs";

const MAX_SAIDA = 8000;
// As linhas que dizem qual teste falhou, da saída inteira: a `saida` guarda só o fim, e com muitos arquivos o começo da lista de
// falhas (e o arquivo de cada uma) se perde. É com elas que a falha é comparada com a da main (base.mjs).
const LINHA_DE_FALHA = /^(?:# Subtest: |test at |not ok \d+ - |✖ |ℹ fail |# fail )/;
const MAX_LINHAS_DE_FALHA = 2000;
export function coletorDeFalhas() {
  let resto = "";
  const linhas = [];
  const guardar = (l) => { if (linhas.length < MAX_LINHAS_DE_FALHA && LINHA_DE_FALHA.test(l.trim())) linhas.push(l.replace(/\r$/, "")); };
  return {
    escrever(pedaco) {
      const partes = (resto + pedaco).split("\n");
      resto = partes.pop();
      for (const l of partes) guardar(l);
    },
    texto() { if (resto) { guardar(resto); resto = ""; } return linhas.join("\n"); },
  };
}
const TEMPO_ESGOTADO = "tempo esgotado";
// O comando saiu, mas algo que ele abriu (um servidor) ainda segura a saída: espera isto pelo resto dela, mata o que sobrou e acaba.
const PRAZO_DA_SAIDA_MS = 2000;
const SEM_MEMORIA = "sem memória";
const INTERROMPIDA = "checagem interrompida";

export function assinaturaDaFalha(saida) {
  const linhas = String(saida ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(-20)
    .map((l) => l.replace(/\/tmp\/[^\s'"]*/g, "").replace(/\d/g, "#"));
  return createHash("sha1").update(linhas.join("\n")).digest("hex").slice(0, 12);
}

// Sem systemd (Mac, Docker), a checagem sobrevive ao painel que cai. A `marca` (o despacho do card) fica na linha de comando do shell, que
// lidera o grupo, para a subida seguinte provar que o pid ainda é dela antes de matar. No Windows o cmd.exe morre com o painel.
export function comandoComMarca(comando, marca, plataforma = process.platform) {
  if (plataforma === "win32" || typeof marca !== "string" || !/^[\w-]+$/.test(marca)) return comando;
  return `: revy-checagem ${marca}\n{ ${comando}\n}\nexit $?`;
}

// No Linux com systemd o comando roda num scope próprio (comandoNoEscopo), que é parado em todo fim; a subida do painel para o que sobrar.
// `sinal` (card cancelado ou parado): mata a árvore e volta como interrompida. `coletor`: recebe a saída inteira (coletorDeFalhas).
function rodarComando(comando, { cwd, env, limiteMs, sinal, coletor = null, marca = null, aoProcesso = null, escopo = {} }) {
  return new Promise((fim) => {
    if (sinal?.aborted) return fim({ codigo: null, saida: "", passou: false, abortado: true });
    const c = comandoNoEscopo({ bin: "/bin/sh", args: ["-c", comando], ambiente: env, ...escopo });
    let saida = "", passou = false, acabou = false, filho, sobra;
    const cortar = (s) => (s.length > MAX_SAIDA ? s.slice(-MAX_SAIDA) : s);
    const aoAbortar = () => { matarArvore(filho); concluir({ codigo: null, saida, passou: false, abortado: true }); };
    const concluir = (r) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(relogio); clearTimeout(sobra);
      sinal?.removeEventListener("abort", aoAbortar);
      try { filho?.stdout?.destroy(); filho?.stderr?.destroy(); } catch { /* já fechou */ }
      if (!c.escopo) return fim(r);
      c.parar().then(() => fim({ ...r, ...(r.passou || r.abortado ? {} : c.lerFim({ codigo: r.codigo, saida: r.saida })) }));
    };
    const opcoes = { cwd, env: c.env, windowsHide: true, detached: lideraGrupo(), stdio: ["ignore", "pipe", "pipe"] };
    try { filho = c.escopo ? (escopo.spawn ?? spawn)(c.comando, c.args, opcoes) : spawn(comandoComMarca(comando, marca), { ...opcoes, shell: true }); }
    catch (e) { return fim({ codigo: 1, saida: String(e.message), passou: false }); }
    if (filho.pid && !c.escopo) aoProcesso?.({ pid: filho.pid });
    const relogio = setTimeout(() => { passou = true; matarArvore(filho); concluir({ codigo: null, saida, passou: true }); }, Math.max(1, limiteMs));
    sinal?.addEventListener("abort", aoAbortar, { once: true });
    filho.stdout.setEncoding("utf8"); // o ✖ não se parte entre dois pedaços
    filho.stdout.on("data", (d) => { coletor?.escrever(d); saida = cortar(saida + d); });
    filho.stderr.on("data", (d) => { saida = cortar(saida + d); });
    filho.on("error", (e) => concluir({ codigo: 1, saida: cortar(saida + e.message), passou }));
    filho.on("exit", (codigo) => { if (!acabou) sobra = setTimeout(() => { if (lideraGrupo()) matarArvore(filho); concluir({ codigo, saida, passou }); }, PRAZO_DA_SAIDA_MS); });
    filho.on("close", (codigo) => concluir({ codigo, saida, passou }));
  });
}

// `npm ci` numa pasta cujo node_modules é atalho esvazia o alvo: em 13 dez 2026 foi o node_modules do motor em produção.
// Tira só o atalho; o que ele aponta fica.
export function tirarAtalhoDeDependencias(cwd) {
  const pasta = join(cwd, "node_modules");
  try { if (!lstatSync(pasta).isSymbolicLink()) return false; } catch { return false; }
  try { unlinkSync(pasta); } catch { rmdirSync(pasta); /* junção do Windows */ }
  return true;
}

export async function rodarChecagem({ cwd, preparo, checagem, tempoMs = 20 * 60_000, ambiente = {}, sinal, marca = null, aoProcesso = null, escopo = {} }) {
  const env = { ...ambienteDoFilho(process.env), ...ambiente };
  const fimEm = Date.now() + tempoMs;
  if (preparo && String(preparo).trim()) tirarAtalhoDeDependencias(cwd);
  let acumulado = "";
  for (const comando of [preparo, checagem]) {
    if (!comando || !String(comando).trim()) continue;
    // `fase` diz onde quebrou: a falha do preparo (npm ci) nunca é comparada com a base.
    const fase = comando === preparo && comando !== checagem ? "preparo" : "checagem";
    const coletor = fase === "checagem" ? coletorDeFalhas() : null;
    const r = await rodarComando(comando, { cwd, env, limiteMs: fimEm - Date.now(), sinal, coletor, marca, aoProcesso, escopo });
    if (r.abortado) return { ok: false, saida: INTERROMPIDA, assinatura: INTERROMPIDA, interrompida: true };
    if (r.passou) return { ok: false, saida: `${acumulado}${r.saida}\n${TEMPO_ESGOTADO}`.trim().slice(-MAX_SAIDA), assinatura: TEMPO_ESGOTADO, fase };
    acumulado = (acumulado + r.saida).slice(-MAX_SAIDA);
    if (r.semMemoria) return { ok: false, semMemoria: true, saida: `${acumulado}\n${FALTOU_MEMORIA}`.trim().slice(-MAX_SAIDA), assinatura: SEM_MEMORIA, fase };
    const linhasDeFalha = coletor?.texto();
    if (r.codigo !== 0) return { ok: false, saida: acumulado, assinatura: assinaturaDaFalha(acumulado), fase, codigo: r.codigo, ...(linhasDeFalha && { linhasDeFalha }) };
  }
  return { ok: true, saida: acumulado, assinatura: "" };
}

// Card do próprio workspace: a checagem é o portão do próprio brain, no mesmo formato.
// `sinal` (o Parar do dono): o portão mata o lint ou os testes em curso; volta como a checagem interrompida.
export async function checagemDoBrain({ cwd, raiz, portao = portaoPadrao, sinal }) {
  const r = await portao({ cwd, raiz, ...(sinal && { sinal }) });
  if (r.ok) return { ok: true, saida: "", assinatura: "" };
  if (r.parado) return { ok: false, saida: INTERROMPIDA, assinatura: INTERROMPIDA, interrompida: true };
  const saida = String(r.erro ?? "").slice(-MAX_SAIDA);
  return { ok: false, saida, assinatura: assinaturaDaFalha(saida), ...(r.semMemoria && { semMemoria: true }) };
}

