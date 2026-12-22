// O pedido veio direto desta máquina? Só por loopback, nunca pelo túnel nem por proxy (esses levam cabeçalhos de quem veio de
// fora). Guarda as rotas internas: as tools de um MCP e o bot do Telegram.
const LOOPBACK = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
const CABECALHOS_DE_PROXY = ["cf-connecting-ip", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "forwarded"];
export const ehLoopbackDireto = (pedido) => LOOPBACK.includes(pedido.socket?.remoteAddress) && !CABECALHOS_DE_PROXY.some((h) => pedido.headers?.[h] !== undefined);
