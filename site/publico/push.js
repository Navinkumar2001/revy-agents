// Inscrição de push do painel (ops/operacao/push.mjs): registra o service worker e manda a inscrição ao servidor.
// Só pede permissão quando chamado por um gesto ou pelo primeiro cartão de aprovação; nunca sozinho.
import { tx } from './idioma.mjs';
const deBase64Url = texto => {
  const b = atob(texto.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(texto.length / 4) * 4, '='));
  return Uint8Array.from(b, c => c.charCodeAt(0));
};
const mesmaChave = (a, b) => a && b && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i]);
export const pushPossivel = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext;

// Este aparelho já manda avisos? Permissão dada e inscrição viva no service worker.
export async function pushAtivo() {
  if (!pushPossivel() || Notification.permission !== 'granted') return false;
  try { return Boolean(await (await navigator.serviceWorker.getRegistration('/sw.js'))?.pushManager.getSubscription()); } catch { return false; }
}

// { ok } ou { ok: false, motivo, detalhe }. `motivo`: sem-suporte, negado, sem-resposta (o pedido de permissão
// foi fechado ou o Chrome o escondeu na barra de endereço), registro, chave, inscricao ou servidor.
// `pedirPermissao`: false só renova a inscrição de quem já deu permissão (abrir a página não pergunta nada).
export async function ativarPush({ csrf, pedirPermissao = false }) {
  if (!pushPossivel()) return { ok: false, motivo: 'sem-suporte' };
  if (Notification.permission === 'default' && pedirPermissao) await Notification.requestPermission().catch(() => {});
  if (Notification.permission === 'denied') return { ok: false, motivo: 'negado' };
  if (Notification.permission !== 'granted') return { ok: false, motivo: 'sem-resposta' };
  let passo = 'registro';
  try {
    await navigator.serviceWorker.register('/sw.js');
    // No primeiro registro o worker ainda está instalando, e o subscribe recusa ("no active Service Worker").
    const registro = await Promise.race([navigator.serviceWorker.ready,
      new Promise((_, nao) => setTimeout(() => nao(Object.assign(new Error('o service worker não ativou em 15 s'), { name: 'Timeout' })), 15_000))]);
    passo = 'chave';
    const resposta = await fetch('/api/push', { cache: 'no-store' });
    if (!resposta.ok) return { ok: false, motivo: 'chave', detalhe: `GET /api/push: HTTP ${resposta.status}` };
    const chave = deBase64Url((await resposta.json()).chave);
    passo = 'inscricao';
    let inscricao = await registro.pushManager.getSubscription();
    // Inscrição feita com outra chave VAPID (chave regenerada no servidor) não recebe nada: troca.
    if (inscricao && !mesmaChave(inscricao.options?.applicationServerKey, chave)) { await inscricao.unsubscribe(); inscricao = null; }
    inscricao ??= await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
    passo = 'servidor';
    const r = await fetch('/api/push/inscrever', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await csrf() }, body: JSON.stringify(inscricao.toJSON()) });
    if (!r.ok) return { ok: false, motivo: 'servidor', detalhe: `POST /api/push/inscrever: HTTP ${r.status}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, motivo: passo, detalhe: `${e?.name ?? tx('Erro')}: ${e?.message ?? e}` };
  }
}

export async function inscreverPush(opcoes) { return (await ativarPush(opcoes)).ok; }

// O painel visível avisa que está na tela: este aparelho fica sem push (a página avisa sozinha), os outros recebem.
// Só pinga visível e só com inscrição: aba escondida ou aparelho sem push não seguram nada. Junto vai a conversa na tela
// (`data-vendo` do <html>, que a conversa.js marca): com ela aberta, o aviso dela não vira push em aparelho nenhum. Ao sair
// da tela, um último ping com `fora` solta a presença na hora, em vez de segurar o push pelos 90 s seguintes.
const conversaNaTela = () => document.documentElement.dataset.vendo || null;
export function manterPresenca({ csrf, intervaloMs = 30_000 }) {
  let marcado = false;
  const ping = async ({ sair = false } = {}) => {
    const fora = sair || document.hidden;
    if ((fora && !marcado) || !pushPossivel()) return;
    try {
      const registro = await navigator.serviceWorker.getRegistration('/sw.js');
      const endpoint = (await registro?.pushManager.getSubscription())?.endpoint;
      if (!endpoint) return;
      marcado = !fora;
      await fetch('/api/push/presenca', { method: 'POST', keepalive: fora, headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await csrf() }, body: JSON.stringify(fora ? { endpoint, fora: true } : { endpoint, vendo: conversaNaTela() }) });
    } catch { /* sem rede: o push volta a valer */ }
  };
  ping();
  document.addEventListener('visibilitychange', () => ping());
  // A conversa na tela trocou (conversa.js): a presença diz a nova na hora.
  document.addEventListener('painel-vendo', () => ping());
  addEventListener('pagehide', () => ping({ sair: true }));
  return setInterval(() => ping(), intervaloMs);
}
