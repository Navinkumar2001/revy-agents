// Atualização automática (electron-updater). De onde vem: `build.publish` do package.json, o único lugar (o
// electron-builder grava o app-update.yml do pacote a partir dele). REVY_ATUALIZACAO_URL troca por um servidor genérico
// (teste com um servidor local servindo latest.yml e o instalador). Confere ao abrir e a cada poucas horas, baixa em
// segundo plano e, com tudo baixado, pede "Reiniciar para atualizar". Quem reinicia desliga serviços e banco antes.
export const PRIMEIRA_EM_MS = 30_000;
export const A_CADA_MS = 4 * 60 * 60_000;

// Fonte para o setFeedURL: null = a do pacote (app-update.yml).
export function fonteDaAtualizacao(env = process.env) {
  const url = String(env.REVY_ATUALIZACAO_URL ?? "").trim();
  return /^https?:\/\//.test(url) ? { provider: "generic", url } : null;
}

// `atualizador`: o autoUpdater (ou um falso nos testes). `aoPronto(versao)`: a versão nova já baixada.
// `aoMudar()`: conferindo, baixando ou de volta ao normal (o menu da bandeja mostra o estado).
export function criarAtualizacao({ atualizador, env = process.env, log = () => {}, aoPronto = () => {}, aoMudar = () => {}, relogio = globalThis }) {
  let pronta = null, conferindo = false, relogioDaProxima = null, ligada = false, baixando = null, achou = null;
  const fonte = fonteDaAtualizacao(env);
  if (fonte) atualizador.setFeedURL(fonte);
  atualizador.autoDownload = true;
  atualizador.autoInstallOnAppQuit = true; // quem sair pelo menu depois de baixar também sai atualizado
  atualizador.on("update-available", (i) => { log(`atualização ${i?.version}: baixando`); baixando = i?.version ?? "nova"; achou = "nova"; aoMudar(); });
  atualizador.on("update-not-available", () => { log("atualização: já na última"); achou = "ultima"; });
  atualizador.on("error", (e) => { log(`atualização: ${e?.message ?? e}`); achou = "erro"; if (baixando) { baixando = null; aoMudar(); } });
  atualizador.on("update-downloaded", (i) => {
    if (pronta === i?.version) return;
    pronta = i?.version ?? "nova";
    baixando = null;
    log(`atualização ${pronta}: baixada`);
    aoPronto(pronta);
  });

  // O que achou: "nova" (baixando ou já baixada), "ultima", "erro"; "ocupada" se já está conferindo ou baixando.
  async function conferir() {
    if (pronta) return "nova";
    if (conferindo || baixando) return "ocupada";
    conferindo = true; achou = null; aoMudar();
    try { await atualizador.checkForUpdates(); } catch (e) { log(`atualização: ${e?.message ?? e}`); achou = "erro"; }
    finally { conferindo = false; aoMudar(); }
    return achou ?? "ultima";
  }
  const agendar = (ms) => {
    relogio.clearTimeout(relogioDaProxima);
    relogioDaProxima = relogio.setTimeout(async () => { await conferir(); if (ligada) agendar(A_CADA_MS); }, ms);
  };

  return {
    fonte,
    ligar() { if (ligada) return; ligada = true; agendar(PRIMEIRA_EM_MS); },
    desligar() { ligada = false; relogio.clearTimeout(relogioDaProxima); },
    conferir,
    get pronta() { return pronta; },
    get conferindo() { return conferindo; },
    get baixando() { return baixando; },
    // "reiniciar" (baixada, pronta para instalar) ou "baixar" (o atualizador do Mac não pode trocar o app onde ele está:
    // a pessoa baixa pela página do release).
    get acao() { return atualizador.acao ?? "reiniciar"; },
    // Só depois de desligar serviços e banco: o instalador fecha o app e troca os arquivos. No Mac (atualizacao-mac.mjs)
    // devolve uma promessa que rejeita se a troca falhou.
    instalar() { return atualizador.quitAndInstall(true, true); },
  };
}
