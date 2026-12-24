// A Cloudflare troca o corpo de todo 502 e 504 que sai daqui pela página de erro dela, e a frase do painel se perde: medido em
// 24 dez 2026, POST /api/fontes/entrar chegou ao navegador como "502, html, 6471 bytes". No pedido que passou por ela (cf-ray, que ela
// põe em todos), os dois saem como 500, que ela entrega inteiro. Nos outros o status continua o de verdade.
export const statusNaCloudflare = (pedido, status) => ((status === 502 || status === 504) && pedido.headers['cf-ray'] !== undefined ? 500 : status);
