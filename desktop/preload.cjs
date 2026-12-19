// As telas locais do app (primeira abertura e erro) usam a ponte `revy`. No painel, só o tema: a barra de título
// do Windows é do sistema e não segue o CSS, então o preload olha o data-theme do <html> e avisa o processo principal.
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("revy", {
    salvarEndereco: (texto) => ipcRenderer.invoke("revy:salvar-endereco", texto),
    tentarDeNovo: () => ipcRenderer.invoke("revy:tentar-de-novo"),
    endereco: () => ipcRenderer.invoke("revy:endereco"),
    // modo B
    escolherModo: (modo) => ipcRenderer.invoke("revy:escolher-modo", modo),
    voltar: () => ipcRenderer.invoke("revy:voltar"),
    pastaPadrao: () => ipcRenderer.invoke("revy:pasta-padrao"),
    escolherPasta: () => ipcRenderer.invoke("revy:escolher-pasta"),
    comecarLocal: (dados) => ipcRenderer.invoke("revy:comecar-local", dados),
    aoProgresso: (fn) => ipcRenderer.on("revy:progresso", (_e, p) => fn(p)),
    conectarChave: (provedor, chave) => ipcRenderer.invoke("revy:conectar-chave", { provedor, chave }),
    claudeComecar: () => ipcRenderer.invoke("revy:claude-comecar"),
    claudeCodigo: (codigo) => ipcRenderer.invoke("revy:claude-codigo", codigo),
    ligarComposio: (url, chave) => ipcRenderer.invoke("revy:ligar-composio", { url, chave }),
    abrirPainel: () => ipcRenderer.invoke("revy:abrir-painel"),
    abrirLink: (url) => ipcRenderer.invoke("revy:abrir-link", url),
    // Preparar o Desenvolvedor
    devEstado: () => ipcRenderer.invoke("revy:dev-estado"),
    abrirDesenvolvedor: () => ipcRenderer.invoke("revy:abrir-desenvolvedor"),
    devGithub: () => ipcRenderer.invoke("revy:dev-github"),
    devNavegador: () => ipcRenderer.invoke("revy:dev-navegador"),
    aoCodigoDoGithub: (fn) => ipcRenderer.on("revy:dev-codigo", (_e, c) => fn(c)),
    aoAndamentoDoNavegador: (fn) => ipcRenderer.on("revy:dev-navegador-andamento", (_e, l) => fn(l)),
  });
}

if (location.protocol !== "file:") {
  const avisar = () => ipcRenderer.send("revy:tema", document.documentElement.dataset.theme === "light" ? "light" : "dark");
  addEventListener("DOMContentLoaded", () => {
    avisar();
    new MutationObserver(avisar).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  });
}
