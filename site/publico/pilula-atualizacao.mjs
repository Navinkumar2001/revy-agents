// A pílula do pé da barra (trilho.html), como a do app do Claude. Duas novidades, uma de cada vez:
// - "Atualização pronta · Reiniciar": o app de desktop baixou a versão nova (window.revyApp, do preload.cjs do app).
//   No Mac, quando o app não pode se trocar sozinho (rodando do dmg, sem permissão na pasta), "Nova versão · Baixar":
//   o app abre a página do release.
// - "Nova versão · Recarregar": o servidor subiu outra versão do painel depois que esta página abriu. A página pergunta
//   /api/versao-painel ao abrir, ao voltar à aba e a cada poucos segundos (o service worker usa a resposta); a primeira resposta é a versão de partida, e só
//   uma diferente dela acende a pílula. A data-versao do HTML (posta pelo servidor) não serve de partida: o service worker
//   abre a página guardada antes da nova (sw-cache.js), e a guardada traz a versão de antes do último deploy, o que
//   acendia a pílula logo ao abrir. Com o campo do chat preenchido ela espera: recarregar perderia o que a pessoa escreve.
// O app vem antes: reiniciar o app já traz o painel novo.
import { tx } from './idioma.mjs';
// Curto de propósito: a resposta vai ao service worker, que só abre na hora a página guardada de uma versão confirmada há pouco.
export const CONFERIR_A_CADA_MS = 10_000;
const ESPERA_DIGITANDO_MS = 2000;
// O cache de páginas do service worker (sw-cache.js): a página guardada abre antes da nova, então recarregar sem
// apagá-la mostraria a velha de novo.
const CACHE_DE_PAGINAS = 'painel-v1-paginas';

// O que a pílula mostra agora, ou null. `app`: a versão pronta do app (ou null); `appAcao`: "reiniciar" ou "baixar";
// `base`: a versão com que a página saiu; `atual`: a do servidor na última conferência; `digitando`: o campo do chat tem texto.
export function oQueMostrar({ app = null, appAcao = 'reiniciar', base = '', atual = '', digitando = false } = {}) {
  if (app && appAcao === 'baixar') return { tipo: 'app', texto: tx('Nova versão'), botao: tx('Baixar'), dica: tx`Saiu a versão ${app} do Revy Agents. Baixar a versão nova` };
  if (app) return { tipo: 'app', texto: tx('Atualização pronta'), botao: tx('Reiniciar'), dica: tx`A versão ${app} do Revy Agents está pronta. Reiniciar para atualizar` };
  if (base && atual && base !== atual && !digitando) return { tipo: 'painel', texto: tx('Nova versão'), botao: tx('Recarregar'), dica: tx('Saiu uma versão nova do painel. Recarregar a página') };
  return null;
}

// Liga a pílula na página (chamada pelo trilho.js). `win`: a janela (nos testes, a do navegador mesmo).
export function ligarPilula(win = globalThis.window) {
  const doc = win?.document, caixa = doc?.getElementById('sb-atualizar');
  if (!caixa) return;
  const texto = caixa.querySelector('.sb-atualizar-texto'), botao = caixa.querySelector('.sb-atualizar-botao'), rotulo = botao.querySelector('span');
  // `base` fica vazia até a primeira resposta do servidor; `data-versao` só diz que o servidor conhece a pílula.
  const estado = { app: null, appAcao: 'reiniciar', base: '', atual: '' };
  const conhece = Boolean(caixa.dataset.versao);
  let espera = null;
  const digitando = () => Boolean(doc.getElementById('pedido')?.value.trim());

  function pintar() {
    const m = oQueMostrar({ ...estado, digitando: digitando() });
    caixa.hidden = !m;
    doc.getElementById('sb-abrir')?.toggleAttribute('data-novidade', Boolean(m));
    // Esperando o campo esvaziar: o envio limpa o campo sem evento de input, então confere de novo daqui a pouco.
    win.clearTimeout(espera);
    if (!m && estado.atual && estado.atual !== estado.base) espera = win.setTimeout(pintar, ESPERA_DIGITANDO_MS);
    if (!m) return;
    caixa.dataset.tipo = m.tipo;
    texto.textContent = m.texto;
    rotulo.textContent = m.botao;
    botao.title = `${m.texto} · ${m.botao}`;
    botao.setAttribute('aria-label', m.dica);
  }

  // Conta ao service worker a versão de agora. As telas da barra vão junto quando a versão ou a barra mudam: ele busca por
  // trás as que não tem (ou que são de antes do deploy), para o clique abrir na hora e uma vez só.
  let avisadas = '';
  function avisarWorker(versao) {
    const worker = win.navigator?.serviceWorker?.controller;
    if (!worker) return;
    const paginas = [...doc.querySelectorAll('.sb a[href^="/"]:not([hidden])')].map((a) => a.getAttribute('href'));
    const cara = `${versao} ${paginas.join(' ')}`;
    worker.postMessage({ tipo: 'painel-versao', versao, ...(cara !== avisadas && { paginas }) });
    avisadas = cara;
  }

  async function recarregar() {
    try { await win.caches?.delete(CACHE_DE_PAGINAS); } catch { /* sem service worker: o reload basta */ }
    win.location.reload();
  }
  botao.addEventListener('click', async () => {
    if (caixa.dataset.tipo !== 'app') return recarregar();
    botao.disabled = true;
    // O app desliga os serviços e o banco antes de instalar; se recusar (ou só abriu a página para baixar), o botão volta.
    const ok = await Promise.resolve(win.revyApp?.atualizacao?.reiniciar?.()).catch(() => false);
    if (!ok) botao.disabled = false;
  });

  const app = win.revyApp?.atualizacao;
  if (typeof app?.aoPronto === 'function') app.aoPronto((versao, acao) => { estado.app = String(versao || 'nova'); estado.appAcao = acao === 'baixar' ? 'baixar' : 'reiniciar'; pintar(); });

  let conferindo = false;
  async function conferir() {
    if (doc.hidden || conferindo || !conhece) return;
    conferindo = true;
    try {
      const r = await win.fetch('/api/versao-painel', { cache: 'no-store' });
      if (!r.ok || !String(r.headers.get('content-type')).includes('json')) return; // sem sessão ou servidor fora: tenta depois
      const { versao } = await r.json();
      if (typeof versao === 'string' && versao) { estado.base ||= versao; estado.atual = versao; pintar(); avisarWorker(versao); }
    } catch { /* rede fora: tenta depois */ } finally { conferindo = false; }
  }
  doc.addEventListener('input', (e) => { if (e.target?.id === 'pedido') pintar(); });
  doc.addEventListener('visibilitychange', conferir);
  win.setInterval(conferir, CONFERIR_A_CADA_MS);
  conferir();
}
