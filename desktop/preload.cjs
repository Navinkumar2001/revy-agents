// As telas locais do app (primeira abertura e erro) usam a ponte `revy`. No painel, a atualização pronta e o tema: a barra de título
// do Windows é do sistema e não segue o CSS, então o preload olha o data-theme do <html> e avisa o processo principal.
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "file:") {
  contextBridge.exposeInMainWorld("revy", {
    salvarEndereco: (texto) => ipcRenderer.invoke("revy:salvar-endereco", texto),
    tentarDeNovo: () => ipcRenderer.invoke("revy:tentar-de-novo"),
    endereco: () => ipcRenderer.invoke("revy:endereco"),
    trocarIdioma: (idioma) => ipcRenderer.invoke("revy:trocar-idioma", idioma),
    // modo B
    escolherModo: (modo) => ipcRenderer.invoke("revy:escolher-modo", modo),
    voltar: () => ipcRenderer.invoke("revy:voltar"),
    pastaPadrao: () => ipcRenderer.invoke("revy:pasta-padrao"),
    escolherPasta: () => ipcRenderer.invoke("revy:escolher-pasta"),
    comecarLocal: (dados) => ipcRenderer.invoke("revy:comecar-local", dados),
    aoProgresso: (fn) => ipcRenderer.on("revy:progresso", (_e, p) => fn(p)),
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
  // A pílula "Atualização pronta · Reiniciar" do painel (site/publico/pilula-atualizacao.mjs). O processo principal
  // confere quem pede: só a janela principal, com o painel na origem que o app abriu; aqui a página só recebe a versão.
  // `acao`: "reiniciar" (baixada) ou "baixar" (no Mac, quando o app não pode se trocar: a pílula vira "Nova versão · Baixar").
  let pronta = null, acao = "reiniciar";
  const ouvintes = [];
  const chegou = (versao, qual) => {
    if (!versao || pronta === String(versao)) return;
    pronta = String(versao);
    acao = qual === "baixar" ? "baixar" : "reiniciar";
    for (const fn of ouvintes) { try { fn(pronta, acao); } catch { /* erro da página não para os outros */ } }
  };
  ipcRenderer.on("revy:atualizacao-pronta", (_e, versao, qual) => chegou(versao, qual));
  ipcRenderer.invoke("revy:atualizacao-estado").then((r) => (r ? chegou(r.versao, r.acao) : null), () => {});
  contextBridge.exposeInMainWorld("revyApp", {
    atualizacao: {
      aoPronto: (fn) => { if (typeof fn !== "function") return; ouvintes.push(fn); if (pronta) fn(pronta, acao); },
      reiniciar: () => ipcRenderer.invoke("revy:atualizacao-reiniciar"),
    },
    // As Configurações do painel no modo local: abre a tela do app que baixa o GitHub CLI e o navegador dos testes.
    prepararDesenvolvedor: () => ipcRenderer.invoke("revy:painel-desenvolvedor"),
    // Entra de novo como a pessoa, sem senha (site/publico/entrar.js e criar-senha.mjs). true = a janela já tem a sessão nova.
    entrar: () => ipcRenderer.invoke("revy:entrar"),
    // "Continuar com Google" pelo navegador do computador (site/publico/google-no-app.mjs): a porta e a prova da volta; depois abre o
    // endereço que o painel deu e espera o bilhete, ou null.
    google: { preparar: () => ipcRenderer.invoke("revy:google-preparar"), abrir: (url) => ipcRenderer.invoke("revy:google-abrir", url) },
    // A linha "Abrir quando o computador ligar" dos Ajustes: sem argumento lê, com true/false grava.
    abrirComOComputador: (ligar) => ipcRenderer.invoke("revy:abrir-com-o-computador", ligar),
    // A aba "Neste computador" dos Ajustes: o que mostrar, e fazer uma das ações ("modo", "pasta", "navegador", "atualizacao").
    esteComputador: { ler: () => ipcRenderer.invoke("revy:este-computador"), fazer: (acao) => ipcRenderer.invoke("revy:este-computador-fazer", acao) },
  });
  const avisar = () => ipcRenderer.send("revy:tema", document.documentElement.dataset.theme === "light" ? "light" : "dark");
  addEventListener("DOMContentLoaded", () => {
    avisar();
    new MutationObserver(avisar).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  });
}
