// As telas locais do app (primeira abertura e erro) usam a ponte `revy`. No painel, só o tema: a barra de título
// do Windows é do sistema e não segue o CSS, então o preload olha o data-theme do <html> e avisa o processo principal.
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("revy", {
    salvarEndereco: (texto) => ipcRenderer.invoke("revy:salvar-endereco", texto),
    tentarDeNovo: () => ipcRenderer.invoke("revy:tentar-de-novo"),
    endereco: () => ipcRenderer.invoke("revy:endereco"),
  });
}

if (location.protocol !== "file:") {
  const avisar = () => ipcRenderer.send("revy:tema", document.documentElement.dataset.theme === "light" ? "light" : "dark");
  addEventListener("DOMContentLoaded", () => {
    avisar();
    new MutationObserver(avisar).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  });
}
