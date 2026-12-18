// App de desktop da Revy, modo A: uma janela para o painel que roda no servidor (VPS).
// As telas vêm do servidor; este app só cuida da janela, do ícone perto do relógio, do atalho e de abrir no login.
import { app, BrowserWindow, Tray, Menu, shell, globalShortcut, nativeImage, ipcMain } from "electron";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizarEndereco, enderecoInicial, ficaNaJanela, destinoDeJanelaNova, agenteSemElectron } from "./logica.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const ATALHO = "CommandOrControl+Alt+R";
const ESCONDIDO = process.argv.includes("--escondido");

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
