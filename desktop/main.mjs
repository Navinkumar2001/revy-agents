// App de desktop do Revy Agents, com dois modos.
// A: uma janela para o painel que roda no servidor (VPS). As telas vêm do servidor.
// B: tudo neste computador. O app cria o workspace, sobe o Postgres embutido e os serviços do motor como filhos e
//    abre o painel local. Fechar a janela esconde; Sair desliga os serviços e, por último, o banco (local/modo-local.mjs).
//    Windows e Mac (logica.mjs, temModoLocal).
import { app, BrowserWindow, Tray, Menu, shell, globalShortcut, nativeImage, ipcMain, Notification, session, powerMonitor, nativeTheme, dialog, clipboard } from "electron";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizarEndereco, enderecoInicial, enderecoDasConfiguracoes, guardarNavegacao, permissaoDaPagina, agenteSemElectron, idiomaDoApp, trocarIdioma, enderecoDoAviso, calarAviso, proximoPonto, enderecoNoNavegador, naOrigemDoPainel, podeFalarDaAtualizacao, primeiraTela, temModoLocal, itensDoMenuDeContexto, menuDaAplicacao } from "./logica.mjs";
import { conferirPrimeiraAbertura, pastaPadrao, trocarDeModo, voltaAoLocal } from "./local/logica-local.mjs";
import { criarModoLocal, limparSobrasDoLocal } from "./local/modo-local.mjs";
import { entrarComBilhete } from "./local/sessao.mjs";
import { criarGoogleDoApp } from "./google.mjs";
import { criarAtualizacao, fonteDaAtualizacao } from "./atualizacao.mjs";
import { bundleDoExe, criarAtualizadorMac, ioDoMac, lugarRecusado, PAGINA_DO_RELEASE } from "./atualizacao-mac.mjs";
import atualizador from "electron-updater";
import "./paginas/textos.js"; // põe RevyTextos no globalThis

const { traduzir: tx } = globalThis.RevyTextos;
const menuEm = (itens) => itens.map((i) => (i.label ? { ...i, label: tx(i.label) } : i));
const aqui = dirname(fileURLToPath(import.meta.url));
const ATALHO = "CommandOrControl+Alt+R";
const ESCONDIDO = process.argv.includes("--escondido");
const AVISOS_A_CADA_MS = 20_000;
const MAC = process.platform === "darwin";

let janela = null;
let bandeja = null;
let saindo = false;
let local = null; // o modo B, quando ligado
let desligado = false; // o modo B já desligou tudo (o quit pode seguir)
let atualizacao = null; // só no app instalado (ou com REVY_ATUALIZACAO_URL, nos testes)
const versaoDoClaudeCode = () => JSON.parse(readFileSync(join(aqui, "package.json"), "utf8")).revy.claudeCode;

// --- configuração (endereço do painel, tamanho da janela, aviso da bandeja) ---
const arquivoConfig = () => join(app.getPath("userData"), "config.json");
function lerConfig() {
  try { return JSON.parse(readFileSync(arquivoConfig(), "utf8")); } catch { return {}; }
}
function gravarConfig(mudanca) {
  const nova = { ...lerConfig(), ...mudanca };
  const tmp = `${arquivoConfig()}.tmp`;
  writeFileSync(tmp, JSON.stringify(nova, null, 2));
  renameSync(tmp, arquivoConfig());
  return nova;
}

// Pasta de dados à parte, para testar sem mexer na Revy instalada (REVY_DADOS=<pasta> npm start).
if (process.env.REVY_DADOS) app.setPath("userData", process.env.REVY_DADOS);

// --- uma instância só: abrir de novo traz a janela que já existe ---
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => mostrar());
  app.whenReady().then(iniciar);
}

app.userAgentFallback = agenteSemElectron(app.userAgentFallback);

// Botão direito em qualquer página do app (a janela principal, as que ela abre e as telas locais): Copiar, Colar, Recortar,
// Selecionar tudo e Copiar link, só os que valem ali (logica.mjs, itensDoMenuDeContexto).
app.on("web-contents-created", (_e, conteudo) => {
  guardarNavegacao(conteudo, { origem: () => lerConfig().endereco, abrirFora: (url) => shell.openExternal(url), janelaNova: { autoHideMenuBar: true, icon: icone() } });
  conteudo.on("context-menu", (_ev, params) => {
    const itens = itensDoMenuDeContexto(params);
    if (!itens.length) return;
    const modelo = itens.map((i) => i.separador ? { type: "separator" } : i.copiar ? { label: i.rotulo, click: () => clipboard.writeText(i.copiar) } : { label: i.rotulo, role: i.papel });
    Menu.buildFromTemplate(menuEm(modelo)).popup({ window: BrowserWindow.fromWebContents(conteudo) ?? undefined });
  });
});

function icone(tamanho) {
  const img = nativeImage.createFromPath(join(aqui, "icone.png"));
  return tamanho ? img.resize({ width: tamanho, height: tamanho }) : img;
}

// O idioma do app fica no REVY_IDIOMA do processo: as telas, os menus, a pasta da Revy criada pela primeira abertura e os serviços
// (que herdam o ambiente) leem dali.
function usarIdioma(idioma) {
  process.env.REVY_IDIOMA = globalThis.RevyTextos.usar(idioma);
}

async function iniciar() {
  const { idioma, guardar } = idiomaDoApp({ ambiente: process.env.REVY_IDIOMA, config: lerConfig(), sistema: globalThis.RevyTextos.idiomaDe(app.getPreferredSystemLanguages()[0] ?? app.getLocale()) });
  usarIdioma(idioma);
  if (guardar) try { gravarConfig({ idioma: guardar }); } catch (e) { registrar(`idioma: ${e.message}`); }
  if (process.platform === "win32") app.setAppUserModelId("com.revy.desktop");
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuDaAplicacao(MAC)));
  session.defaultSession.setPermissionRequestHandler((_c, permissao, devolver, d) => devolver(permissaoDaPagina(permissao, { url: d.requestingUrl, principal: d.isMainFrame }, lerConfig().endereco)));
  criarJanela();
  criarBandeja();
  if (!globalShortcut.register(ATALHO, alternar)) console.warn(`atalho ${ATALHO} já está em uso`);
  await oferecerAplicativos();
  abrirPainelOuPrimeiraTela();
  buscarAvisos();
  setInterval(buscarAvisos, AVISOS_A_CADA_MS);
  powerMonitor.on("resume", buscarAvisos);
  // Mac desligando ou saindo da conta: o sistema espera os serviços e o banco. (No Windows, o session-end da janela.)
  if (MAC) powerMonitor.on("shutdown", (e) => { if (local && !desligado) { e.preventDefault(); app.quit(); } });
  ligarAtualizacao();
}

// No Mac, aberta de dentro do dmg ou da cópia temporária que o macOS faz do que veio da internet, a Revy funciona mas não
// se atualiza, e o dmg não ejeta. Oferece ir para Aplicativos; o Electron copia e abre de lá.
async function oferecerAplicativos() {
  if (!MAC || !app.isPackaged || ESCONDIDO || !lugarRecusado(bundleDoExe(app.getPath("exe")))) return;
  const r = await dialog.showMessageBox({
    type: "question", title: tx("Mover para Aplicativos"),
    message: tx("Mover a Revy para Aplicativos?"),
    detail: tx("Ela está aberta de uma cópia temporária. Em Aplicativos ela se atualiza sozinha."),
    buttons: [tx("Mover e abrir de novo"), tx("Agora não")], defaultId: 0, cancelId: 1, noLink: true,
  });
  if (r.response !== 0) return;
  try { saindo = true; if (!app.moveToApplicationsFolder()) saindo = false; }
  catch (e) { saindo = false; registrar(`mover para Aplicativos: ${e.message}`); dialog.showErrorBox(tx("Mover para Aplicativos"), tx("Não deu para mover. Feche a Revy e arraste o ícone dela para Aplicativos.")); }
}

// --- atualização automática (atualizacao.mjs): baixa sozinha e avisa sem interromper ---
// Pronta: a pílula "Atualização pronta · Reiniciar" no pé da barra do painel (site/publico/pilula-atualizacao.mjs, pelo
// preload), o item da bandeja e um aviso do sistema. Nada de diálogo: quem estiver escrevendo não perde o fio.
// No Mac, o atualizador próprio (atualizacao-mac.mjs), só no app empacotado e sem REVY_ATUALIZACAO_URL: ele só lê do
// revy-releases.
function ligarAtualizacao() {
  if (MAC ? !app.isPackaged : !app.isPackaged && !fonteDaAtualizacao()) return;
  atualizacao = criarAtualizacao({
    atualizador: MAC ? atualizadorDoMac() : atualizador.autoUpdater,
    env: MAC ? {} : process.env,
    log: registrar,
    aoMudar: () => montarMenu(),
    aoPronto: (versao) => {
      montarMenu();
      avisarAtualizacao();
      if (!Notification.isSupported()) return;
      const corpo = atualizacao.acao === "baixar"
        ? `Saiu a versão ${versao}. Baixe pelo botão no pé da barra.`
        : `A versão ${versao} está pronta. Reinicie pelo botão no pé da barra.`;
      const n = new Notification({ title: "Revy Agents", body: tx(corpo), icon: icone() });
      n.on("click", () => mostrar());
      n.show();
    },
  });
  atualizacao.ligar();
}
// "Procurar atualização" da bandeja: confere na hora e diz o que achou (achando, baixa e avisa como sempre).
// O que a busca achou, numa frase; null quando a versão nova já está pronta (a pílula do painel é quem avisa).
async function buscarAtualizacao() {
  const achou = await atualizacao.conferir();
  const corpo = { ultima: `O Revy Agents já está na versão mais nova (${app.getVersion()}).`, erro: "Não consegui procurar atualização agora. Confira a internet e tente de novo.", nova: atualizacao.pronta ? null : `Achei a versão ${atualizacao.baixando}. Baixando; aviso quando estiver pronta.` }[achou];
  return corpo ? tx(corpo) : null;
}
async function procurarAtualizacao() {
  const corpo = await buscarAtualizacao();
  if (!corpo || !Notification.isSupported()) return;
  const n = new Notification({ title: "Revy Agents", body: corpo, icon: icone() });
  n.on("click", () => mostrar());
  n.show();
}
function atualizadorDoMac() {
  return criarAtualizadorMac({
    versao: app.getVersion(),
    exe: app.getPath("exe"),
    arch: process.arch === "arm64" || app.runningUnderARM64Translation ? "arm64" : "x64",
    pasta: join(app.getPath("userData"), "atualizacao"),
    io: ioDoMac({ reiniciar: () => { app.relaunch(); app.exit(0); } }),
    log: registrar,
  });
}
// Manda a versão pronta para a página, só se ela é o painel (não o login do Google nem a tela de erro). A página que
// abrir depois pergunta sozinha (revy:atualizacao-estado).
function avisarAtualizacao() {
  const conteudo = janela?.webContents;
  if (!conteudo || conteudo.isDestroyed() || !atualizacao?.pronta) return;
  if (naOrigemDoPainel(conteudo.getURL(), lerConfig().endereco)) conteudo.send("revy:atualizacao-pronta", atualizacao.pronta, atualizacao.acao);
}
// "Baixar" (Mac sem permissão de trocar o app) abre a página do release e devolve false: nada reiniciou.
function reiniciarParaAtualizar() {
  if (atualizacao.acao === "baixar") { shell.openExternal(PAGINA_DO_RELEASE); return false; }
  instalarAtualizacao();
  return true;
}
async function instalarAtualizacao() {
  saindo = true;
  guardarMedidas();
  await desligarTudo(); // serviços e banco antes de o instalador trocar os arquivos
  try {
    await atualizacao.instalar();
  } catch (e) { // só no Mac: a troca do Revy.app falhou e ele voltou ao que era
    saindo = false;
    registrar(`atualização: ${e.message}`);
    dialog.showErrorBox(tx("Atualização"), tx(`Não deu para trocar a versão do Revy Agents: ${e.message}\n\nEle segue na versão atual. A versão nova está em ${PAGINA_DO_RELEASE}`));
    if (lerConfig().modo === "local") { desligado = false; ligarLocal(); } // tudo tinha desligado para a troca
  }
}

// --- avisos: o Electron não recebe Web Push, então o app pergunta ao painel o que saiu ---
// Os mesmos avisos que vão ao celular (resposta pronta, pedido de aprovação). Com a janela na frente,
// a própria página já mostra; o aviso do Windows só sai com ela escondida ou atrás de outra. Com ela à mostra e a mesma
// conversa na tela, o aviso dessa conversa também fica calado (como o push no aparelho que está vendo); as outras avisam.
let pontoDosAvisos = null;
let origemDoPonto = null;
let buscando = false;
async function buscarAvisos() {
  const origem = lerConfig().endereco;
  if (!origem || buscando) return;
  if (origemDoPonto !== origem) { pontoDosAvisos = null; origemDoPonto = origem; }
  buscando = true;
  try {
    const consulta = pontoDosAvisos ? `?desde=${pontoDosAvisos}` : "";
    const r = await session.defaultSession.fetch(`${origem}/api/push/avisos${consulta}`, { credentials: "include", redirect: "manual", cache: "no-store" });
    if (!r.ok || !String(r.headers.get("content-type")).includes("json")) return; // sem login ou servidor fora: tenta na próxima
    const resposta = await r.json();
    const primeira = pontoDosAvisos === null;
    pontoDosAvisos = proximoPonto(pontoDosAvisos, resposta);
    if (primeira) return;
    const naFrente = Boolean(janela?.isVisible() && janela.isFocused());
    const vendo = naFrente ? null : await conversaNaTela();
    for (const aviso of Array.isArray(resposta.avisos) ? resposta.avisos : []) {
      if (!calarAviso(aviso, { naFrente, vendo })) mostrarAviso(origem, aviso);
    }
  } catch { /* rede fora: tenta na próxima */ } finally {
    buscando = false;
  }
}

// A conversa aberta na janela, se ela está à mostra (nem escondida perto do relógio nem minimizada). A Conversa marca o id no
// data-vendo do <html> (o mesmo que manda na presença do push); outra tela não marca. Só lê: nada roda na página além disso.
async function conversaNaTela() {
  if (!janela || janela.isDestroyed() || !janela.isVisible() || janela.isMinimized()) return null;
  try {
    const v = await janela.webContents.executeJavaScript("document.visibilityState === 'visible' ? (document.documentElement.dataset.vendo || null) : null", false);
    return typeof v === "string" ? v : null;
  } catch { return null; }
}

function mostrarAviso(origem, aviso) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: String(aviso.titulo ?? "Revy Agents").slice(0, 80), body: String(aviso.corpo ?? "").slice(0, 300), icon: icone(), silent: false });
  n.on("click", () => { mostrar(); janela.loadURL(enderecoDoAviso(origem, aviso.url)); });
  n.show();
}

function criarJanela() {
  const { janela: medidas = {} } = lerConfig();
  janela = new BrowserWindow({
    width: medidas.width ?? 1280,
    height: medidas.height ?? 820,
    x: medidas.x,
    y: medidas.y,
    minWidth: 380,
    minHeight: 500,
    show: false,
    title: "Revy Agents",
    icon: icone(),
    autoHideMenuBar: true,
    backgroundColor: "#111111",
    webPreferences: {
      preload: join(aqui, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  if (medidas.maximizada) janela.maximize();
  janela.once("ready-to-show", () => { if (!ESCONDIDO) janela.show(); });

  // Fechar esconde: a Revy segue perto do relógio. Sair é pelo menu do ícone.
  // Windows desligando ou saindo da conta: dá tempo de desligar o banco limpo.
  janela.on("session-end", () => { saindo = true; desligarTudo(); });

  janela.on("close", (e) => {
    guardarMedidas();
    if (saindo) return;
    e.preventDefault();
    janela.hide();
    if (process.platform === "win32" && !lerConfig().avisouBandeja) {
      bandeja?.displayBalloon({ iconType: "info", title: tx("O Revy Agents continua aberto"), content: tx("Ele fica aqui perto do relógio. Ctrl+Alt+R abre de volta.") });
      gravarConfig({ avisouBandeja: true });
    }
  });

  const conteudo = janela.webContents;
  conteudo.on("did-fail-load", (_e, codigo, _descricao, alvo, principal) => {
    if (!principal || codigo === -3) return; // -3: navegação cancelada, não é erro
    janela.loadFile(join(aqui, "paginas", "erro.html"), { query: { endereco: alvo, idioma: process.env.REVY_IDIOMA } });
  });
}

function guardarMedidas() {
  if (!janela || janela.isDestroyed()) return;
  const maximizada = janela.isMaximized();
  gravarConfig({ janela: { ...(maximizada ? lerConfig().janela : janela.getNormalBounds()), maximizada } });
}

function abrirPagina(nome) {
  janela.loadFile(join(aqui, "paginas", `${nome}.html`), { query: { idioma: process.env.REVY_IDIOMA } });
  if (!janela.isVisible() && !ESCONDIDO) janela.once("ready-to-show", () => janela.show());
}

function abrirPainelOuPrimeiraTela() {
  const passo = primeiraTela(lerConfig(), process.platform);
  if (passo.local) return ligarLocal();
  if (passo.limpar) { gravarConfig({ modo: "remoto", endereco: null }); montarMenu(); }
  limparSobras();
  if (passo.painel) janela.loadURL(enderecoInicial(passo.painel));
  else abrirPagina(passo.tela);
}

// ---- modo B ----
// Fora do modo local, nada dele pode estar de pé: serviços, OpenClaw e banco que sobraram de uma troca de modo ou de uma
// queda são encerrados (só os do app: local/logica-local.mjs, processosDoApp).
// `limpando`: a limpeza em curso. Quem vai subir o modo local espera por ela: ela mataria o que ele acabou de abrir (num PC lento,
// quem clica em Criar logo depois de abrir o app).
let limpando = null;
function limparSobras() {
  if (limpando || local || lerConfig().modo === "local") return;
  limpando = limparSobrasDoLocal({ dados: app.getPath("userData"), workspace: lerConfig().workspace, log: registrar })
    .then((pids) => { if (pids.length) registrar(`sobras do modo local: ${pids.length} processo(s) encerrado(s)`); })
    .catch((e) => registrar(`sobras do modo local: ${e.message}`))
    .finally(() => { limpando = null; });
}
function registrar(linha) {
  try {
    const pasta = join(app.getPath("userData"), "logs");
    mkdirSync(pasta, { recursive: true });
    appendFileSync(join(pasta, "revy.log"), `${new Date().toISOString()} ${linha}\n`);
  } catch { /* sem log não para o app */ }
}

function modoLocal() {
  local ??= criarModoLocal({ dados: app.getPath("userData"), claudeCode: versaoDoClaudeCode(), casa: process.env.REVY_CASA, log: registrar });
  return local;
}

const avisarProgresso = (p) => { if (janela && !janela.isDestroyed()) janela.webContents.send("revy:progresso", p); };

// Sobe tudo e abre o painel, já dentro dele. Na primeira vez abre as Configurações do painel (o mesmo assistente da VPS:
// modelo, Claude, Composio, GitHub), que o app não repete em tela própria.
// `continuar`: a tela "preparando" já está aberta (a primeira abertura acabou de criar a pasta) e a barra segue de onde
// estava, sem recarregar a página.
async function ligarLocal({ continuar = false } = {}) {
  const { workspace } = lerConfig();
  if (!continuar) abrirPagina("preparando");
  try {
    await limpando;
    const { origem } = await modoLocal().ligar({ workspace }, avisarProgresso);
    await new Promise((r) => setTimeout(r, 600)); // os 100% ficam na tela um instante antes do painel
    gravarConfig({ endereco: origem });
    if (!(await janelaDentro(origem))) await entrarSozinho(origem).catch((e) => registrar(`entrar sozinho: ${e.message}`));
    if (!lerConfig().conectarVisto) { gravarConfig({ conectarVisto: true }); janela.loadURL(enderecoDasConfiguracoes(origem)); }
    else janela.loadURL(enderecoInicial(origem));
  } catch (e) {
    registrar(`não ligou: ${e.stack ?? e.message}`);
    avisarProgresso({ erro: e.message });
  }
}

// A janela ainda tem uma sessão de antes que o painel aceita? Trocar sem precisar jogaria fora o que ela tem guardado.
const janelaDentro = (origem) => session.defaultSession.fetch(`${origem}/api/versao-painel`, { credentials: "include", redirect: "manual", cache: "no-store" }).then((r) => r.status === 200, () => false);

// Entra no painel local com um bilhete, com ou sem senha cadastrada, e guarda os cookies na sessão da janela.
async function entrarSozinho(origem) {
  const jarro = session.defaultSession.cookies, [antes] = await jarro.get({ url: origem, name: "painel_sessao" });
  for (const c of await entrarComBilhete(origem, modoLocal().bilhete(), { cookie: antes ? `painel_sessao=${antes.value}` : "" })) await jarro.set(c);
}

// Acesso completo pelo menu: liga com o aviso escrito, desliga com uma confirmação. O menu volta com o estado do arquivo.
async function trocarAcesso() {
  const agora = modoLocal().acessoCompleto(lerConfig().workspace);
  const r = await dialog.showMessageBox({
    type: agora ? "question" : "warning",
    title: tx("Acesso completo"),
    message: tx(agora ? "Desligar o Acesso completo?" : "Ligar o Acesso completo?"),
    detail: tx(agora
      ? "O agente volta a trabalhar só com a pasta da Revy, a internet e as contas conectadas. O Desenvolvedor para de rodar."
      : "O agente pode ler, mudar e rodar qualquer coisa neste computador. Ligue só se você programa e quer o terminal e o agente Desenvolvedor."),
    buttons: [tx(agora ? "Desligar" : "Ligar"), tx("Cancelar")], defaultId: 1, cancelId: 1, noLink: true,
  });
  if (r.response === 0) {
    try {
      await modoLocal().trocarAcesso(!agora);
      if (!agora) { mostrar(); abrirPagina("desenvolvedor"); } // ligou: o que falta para o Desenvolvedor
    } catch (e) { registrar(`acesso completo: ${e.message}`); dialog.showErrorBox(tx("Acesso completo"), tx(`Não deu para trocar: ${e.message}`)); }
  }
  montarMenu();
}

// Sair: serviços e banco desligam antes de o app fechar.
async function desligarTudo() {
  if (!local || desligado) return;
  try { await local.desligar(); } catch (e) { registrar(`desligar: ${e.message}`); }
  desligado = true;
}

ipcMain.handle("revy:salvar-endereco", (_e, texto) => {
  const origem = normalizarEndereco(texto);
  if (!origem) return { ok: false, erro: "Esse endereço não serve. Use o do seu painel, com https." };
  gravarConfig({ endereco: origem });
  janela.loadURL(enderecoInicial(origem));
  return { ok: true };
});
ipcMain.handle("revy:trocar-idioma", (_e, idioma) => trocarIdioma(idioma, { usar: usarIdioma, montarMenu, gravar: gravarConfig }));
ipcMain.handle("revy:tentar-de-novo", () => abrirPainelOuPrimeiraTela());
ipcMain.handle("revy:escolher-modo", (_e, modo) => {
  if (modo === "remoto") { gravarConfig({ modo: "remoto" }); limparSobras(); abrirPagina("primeira"); }
  if (modo === "local" && temModoLocal(process.platform)) {
    // Já foi local antes (veio do "Trocar de modo…"): religa o workspace e o banco de antes, sem preparar de novo.
    if (voltaAoLocal(lerConfig(), existsSync) === "religar") { gravarConfig({ modo: "local" }); montarMenu(); ligarLocal(); }
    else abrirPagina("local");
  }
});
ipcMain.handle("revy:voltar", () => {
  if (!temModoLocal(process.platform)) return abrirPagina("primeira"); // sem modo local não há o que escolher
  gravarConfig({ modo: null });
  abrirPagina("modo");
});
ipcMain.handle("revy:pasta-padrao", () => pastaPadrao(app.getPath(MAC ? "home" : "documents")));
ipcMain.handle("revy:escolher-pasta", async () => {
  const r = await dialog.showOpenDialog(janela, { title: tx("Pasta da Revy"), properties: ["openDirectory", "createDirectory"] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("revy:comecar-local", async (_e, dados) => {
  const conferido = conferirPrimeiraAbertura(dados);
  if (!conferido.ok) return conferido;
  const workspace = dados.pasta.trim();
  abrirPagina("preparando");
  try {
    await limpando;
    const { dono } = await modoLocal().preparar({ workspace, nome: dados.nome.trim(), email: dados.email.trim(), acessoCompleto: dados.acessoCompleto === true }, avisarProgresso);
    gravarConfig({ modo: "local", workspace, dono, endereco: null, conectarVisto: false });
    montarMenu();
    ligarLocal({ continuar: true });
  } catch (e) {
    registrar(`primeira abertura: ${e.message}`);
    avisarProgresso({ erro: e.message, voltar: true });
  }
  return { ok: true };
});
// "Abrir o Revy Agents" da tela do Desenvolvedor: volta ao passo do GitHub quando ela veio das Configurações.
let voltarAoPasso = null;
ipcMain.handle("revy:abrir-painel", () => {
  gravarConfig({ conectarVisto: true });
  const origem = lerConfig().endereco;
  janela.loadURL(voltarAoPasso ? enderecoDasConfiguracoes(origem, voltarAoPasso) : enderecoInicial(origem));
  voltarAoPasso = null;
});
ipcMain.handle("revy:dev-estado", () => modoLocal().estadoDoDesenvolvedor());
ipcMain.handle("revy:abrir-desenvolvedor", () => abrirPagina("desenvolvedor"));
ipcMain.handle("revy:dev-github", async (e) => {
  try {
    await modoLocal().entrarNoGithub((codigo) => { if (!e.sender.isDestroyed()) e.sender.send("revy:dev-codigo", codigo); });
    return { ok: true };
  } catch (err) { registrar(`github: ${err.message}`); return { ok: false, erro: `Não deu para entrar: ${err.message}` }; }
});
ipcMain.handle("revy:dev-navegador", async (e) => {
  try {
    await modoLocal().baixarNavegador((linha) => { if (!e.sender.isDestroyed()) e.sender.send("revy:dev-navegador-andamento", linha); });
    return { ok: true };
  } catch (err) { registrar(`navegador: ${err.message}`); return { ok: false, erro: `Não deu para baixar: ${err.message}` }; }
});
ipcMain.handle("revy:abrir-link", (_e, url) => { if (/^https:\/\//.test(String(url))) shell.openExternal(url); });
ipcMain.handle("revy:endereco", () => lerConfig().endereco ?? "");
// A pílula da barra: a versão pronta (ou null) e o Reiniciar. Só a janela principal, com o painel na origem que o app abriu.
const daAtualizacao = (e) => podeFalarDaAtualizacao({
  remetente: e.sender, janela: janela?.webContents, principal: e.senderFrame === e.sender.mainFrame, url: e.senderFrame?.url, origem: lerConfig().endereco,
});
ipcMain.handle("revy:atualizacao-estado", (e) => (daAtualizacao(e) && atualizacao?.pronta ? { versao: atualizacao.pronta, acao: atualizacao.acao } : null));
// O botão "Preparar o Desenvolvedor" das Configurações do painel, dentro do app: o GitHub CLI e o navegador dos testes
// só o app baixa. Mesma conferência da pílula (a janela principal, com o painel na origem que o app abriu), só no modo local.
ipcMain.handle("revy:painel-desenvolvedor", (e) => {
  if (!daAtualizacao(e) || lerConfig().modo !== "local") return false;
  voltarAoPasso = "github";
  abrirPagina("desenvolvedor");
  return true;
});
ipcMain.handle("revy:atualizacao-reiniciar", (e) => {
  if (!daAtualizacao(e) || !atualizacao?.pronta) return false;
  return reiniciarParaAtualizar();
});
// Barra de título no tema do painel (claro é o padrão dele; escuro só por escolha).
ipcMain.on("revy:tema", (e, tema) => {
  if (e.sender !== janela?.webContents) return;
  if (tema === "light" || tema === "dark") nativeTheme.themeSource = tema;
});

function mostrar() {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

function alternar() {
  if (janela?.isVisible() && janela.isFocused()) janela.hide();
  else mostrar();
}

// "Trocar de modo…": serviços e banco desligam como no Sair; os dados locais ficam na pasta para a volta.
async function sairDoLocal() {
  mostrar();
  await trocarDeModo({
    desligar: async () => { await desligarTudo(); local = null; desligado = false; },
    gravar: gravarConfig,
    abrirModo: () => { montarMenu(); abrirPagina("modo"); },
    log: registrar,
  });
}

// A troca pedida na bandeja ou nos Ajustes: pergunta antes, porque no modo local os agentes deste computador param.
async function trocarModo() {
  const daqui = lerConfig().modo === "local";
  const r = await dialog.showMessageBox({
    type: "question",
    title: tx("Trocar de modo"),
    message: tx("Trocar de modo?"),
    detail: tx(daqui
      ? "Os agentes que estão trabalhando neste computador param. As conversas e os arquivos ficam guardados aqui para quando você voltar."
      : "O app sai deste servidor e mostra a escolha de novo. Nada muda no servidor."),
    buttons: [tx("Trocar"), tx("Cancelar")], defaultId: 1, cancelId: 1, noLink: true,
  });
  if (r.response !== 0) return false;
  if (daqui) await sairDoLocal();
  else { gravarConfig({ endereco: null, modo: null }); mostrar(); abrirPainelOuPrimeiraTela(); }
  return true;
}

// O painel local no navegador deste computador, já conectado: o endereço leva um bilhete que vale uma vez, por 60 s.
function abrirNoNavegador() {
  const url = enderecoNoNavegador(lerConfig().endereco, modoLocal().bilhete());
  if (url) shell.openExternal(url);
  else registrar(`abrir no navegador: endereço recusado (${lerConfig().endereco})`);
}

// A página pede para entrar (a porta sem senha) ou para entrar de novo (criar a senha). Mesma conferência da pílula, só no modo local.
ipcMain.handle("revy:entrar", async (e) => {
  if (!daAtualizacao(e) || lerConfig().modo !== "local") return false;
  try { await entrarSozinho(lerConfig().endereco); return true; } catch (erro) { registrar(`entrar: ${erro.message}`); return false; }
});

// "Continuar com Google" do painel, no navegador do computador (google.mjs). Vale em qualquer janela do app, nos
// dois modos, com o painel na origem que o app abriu.
const doPainel = (e) => e.senderFrame === e.sender.mainFrame && naOrigemDoPainel(e.senderFrame?.url, lerConfig().endereco);
const googleDoApp = criarGoogleDoApp({ abrirNoNavegador: (url) => shell.openExternal(url), voltou: mostrar });
ipcMain.handle("revy:google-preparar", (e) => (doPainel(e) ? googleDoApp.preparar() : null));
ipcMain.handle("revy:google-abrir", (e, url) => (doPainel(e) ? googleDoApp.abrir(url, lerConfig().endereco) : null));

// O mesmo "Abrir quando o computador ligar" da bandeja, na tela Ajustes do painel. Mesma conferência da pílula (a janela
// principal, com o painel na origem que o app abriu); sem ela, null e a linha nem aparece.
ipcMain.handle("revy:abrir-com-o-computador", (e, ligar) => {
  if (!daAtualizacao(e)) return null;
  if (typeof ligar === "boolean") {
    app.setLoginItemSettings({ openAtLogin: ligar, args: ["--escondido"] });
    if (bandeja) montarMenu();
  }
  return abreNoLogin();
});

// A aba "Neste computador" dos Ajustes: o que é deste app, e não do painel. Mesma conferência da pílula. A página só pede uma
// das ações da lista, sem caminho nem endereço: quem sabe a pasta é o app. O Acesso completo fica de fora, só na bandeja.
const usandoAqui = () => lerConfig().modo === "local" && temModoLocal(process.platform);
ipcMain.handle("revy:este-computador", (e) => {
  if (!daAtualizacao(e)) return null;
  const { endereco, workspace } = lerConfig(), daqui = usandoAqui();
  return { local: daqui, onde: daqui ? null : new URL(endereco).host, pasta: daqui ? workspace : null, versao: app.getVersion(), busca: Boolean(atualizacao) };
});
const DO_COMPUTADOR = {
  modo: () => trocarModo(),
  pasta: () => (usandoAqui() ? shell.openPath(lerConfig().workspace).then((erro) => !erro) : false),
  navegador: () => { if (!usandoAqui()) return false; abrirNoNavegador(); return true; },
  atualizacao: () => (atualizacao ? buscarAtualizacao() : null),
};
ipcMain.handle("revy:este-computador-fazer", (e, acao) => (daAtualizacao(e) && Object.hasOwn(DO_COMPUTADOR, acao) ? DO_COMPUTADOR[acao]() : false));

function abreNoLogin() {
  return app.getLoginItemSettings({ args: ["--escondido"] }).openAtLogin;
}

function criarBandeja() {
  bandeja = new Tray(icone(process.platform === "darwin" ? 18 : 32));
  bandeja.setToolTip("Revy Agents");
  bandeja.on("click", mostrar);
  montarMenu();
}

function montarMenu() {
  bandeja.setContextMenu(Menu.buildFromTemplate(menuEm([
    { label: "Abrir o Revy Agents", accelerator: ATALHO, click: mostrar },
    { label: "Recarregar", click: () => { mostrar(); janela.webContents.reloadIgnoringCache(); } },
    ...(lerConfig().modo === "local" && temModoLocal(process.platform)
      ? [
          { label: "Configuração…", click: () => { mostrar(); if (lerConfig().endereco) janela.loadURL(enderecoDasConfiguracoes(lerConfig().endereco)); } },
          { label: "Abrir no navegador", click: () => abrirNoNavegador() },
          { label: "Abrir a pasta da Revy", click: () => shell.openPath(lerConfig().workspace) },
          { label: "Acesso completo…", type: "checkbox", checked: modoLocal().acessoCompleto(lerConfig().workspace), click: () => trocarAcesso() },
          { label: "Preparar o Desenvolvedor…", click: () => { mostrar(); voltarAoPasso = null; abrirPagina("desenvolvedor"); } },
          { label: "Trocar de modo…", click: () => trocarModo() },
        ]
      : [{ label: "Trocar o servidor…", click: () => { gravarConfig({ endereco: null, modo: null }); mostrar(); abrirPainelOuPrimeiraTela(); } }]),
    { type: "separator" },
    {
      label: "Abrir quando o computador ligar",
      type: "checkbox",
      checked: abreNoLogin(),
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked, args: ["--escondido"] });
        montarMenu();
      },
    },
    { type: "separator" },
    ...(atualizacao?.pronta
      ? [{ label: atualizacao.acao === "baixar" ? `Baixar a versão ${atualizacao.pronta}…` : `Reiniciar para atualizar (${atualizacao.pronta})`, click: () => reiniciarParaAtualizar() }]
      : atualizacao
        ? [atualizacao.baixando ? { label: `Baixando a versão ${atualizacao.baixando}…`, enabled: false }
          : atualizacao.conferindo ? { label: "Procurando atualização…", enabled: false }
          : { label: "Procurar atualização", click: () => procurarAtualizacao() }]
        : []),
    { label: "Sair", click: () => { saindo = true; app.quit(); } },
  ])));
}

app.on("before-quit", (e) => {
  saindo = true;
  guardarMedidas();
  // Modo B: o quit espera os serviços e o banco desligarem.
  if (local && !desligado) {
    e.preventDefault();
    desligarTudo().finally(() => app.quit());
  }
});
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("activate", mostrar); // macOS: clique no ícone do Dock
app.on("window-all-closed", () => {}); // segue viva no ícone perto do relógio
