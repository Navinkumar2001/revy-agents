// Só as telas locais do app (primeira abertura e erro) usam isto; o painel não precisa de nada daqui.
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("revy", {
    salvarEndereco: (texto) => ipcRenderer.invoke("revy:salvar-endereco", texto),
    tentarDeNovo: () => ipcRenderer.invoke("revy:tentar-de-novo"),
    endereco: () => ipcRenderer.invoke("revy:endereco"),
  });
}
