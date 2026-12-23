// Uma leitura por recurso na abertura da página. A Conversa, a barra lateral (trilho.js) e o sino (notificacoes.js) leem
// /api/agente, /api/agentes e /api/agente/andamento ao mesmo tempo; cada um pedindo o seu, a abertura pagava a mesma ida e
// volta (~250 ms do Brasil à VPS) duas ou três vezes. lerJunto(url) entrega a todos o pedido que já está no ar, ou que
// voltou há menos de JANELA_MS; depois disso a leitura vai à rede de novo, como um fetch comum.
// Só para leitura (GET) que pode ser repetida sem diferença: nada que muda a cada segundo (passos do turno, QR).
export const JANELA_MS = 2000;
const vivas = new Map();
// Quem acabou de mudar o recurso não pode ler a resposta de antes da mudança.
export const esquecer = (url) => vivas.delete(url);

export function lerJunto(url, { buscar = globalThis.fetch, janela = JANELA_MS } = {}) {
  let lida = vivas.get(url);
  if (!lida) {
    lida = buscar(url, { cache: 'no-store' }).then(async (r) => ({ status: r.status, tipo: r.headers.get('content-type'), texto: await r.text() }));
    vivas.set(url, lida);
    const sair = () => { if (vivas.get(url) === lida) vivas.delete(url); };
    lida.then(() => setTimeout(sair, janela), sair);
  }
  // Cada um recebe a sua Response: o corpo de uma Response só pode ser lido uma vez.
  return lida.then(({ status, tipo, texto }) => new Response([101, 204, 205, 304].includes(status) ? null : texto, { status, headers: { 'content-type': tipo || 'application/json; charset=utf-8' } }));
}
