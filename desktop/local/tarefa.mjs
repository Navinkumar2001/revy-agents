// Os passos pesados do modo B, num processo à parte (o próprio app rodando como Node), para a janela não travar.
// Usa as mesmas funções do instalador por terminal (ops/operacao/instalar-*.mjs): nada de lógica de workspace duplicada.
//
//   <node> tarefa.mjs workspace   cria ou completa o workspace (modelo, git, dono, .env, primeiro commit), sem senha
//   <node> tarefa.mjs baixar      OpenClaw na versão fixa do motor (do instalador, ou pelo npm) e Claude Code na versão fixa
//                                 do app, na pasta de dados
//   <node> tarefa.mjs migrar      cria a base `brain` se falta e roda as migrações
//   <node> tarefa.mjs parar       mata serviços deste workspace (para o app subir de novo)
//
// O pedido chega em JSON pelo stdin. Cada linha do stdout é um JSON:
// { passo, texto, fracao?, teto? } para o progresso, { ok: true, ... } no fim, ou { erro } (sem segredo). `fracao` (0 a 1)
// é quanto do passo já andou de verdade; `teto`, até onde a tela pode adiantar sozinha (progresso.js). O texto é para
// quem não sabe o que é npm nem OpenClaw: os nomes técnicos ficam no log.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { extrairComTar, pacoteDaVersao } from "./openclaw-pronto.mjs";
import { fracaoDoArquivo, leitorDoNpm, npmQueConta } from "./progresso-npm.mjs";

const dizer = (objeto) => process.stdout.write(`${JSON.stringify(objeto)}\n`);
const progresso = (passo, texto, extra = {}) => dizer({ passo, texto, ...extra });

// Avisos de fração de um passo: no máximo um a cada 200 ms (o fim de cada marco passa sempre).
function avisosDe(passo, texto) {
  let ultimo = 0, pendente = null, relogio = null;
  const mandar = () => { relogio = null; if (pendente) { progresso(passo, texto, pendente); pendente = null; ultimo = Date.now(); } };
  let dado = null;
  const avisar = (f) => {
    if (dado && f.fracao === dado.fracao && f.teto === dado.teto) return; // nada de novo
    dado = f;
    pendente = f;
    if (relogio) return;
    const falta = 200 - (Date.now() - ultimo);
    if (falta <= 0) mandar();
    else relogio = setTimeout(mandar, falta);
  };
  avisar.fim = () => { clearTimeout(relogio); mandar(); };
  return avisar;
}

async function lerPedido() {
  let texto = "";
  for await (const parte of process.stdin) texto += parte;
  return JSON.parse(texto || "{}");
}

const doMotor = (motor, rel) => import(pathToFileURL(join(motor, ...rel.split("/"))).href);

async function workspace({ motor, workspace: ws, nome, email }) {
  const W = await doMotor(motor, "ops/operacao/instalar-workspace.mjs");
  const { gravarAtomico } = await doMotor(motor, "ops/comum/util.mjs");
  const ehWorkspace = existsSync(join(ws, "config", "cliente.json"));
  if (!ehWorkspace && W.temOutrasCoisas(ws)) {
    throw new Error("Essa pasta já tem outras coisas. Escolha uma pasta vazia (ou a de um Revy Agents que já existia).");
  }
  mkdirSync(ws, { recursive: true });
  const texto = ehWorkspace ? "Conferindo a pasta da Revy" : "Criando a pasta da Revy";
  progresso("workspace", texto, { fracao: 0, teto: 0.3 });
  W.copiarModelo(ws);
  progresso("workspace", texto, { fracao: 0.3, teto: 0.5 });
  W.garantirGit(ws);
  // Nome e e-mail vêm da tela: valem mais que o git config que a pessoa tiver (o identidadeDoGit lê este arquivo antes).
  if (nome && email) gravarAtomico(join(ws, "config", "identidade-git.json"), JSON.stringify({ padrao: { nome, email }, repos: {} }, null, 2) + "\n");
  const identidade = await W.identidadeDoGit(ws, { terminal: false });
  const { donoDe, lerPessoas } = await doMotor(motor, "ops/pessoas/pessoa.mjs");
  const donoDeAntes = donoDe(lerPessoas(ws)); // abrir de novo numa pasta que já era do Revy Agents mantém o dono dela
  const dono = W.registrarDono(ws, donoDeAntes ?? W.donoDaInstalacao({ dono: nome, nomeGit: identidade.nome }));
  progresso("workspace", texto, { fracao: 0.5, teto: 0.7 });
  const { portas } = await W.prepararEnv(ws);
  progresso("workspace", texto, { fracao: 0.7, teto: 0.9 });
  W.primeiroCommit(ws, { identidade });
  progresso("workspace", texto, { fracao: 1, teto: 1 });
  dizer({ ok: true, dono, portas });
}

// O binário do Claude Code vem num pacote por plataforma, um arquivo só que o npm extrai enquanto baixa: o tamanho dele
// no disco, contra o `unpackedSize` do registro, é o progresso de verdade desse passo.
const PACOTE_DO_BINARIO = `@anthropic-ai/claude-code-${process.platform}-${process.arch}`;
async function tamanhoNoRegistro(pacote, versao) {
  const registro = (process.env.npm_config_registry || "https://registry.npmjs.org/").replace(/\/?$/, "/");
  try {
    const r = await fetch(`${registro}${pacote.replace("/", "%2f")}/${versao}`, { signal: AbortSignal.timeout(5000) });
    return r.ok ? Number((await r.json())?.dist?.unpackedSize) || null : null;
  } catch { return null; }
}

// O OpenClaw que veio no instalador (resources/openclaw/), se é da versão fixa: segundos em vez de minutos. Devolve null
// se ficou pronto, ou por que não (aí vai o npm, que é a reserva).
async function doInstalador(R, motor, fixa, pasta) {
  const pacote = pacoteDaVersao(pasta, fixa);
  if (!pacote) return "o instalador não trouxe esta versão";
  const texto = "Só na primeira vez";
  const avisar = avisosDe("openclaw", texto);
  avisar({ fracao: 0, teto: 0.1 });
  const aoAndar = (f) => avisar({ fracao: Math.round(f * 1000) / 1000, teto: Math.min(0.99, Math.round((f + 0.1) * 1000) / 1000) });
  try {
    await R.instalarDoPacote({ motor, arquivo: pacote.arquivo, extrair: extrairComTar({ entradas: pacote.entradas, aoAndar }) });
  } catch (e) {
    avisar.fim();
    return String(e?.message ?? e);
  }
  avisar.fim();
  progresso("openclaw", texto, { fracao: 1, teto: 1 });
  return null;
}

async function baixar({ motor, runtime, claude, claudeCode, node, npm, openclawPronto }) {
  const R = await doMotor(motor, "ops/operacao/instalar-runtime.mjs");
  const fixa = R.versaoFixa(motor);
  let openclaw = "em-dia", semInstalador = null;
  if (R.runtimeEmDia(motor)) progresso("openclaw", "Já está aqui", { fracao: 1, teto: 1 });
  else if (!(semInstalador = await doInstalador(R, motor, fixa, openclawPronto))) openclaw = "instalador";
  else {
    openclaw = "npm";
    const texto = "Na primeira vez leva uns minutos";
    progresso("openclaw", texto, { fracao: 0, teto: 0.12 });
    const avisar = avisosDe("openclaw", texto);
    const ler = leitorDoNpm({ raiz: "openclaw" });
    await R.instalarRuntime({ motor, node, npm, executar: npmQueConta((l) => { const f = ler(l); if (f) avisar(f); }) });
    avisar.fim();
    progresso("openclaw", texto, { fracao: 1, teto: 1 });
  }
  const exe = join(claude, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
  const versao = (() => { try { return JSON.parse(readFileSync(join(claude, "node_modules", "@anthropic-ai", "claude-code", "package.json"), "utf8")).version; } catch { return null; } })();
  if (versao === claudeCode && existsSync(exe)) progresso("claude", "Já está aqui", { fracao: 1, teto: 1 });
  else {
    const texto = "Também só na primeira vez";
    progresso("claude", texto, { fracao: 0, teto: 0.05 });
    mkdirSync(claude, { recursive: true });
    const avisar = avisosDe("claude", texto);
    const esperado = tamanhoNoRegistro(PACOTE_DO_BINARIO, claudeCode);
    const binario = join(claude, "node_modules", ...PACOTE_DO_BINARIO.split("/"), process.platform === "win32" ? "claude.exe" : "claude");
    // Pelo log, até o npm começar a extrair o binário (antes disso o arquivo pode ser o da versão anterior); daí, pelos bytes.
    let medindo = null, comecou = false, acabou = false, doLog = { fracao: 0, teto: 0.05 };
    const ler = leitorDoNpm({
      raiz: "@anthropic-ai/claude-code",
      pesoDaRaiz: 0.05,
      aoComecarA: async (nome) => {
        if (nome !== PACOTE_DO_BINARIO || comecou) return;
        comecou = true;
        const total = await esperado;
        if (!total || acabou) return;
        medindo = setInterval(() => {
          const f = fracaoDoArquivo(binario, total);
          if (f !== null) avisar({ fracao: Math.round(Math.max(doLog.fracao, 0.05 + 0.9 * f) * 1000) / 1000, teto: 0.95 });
        }, 300);
      },
    });
    const r = await R.rodarNpm(["install", "--prefix", claude, "--no-fund", "--no-audit", "--save-exact", `@anthropic-ai/claude-code@${claudeCode}`], {
      cwd: claude, node, npm,
      executar: npmQueConta((l) => { const f = ler(l); if (f) { doLog = f; if (!medindo) avisar(f); } }),
    });
    acabou = true;
    clearInterval(medindo);
    avisar.fim();
    if (r.status !== 0 || !existsSync(exe)) throw new Error(`o Claude Code não foi baixado: ${r.stderr.split(/\r?\n/).filter((l) => l.trim()).pop() ?? "sem detalhe"}`);
    progresso("claude", texto, { fracao: 1, teto: 1 });
  }
  dizer({ ok: true, runtime, claude: exe, openclaw, ...(semInstalador ? { semInstalador } : {}) });
}

async function migrar({ motor, url }) {
  const B = await doMotor(motor, "ops/comum/banco.mjs");
  progresso("banco", "Arrumando seus dados", { fracao: 0.6, teto: 0.75 });
  const u = new URL(url);
  const base = decodeURIComponent(u.pathname.slice(1));
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const adm = B.abrir(admin.toString());
  try {
    const { rows } = await adm.consultar("select 1 from pg_database where datname = $1", [base]);
    if (!rows.length) await adm.consultar(`create database "${base.replace(/"/g, "")}"`);
  } finally {
    await adm.fechar().catch(() => {});
  }
  const banco = B.abrir(url);
  try {
    progresso("banco", "Arrumando seus dados", { fracao: 0.7, teto: 0.95 });
    await B.migrar(banco);
  } finally {
    await banco.fechar().catch(() => {});
  }
  dizer({ ok: true });
}

// Para serviços deste workspace pela caça do `servico.mjs parar` (a linha de comando com --raiz, e o gateway órfão do
// perfil, que o taskkill /T não alcança: o `exec` do bash do MinGit solta o processo da árvore). Quem os sobe de novo é o app.
async function parar({ motor, workspace: ws, nomes }) {
  const S = await doMotor(motor, "ops/operacao/servico.mjs");
  const mortos = S.parar(nomes, { raiz: ws }).flatMap((r) => r.mortos);
  // O app aberto pelo "Abrir o app" fecha com o painel, também quando ele é mais um que o `exec` soltou da árvore.
  if (nomes.includes("painel")) await (await doMotor(motor, "ops/esteira/abrir-app.mjs")).fecharOQueFicou(ws);
  dizer({ ok: true, mortos });
}

const PASSOS = { workspace, baixar, migrar, parar };
try {
  const passo = PASSOS[process.argv[2]];
  if (!passo) throw new Error(`passo desconhecido: ${process.argv[2]}`);
  await passo(await lerPedido());
  process.exitCode = 0;
} catch (e) {
  dizer({ erro: String(e?.message ?? e) });
  process.exitCode = 1;
}
