// Guarda de endereço: o que o motor busca ou manda buscar na internet nunca é um lugar da máquina nem da rede de casa.
// Usada pela leitura dos sites da Prospecção (ops/prospeccao/fila.mjs) e pela pesquisa na web (ops/conexoes/pesquisa-web.mjs).
import { lookup as resolverDns } from "node:dns";
import { lookup as resolverPromessa } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const NAO_PUBLICOS = new BlockList();
for (const [rede, prefixo] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.168.0.0", 16], ["224.0.0.0", 3],
]) NAO_PUBLICOS.addSubnet(rede, prefixo, "ipv4");
NAO_PUBLICOS.addAddress("::", "ipv6");
NAO_PUBLICOS.addAddress("::1", "ipv6");
NAO_PUBLICOS.addSubnet("fc00::", 7, "ipv6");
NAO_PUBLICOS.addSubnet("fe80::", 10, "ipv6");

/** IP que se pode contatar: nem privado, nem loopback, nem link-local, nem multicast (IPv4 mapeado em IPv6 incluso). */
export function ehEnderecoPublico(ip) {
  const versao = isIP(String(ip));
  if (!versao) return false;
  try {
    return !NAO_PUBLICOS.check(String(ip), versao === 4 ? "ipv4" : "ipv6");
  } catch {
    return false;
  }
}

/** O `lookup` de `http.request`: resolve o nome e só entrega endereços públicos; sem nenhum, a conexão falha. */
export function lookupPublico(host, opcoes, cb) {
  if (typeof opcoes === "function") { cb = opcoes; opcoes = {}; }
  resolverDns(host, { ...opcoes, all: true }, (err, enderecos) => {
    if (err) { cb(err); return; }
    const publicos = enderecos.filter((e) => ehEnderecoPublico(e.address));
    if (!publicos.length) { cb(Object.assign(new Error("endereço não público"), { code: "ENDERECO_NAO_PUBLICO" })); return; }
    if (opcoes.all) cb(null, publicos);
    else cb(null, publicos[0].address, publicos[0].family);
  });
}

/** http ou https, e IP literal só se for público. O nome fica para o `lookup`, na hora de conectar. */
export function urlPermitida(texto, base) {
  let u;
  try { u = new URL(texto, base); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !ehEnderecoPublico(host)) return null;
  return u;
}

// Nomes que só existem na máquina ou na rede de casa, mesmo quando o DNS de alguém responde a eles.
const NOME_INTERNO = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|home\.arpa)$/i;

/**
 * Confere um endereço que o modelo pediu, antes de qualquer pedido sair. Devolve a URL ou `null`. Mais dura que `urlPermitida`: sem
 * usuário e senha, sem nome de uma palavra só, e o nome precisa resolver só para endereço público (um interno no meio já recusa).
 * Nome que não resolve, ou DNS que não responde no prazo, também é `null`.
 */
export async function urlPublica(texto, { resolver = (host) => resolverPromessa(host, { all: true }), prazoMs = 5000 } = {}) {
  const u = urlPermitida(texto);
  if (!u || u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (isIP(host)) return ehEnderecoPublico(host) ? u : null;
  if (!host.includes(".") || NOME_INTERNO.test(host)) return null;
  let relogio;
  try {
    const enderecos = await Promise.race([resolver(host), new Promise((_, falha) => { relogio = setTimeout(() => falha(new Error("DNS sem resposta")), prazoMs); })]);
    return enderecos.length && enderecos.every((e) => ehEnderecoPublico(e.address)) ? u : null;
  } catch {
    return null;
  } finally {
    clearTimeout(relogio);
  }
}
