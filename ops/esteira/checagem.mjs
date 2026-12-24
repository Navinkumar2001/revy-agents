// Roda o comando de checagem do repo depois de cada volta do Dev. Teto de tempo: passou, mata a árvore e conta como falha.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ambienteDoFilho } from "../claude-code/ambiente.mjs";
import { portaoPadrao } from "../claude-code/ciclo.mjs";
import { FALTOU_MEMORIA, comandoNoEscopo } from "../claude-code/escopos.mjs";
import { lideraGrupo, matarArvore } from "../comum/arvore.mjs";
import { MASCARA } from "../comum/mascara.mjs";
import { ambienteDasFerramentas, falhaDaLinha, tirarAtalhosDeInstalacao } from "./ferramentas.mjs";

const MAX_SAIDA = 8000;
// As linhas que dizem qual teste falhou, da saída inteira: a `saida` guarda só o fim, e com muitos arquivos o começo da lista de
// falhas (e o arquivo de cada uma) se perde. É com elas que a falha é comparada com a da main (base.mjs).
const LINHA_DE_FALHA = /^(?:# Subtest: |test at |not ok \d+ - |✖ |ℹ fail |# fail )/;
const MAX_LINHAS_DE_FALHA = 2000;
export function coletorDeFalhas() {
  let resto = "";
  const linhas = [];
  const guardar = (l) => { if (linhas.length < MAX_LINHAS_DE_FALHA && (LINHA_DE_FALHA.test(l.trim()) || falhaDaLinha(l))) linhas.push(l.replace(/\r$/, "")); };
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

// O banco de TESTE do servidor, a única variável do .env que a checagem recebe, e só se o código do card fala dela: sem ele os testes de
// banco pulam e ela fica verde sem os ter rodado (23 dez 2026: 362 de 578). Apontando para o banco de verdade, ou sem dar para comparar os
// dois, não vai: esses testes criam e apagam esquema.
const VARIAVEL = "BRAIN_DB_URL_TESTE";
const endereco = (url) => { const u = new URL(url); return `${u.hostname.replace(/^(?:localhost|\[::1\])$/i, "127.0.0.1").toLowerCase()}:${u.port || 5432}${u.pathname}`; };
// No mesmo servidor, o usuário do banco de verdade (ou o administrador) abre os dois: bastaria o teste, escrito pelo modelo, trocar o nome.
const alcancaOReal = (teste, real) => {
  const [t, r] = [new URL(teste), new URL(real)], servidor = (u) => endereco(u.href).split("/")[0];
  return servidor(t) === servidor(r) && (!t.username || t.username === r.username || t.username === "postgres");
};
const usaOBanco = (cwd) => spawnSync("git", ["grep", "-qF", VARIAVEL], { cwd, stdio: "ignore", timeout: 20_000, windowsHide: true }).status === 0;
export function bancoDaChecagem(cwd, { env = process.env, usa = usaOBanco } = {}) {
  const teste = String(env[VARIAVEL] ?? "").trim(), real = String(env.BRAIN_DB_URL ?? "").trim();
  if (!teste || !usa(cwd)) return null;
  if (real) try { if (endereco(teste) === endereco(real) || alcancaOReal(teste, real)) return null; } catch { return null; }
  return teste;
}

// Quantos testes a saída diz que foram pulados: eles não provam nada, mesmo com a checagem verde. Cada `node --test` dá um resumo (soma);
// dos outros vale a maior conta de uma linha, porque há quem repita o total.
export function testesPulados(saida) {
  const texto = String(saida ?? ""), contas = (re) => [...texto.matchAll(re)].map((m) => Number(m[1] ?? m[2]));
  const doNode = contas(/^(?:#|ℹ) skipped (\d+)\s*$/gm);
  if (doNode.length) return doNode.reduce((a, b) => a + b, 0);
  return Math.max(0, ...contas(/^(?!\s*Test (?:Files|Suites)\b).*?(?:\b(\d+) (?:skipped|ignored)\b|\bskipped: *(\d+)\b)/gim));
}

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

// O `python3 -m venv .venv` que falhou por falta do ensurepip: o mesmo preparo, com o ambiente feito pelo venv-sem-pip.py. Senão, null.
const VENV_SEM_PIP = fileURLToPath(new URL("./venv-sem-pip.py", import.meta.url));
export function preparoSemEnsurepip(preparo, saida) {
  if (!/ensurepip is not\s+available/i.test(saida ?? "")) return null;
  const outro = String(preparo).replace(/^(python3?) -m venv (?=(?:--system-site-packages )?\.venv && )/, (_, py) => `${py} '${VENV_SEM_PIP.replaceAll("'", "'\\''")}' `);
  return outro === preparo ? null : outro;
}

// `banco` (bancoDaChecagem): vai só ao comando dos testes, nunca ao preparo, que roda script de pacote de fora.
export async function rodarChecagem({ cwd, preparo, checagem, tempoMs = 20 * 60_000, ambiente = {}, banco = null, sinal, marca = null, aoProcesso = null, escopo = {} }) {
  const env = { ...ambienteDoFilho(process.env), ...ambienteDasFerramentas(), ...ambiente };
  // A saída vai ao diário do card e ao Dev: sem o endereço do banco, que leva a senha.
  const semSenha = (s) => (banco ? s.replaceAll(banco, MASCARA) : s);
  const fimEm = Date.now() + tempoMs;
  if (preparo && String(preparo).trim()) tirarAtalhosDeInstalacao(cwd);
  let acumulado = "";
  for (const comando of [preparo, checagem]) {
    if (!comando || !String(comando).trim()) continue;
    // `fase` diz onde quebrou: a falha do preparo (npm ci) nunca é comparada com a base.
    const fase = comando === preparo && comando !== checagem ? "preparo" : "checagem";
    const coletor = fase === "checagem" ? coletorDeFalhas() : null;
    const rodar = (c) => rodarComando(c, { cwd, env: fase === "checagem" && banco ? { ...env, [VARIAVEL]: banco } : env, limiteMs: fimEm - Date.now(), sinal, coletor, marca, aoProcesso, escopo });
    let r = await rodar(comando);
    const semPip = fase === "preparo" && r.codigo !== 0 && !r.abortado && !r.passou && preparoSemEnsurepip(comando, r.saida);
    if (semPip) {
      // Também não deu (sem internet, Python antigo): vale a primeira falha, que diz ao dono o que instalar.
      const outra = await rodar(semPip);
      if (outra.codigo === 0 || outra.abortado || outra.passou || outra.semMemoria) r = outra;
    }
    r.saida = semSenha(r.saida);
    if (r.abortado) return { ok: false, saida: INTERROMPIDA, assinatura: INTERROMPIDA, interrompida: true };
    if (r.passou) return { ok: false, saida: `${acumulado}${r.saida}\n${TEMPO_ESGOTADO}`.trim().slice(-MAX_SAIDA), assinatura: TEMPO_ESGOTADO, fase };
    acumulado = (acumulado + r.saida).slice(-MAX_SAIDA);
    if (r.semMemoria) return { ok: false, semMemoria: true, saida: `${acumulado}\n${FALTOU_MEMORIA}`.trim().slice(-MAX_SAIDA), assinatura: SEM_MEMORIA, fase };
    const linhasDeFalha = coletor && semSenha(coletor.texto());
    if (r.codigo !== 0) return { ok: false, saida: acumulado, assinatura: assinaturaDaFalha(acumulado), fase, codigo: r.codigo, ...(linhasDeFalha && { linhasDeFalha }) };
  }
  const pulados = testesPulados(acumulado);
  return { ok: true, saida: acumulado, assinatura: "", ...(pulados && { pulados }) };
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

