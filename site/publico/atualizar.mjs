// A página aberta com o código de antes de um deploy. O service worker (sw-cache.js) abre o HTML guardado e só busca o novo
// por trás, para valer na próxima visita; uma aba que já estava aberta fica com o código velho até recarregar. Em 21 dez o
// teste da mensagem no meio do turno, numa página aberta logo depois do deploy, rodou a conversa.js de antes: a mensagem subiu
// para cima do bloco e o salvar dela gravou por cima da ordem certa que o servidor tinha gravado.
// Aqui a página compara os `?v=` dos scripts dela com os do HTML que o servidor manda agora. Mudou: guarda o HTML novo onde o
// service worker o procura e recarrega, quando der: sem texto escrito nos campos e sem trabalho em curso na página
// (`window.painelOcupado`, que a conversa liga enquanto um turno roda ou uma gravação não saiu).

const SCRIPT = /<script\b[^>]*?\bsrc=["']([^"'?#]+)\?v=([0-9a-f]{12})["']/gi;
const CACHE_DAS_PAGINAS = 'painel-v1-paginas'; // o mesmo nome de sw-cache.js
const ENTRE_CONFERIDAS_MS = 60_000; // no máximo uma conferida por minuto (a volta à aba confere)
const DE_TEMPOS_EM_TEMPOS_MS = 5 * 60_000; // com a aba à vista
const ESPERA_PARA_RECARREGAR_MS = 3000;

// Os scripts do HTML com versão: endereço -> versão.
export function versoesDoHtml(html) {
  const mapa = new Map();
  for (const [, endereco, v] of String(html ?? '').matchAll(SCRIPT)) mapa.set(endereco, v);
  return mapa;
}

// Mudou se algum script das duas tem outra versão. Sem nenhum em comum (página de erro, login), não é versão nova.
export function mudou(atual, novo) {
  for (const [endereco, v] of novo) if (atual.has(endereco) && atual.get(endereco) !== v) return true;
  return false;
}

// Pode recarregar sem perder nada: nenhum campo de texto mexido (com algo diferente do que a página trouxe) e a página não diz
// que está ocupada.
export function podeRecarregar(doc, ocupado) {
  if (typeof ocupado === 'function') { try { if (ocupado()) return false; } catch { return false; } }
  for (const campo of doc.querySelectorAll('textarea, input:not([type]), input[type="text"], input[type="search"], input[type="url"], input[type="email"]')) {
    if (String(campo.value ?? '').trim() && campo.value !== campo.defaultValue) return false;
  }
  return !doc.activeElement?.isContentEditable;
}

function versoesDaPagina() {
  const mapa = new Map();
  for (const s of document.querySelectorAll('script[src]')) {
    const m = /^([^?#]+)\?v=([0-9a-f]{12})/.exec(s.getAttribute('src') ?? '');
    if (m) mapa.set(m[1], m[2]);
  }
  return mapa;
}

function ligar() {
  const atual = versoesDaPagina();
  if (!atual.size) return;
  const endereco = location.href.split('#')[0];
  let ultima = 0, esperando = null;
  const recarregar = (assinatura) => {
    // Uma vez por versão nova: se o HTML guardado não trocou, não fica recarregando em volta.
    try { if (sessionStorage.getItem('painel-recarregou') === assinatura) return; sessionStorage.setItem('painel-recarregou', assinatura); } catch { /* sem sessionStorage: recarrega uma vez mesmo assim */ }
    location.reload();
  };
  const quandoDer = (assinatura) => {
    clearTimeout(esperando);
    if (podeRecarregar(document, window.painelOcupado)) return recarregar(assinatura);
    esperando = setTimeout(() => quandoDer(assinatura), ESPERA_PARA_RECARREGAR_MS);
  };
  const conferir = async () => {
    if (esperando || Date.now() - ultima < ENTRE_CONFERIDAS_MS) return;
    ultima = Date.now();
    try {
      // fetch comum (não é navegação): o service worker deixa passar direto à rede.
      const r = await fetch(endereco, { cache: 'no-store', credentials: 'same-origin', headers: { accept: 'text/html' } });
      if (!r.ok || r.redirected || !/text\/html/.test(r.headers.get('content-type') ?? '')) return;
      const html = await r.text(), novo = versoesDoHtml(html);
      if (!mudou(atual, novo)) return;
      try { await (await caches.open(CACHE_DAS_PAGINAS)).put(endereco, new Response(html, { headers: { 'content-type': r.headers.get('content-type') } })); } catch { /* sem service worker: o reload já busca na rede */ }
      quandoDer([...novo].map(([e, v]) => `${e}?v=${v}`).sort().join(' '));
    } catch { /* sem rede: a próxima conferida tenta */ }
  };
  conferir();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') conferir(); });
  setInterval(() => { if (document.visibilityState === 'visible') conferir(); }, DE_TEMPOS_EM_TEMPOS_MS);
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') ligar();
