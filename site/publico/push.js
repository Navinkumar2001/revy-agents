// Inscrição de push do painel (ops/operacao/push.mjs): registra o service worker e manda a inscrição ao servidor.
// Só pede permissão quando chamado por um gesto ou pelo primeiro cartão de aprovação; nunca sozinho.
const deBase64Url = texto => {
  const b = atob(texto.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(texto.length / 4) * 4, '='));
  return Uint8Array.from(b, c => c.charCodeAt(0));
};
export const pushPossivel = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext;

// `pedirPermissao`: false só renova a inscrição de quem já deu permissão (abrir a página não pergunta nada).
export async function inscreverPush({ csrf, pedirPermissao = false }) {
  if (!pushPossivel()) return false;
  if (Notification.permission === 'default' && pedirPermissao) await Notification.requestPermission().catch(() => {});
  if (Notification.permission !== 'granted') return false;
  const registro = await navigator.serviceWorker.register('/sw.js');
  const resposta = await fetch('/api/push', { cache: 'no-store' });
  if (!resposta.ok) return false;
  const { chave } = await resposta.json();
  const inscricao = (await registro.pushManager.getSubscription()) ?? await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deBase64Url(chave) });
  const r = await fetch('/api/push/inscrever', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await csrf() }, body: JSON.stringify(inscricao.toJSON()) });
  return r.ok;
}

// O painel visível avisa que está na tela: este aparelho fica sem push (a página avisa sozinha), os outros recebem.
// Só pinga visível e só com inscrição: aba escondida ou aparelho sem push não seguram nada.
export function manterPresenca({ csrf, intervaloMs = 30_000 }) {
  const ping = async () => {
    if (document.hidden || !pushPossivel()) return;
    try {
      const registro = await navigator.serviceWorker.getRegistration('/sw.js');
      const endpoint = (await registro?.pushManager.getSubscription())?.endpoint;
      if (!endpoint) return;
      await fetch('/api/push/presenca', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await csrf() }, body: JSON.stringify({ endpoint }) });
    } catch { /* sem rede: o push volta a valer */ }
  };
  ping();
  document.addEventListener('visibilitychange', ping);
  return setInterval(ping, intervaloMs);
}
