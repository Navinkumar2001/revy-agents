// App de desktop da Revy, modo A: uma janela para o painel que roda no servidor (VPS).
// As telas vêm do servidor; este app só cuida da janela, do ícone perto do relógio, do atalho e de abrir no login.
import { app, BrowserWindow, Tray, Menu, shell, globalShortcut, nativeImage, ipcMain, Notification, session, powerMonitor, nativeTheme } from "electron";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizarEndereco, enderecoInicial, ficaNaJanela, destinoDeJanelaNova, agenteSemElectron, enderecoDoAviso, proximoPonto } from "./logica.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const ATALHO = "CommandOrControl+Alt+R";
const ESCONDIDO = process.argv.includes("--escondido");
const AVISOS_A_CADA_MS = 20_000;

let janela = null;
let bandeja = null;
let saindo = false;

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

function icone(tamanho) {
  const img = nativeImage.createFromPath(join(aqui, "icone.png"));
  return tamanho ? img.resize({ width: tamanho, height: tamanho }) : img;
}

function iniciar() {
  if (process.platform === "win32") app.setAppUserModelId("com.revy.desktop");
  criarJanela();
  criarBandeja();
  if (!globalShortcut.register(ATALHO, alternar)) console.warn(`atalho ${ATALHO} já está em uso`);
  abrirPainelOuPrimeiraTela();
  buscarAvisos();
  setInterval(buscarAvisos, AVISOS_A_CADA_MS);
  powerMonitor.on("resume", buscarAvisos);
}

// --- avisos: o Electron não recebe Web Push, então o app pergunta ao painel o que saiu ---
// Os mesmos avisos que vão ao celular (resposta pronta, pedido de aprovação). Com a janela na frente,
// a própria página já mostra; o aviso do Windows só sai com ela escondida ou atrás de outra.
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
    const naFrente = janela?.isVisible() && janela.isFocused();
    for (const aviso of Array.isArray(resposta.avisos) ? resposta.avisos : []) {
      if (!naFrente) mostrarAviso(origem, aviso);
    }
  } catch { /* rede fora: tenta na próxima */ } finally {
    buscando = false;
  }
}

function mostrarAviso(origem, aviso) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: String(aviso.titulo ?? "Revy").slice(0, 80), body: String(aviso.corpo ?? "").slice(0, 300), icon: icone(), silent: false });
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
    title: "Revy",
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
  janela.on("close", (e) => {
    guardarMedidas();
    if (saindo) return;
    e.preventDefault();
    janela.hide();
    if (process.platform === "win32" && !lerConfig().avisouBandeja) {
      bandeja?.displayBalloon({ iconType: "info", title: "A Revy continua aberta", content: "Ela fica aqui perto do relógio. Ctrl+Alt+R abre de volta." });
      gravarConfig({ avisouBandeja: true });
    }
  });

  const conteudo = janela.webContents;
  conteudo.on("will-navigate", (e, alvo) => {
    const origem = lerConfig().endereco;
    if (!origem || alvo.startsWith("file:")) return;
    if (!ficaNaJanela(alvo, origem)) {
      e.preventDefault();
      shell.openExternal(alvo);
    }
  });
  conteudo.setWindowOpenHandler(({ url }) => {
    const destino = destinoDeJanelaNova(url, lerConfig().endereco ?? "");
    if (destino === "navegador") shell.openExternal(url);
    if (destino !== "app") return { action: "deny" };
    return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: icone() } };
  });
  conteudo.on("did-fail-load", (_e, codigo, _descricao, alvo, principal) => {
    if (!principal || codigo === -3) return; // -3: navegação cancelada, não é erro
    janela.loadFile(join(aqui, "paginas", "erro.html"), { query: { endereco: alvo } });
  });
}

function guardarMedidas() {
  if (!janela || janela.isDestroyed()) return;
  const maximizada = janela.isMaximized();
  gravarConfig({ janela: { ...(maximizada ? lerConfig().janela : janela.getNormalBounds()), maximizada } });
}

function abrirPainelOuPrimeiraTela() {
  const { endereco } = lerConfig();
  if (endereco) janela.loadURL(enderecoInicial(endereco));
  else {
    janela.loadFile(join(aqui, "paginas", "primeira.html"));
    janela.once("ready-to-show", () => janela.show());
  }
}

ipcMain.handle("revy:salvar-endereco", (_e, texto) => {
  const origem = normalizarEndereco(texto);
  if (!origem) return { ok: false, erro: "Esse endereço não serve. Use o do seu painel, com https." };
  gravarConfig({ endereco: origem });
  janela.loadURL(enderecoInicial(origem));
  return { ok: true };
});
ipcMain.handle("revy:tentar-de-novo", () => abrirPainelOuPrimeiraTela());
ipcMain.handle("revy:endereco", () => lerConfig().endereco ?? "");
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

function abreNoLogin() {
  return app.getLoginItemSettings({ args: ["--escondido"] }).openAtLogin;
}

function criarBandeja() {
  bandeja = new Tray(icone(process.platform === "darwin" ? 18 : 32));
  bandeja.setToolTip("Revy");
  bandeja.on("click", mostrar);
  montarMenu();
}

function montarMenu() {
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: "Abrir a Revy", accelerator: ATALHO, click: mostrar },
    { label: "Recarregar", click: () => { mostrar(); janela.webContents.reloadIgnoringCache(); } },
    { label: "Trocar o servidor…", click: () => { gravarConfig({ endereco: null }); mostrar(); abrirPainelOuPrimeiraTela(); } },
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
    { label: "Sair", click: () => { saindo = true; app.quit(); } },
  ]));
}

app.on("before-quit", () => { saindo = true; guardarMedidas(); });
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("activate", mostrar); // macOS: clique no ícone do Dock
app.on("window-all-closed", () => {}); // segue viva no ícone perto do relógio
