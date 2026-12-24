import { isIP } from "node:net";

// O pedido veio direto desta máquina? Só por loopback, nunca pelo túnel nem por proxy (esses levam cabeçalhos de quem veio de
// fora). Guarda as rotas internas: as tools de um MCP e o bot do Telegram.
const LOOPBACK = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
const CABECALHOS_DE_PROXY = ["cf-connecting-ip", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "forwarded"];
const porProxy = (pedido) => CABECALHOS_DE_PROXY.some((h) => pedido.headers?.[h] !== undefined);
export const ehLoopbackDireto = (pedido) => LOOPBACK.includes(pedido.socket?.remoteAddress) && !porProxy(pedido);

// O nome com que o navegador chegou. Um site pode apontar o domínio dele para 127.0.0.1 (DNS rebinding) e falar daqui de dentro, com
// Origin e Host iguais: só o nome o entrega. A porta não conta, porque o Docker e o túnel SSH publicam em outra. Um IP na barra de
// endereço nunca é de um site assim.
const NOME_DAQUI = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const hostDe = (pedido) => String(pedido.headers?.host ?? "");
export const ehNomeDaInstalacao = (pedido, dominio = null) => NOME_DAQUI.test(hostDe(pedido)) || (Boolean(dominio) && hostDe(pedido).toLowerCase() === dominio);
export const chegouPorIp = (pedido) => isIP(hostDe(pedido).replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1")) !== 0;

// O navegador é deste computador? Por domínio, túnel, proxy ou IP da rede, não. No container quem pede chega sempre pelo endereço da
// ponte do Docker; ali só este computador alcança a porta, publicada em 127.0.0.1 (compose.yml), e quem vem do domínio traz o Host dele.
export const ehDesteComputador = (pedido, { docker = false } = {}) => NOME_DAQUI.test(hostDe(pedido))
  && (docker || LOOPBACK.includes(pedido.socket?.remoteAddress)) && !porProxy(pedido);
