// Guarda de endereço: o que o motor busca ou manda buscar na internet nunca é um lugar da máquina nem da rede de casa.
// Usada pela leitura dos sites da Prospecção (ops/prospeccao/fila.mjs), pela pesquisa na web (ops/conexoes/pesquisa-web.mjs), pelo login
// dos apps (ops/conexoes/mcp-login.mjs) e pelas logos deles (ops/conexoes/fontes-busca.mjs).
import { lookup as resolverDns } from "node:dns";
import { lookup as resolverPromessa } from "node:dns/promises";
import { request as pedirHttp } from "node:http";
import { request as pedirHttps } from "node:https";
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";

const NAO_PUBLICOS = new BlockList();
for (const [rede, prefixo] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["224.0.0.0", 3],
]) {
  NAO_PUBLICOS.addSubnet(rede, prefixo, "ipv4");
  // NAT64: numa rede só de IPv6 todo site IPv4 chega assim, então aqui vale o IPv4 que vem dentro.
  NAO_PUBLICOS.addSubnet(`64:ff9b::${rede}`, 96 + prefixo, "ipv6");
}
for (const [rede, prefixo] of [
  ["::", 96], ["64:ff9b:1::", 48], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
]) NAO_PUBLICOS.addSubnet(rede, prefixo, "ipv6");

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
const hostDe = (u) => u.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
/** Só pelo que está escrito, sem DNS: IP não público, nome de uma palavra só ou de rede de casa. */
const ehDeCasa = (host) => (isIP(host) ? !ehEnderecoPublico(host) : !host.includes(".") || NOME_INTERNO.test(host));

/**
 * Confere um endereço que o modelo pediu, antes de qualquer pedido sair. Devolve a URL ou `null`. Mais dura que `urlPermitida`: sem
 * usuário e senha, sem nome de uma palavra só, e o nome precisa resolver só para endereço público (um interno no meio já recusa).
 * Nome que não resolve, ou DNS que não responde no prazo, também é `null`.
 */
export async function urlPublica(texto, { resolver = (host) => resolverPromessa(host, { all: true }), prazoMs = 5000 } = {}) {
  const u = urlPermitida(texto);
  if (!u || u.username || u.password) return null;
  const host = hostDe(u);
  if (ehDeCasa(host)) return null;
  if (isIP(host)) return u;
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

const REDIRECTS = new Set([301, 302, 303, 307, 308]), MAX_REDIRECTS = 5;
const recusado = () => Object.assign(new Error("endereço não público"), { code: "ENDERECO_NAO_PUBLICO" });

// Um pedido, sem seguir redirect, com o endereço conferido na hora de conectar: o DNS não tem como responder uma coisa à conferência e
// outra à conexão. O `fetch` do Node não aceita `lookup`, daí o `http.request`.
function pedirPreso(url, { method = "GET", headers, body, signal, lookup = lookupPublico }) {
  return new Promise((ok, falha) => {
    const corpo = body == null ? null : Buffer.from(String(body));
    const cabecalhos = { accept: "*/*", "user-agent": "node", ...Object.fromEntries(new Headers(headers)), "accept-encoding": "identity", ...(corpo && { "content-length": corpo.length }) };
    const req = (new URL(url).protocol === "https:" ? pedirHttps : pedirHttp)(url, { method, agent: false, lookup, signal, headers: cabecalhos }, (res) => {
      try {
        const recebidos = new Headers();
        for (let i = 0; i < res.rawHeaders.length; i += 2) recebidos.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
        const semCorpo = [204, 205, 304].includes(res.statusCode);
        if (semCorpo) res.resume();
        ok(new Response(semCorpo ? null : Readable.toWeb(res), { status: res.statusCode, headers: recebidos }));
      } catch (e) { req.destroy(); falha(e); }
    });
    req.on("error", falha);
    req.end(corpo);
  });
}

/**
 * Um `fetch` para endereço que veio de fora: só lugar público, em cada redirect também. `digitado` é o endereço que o dono escreveu de
 * próprio punho: a origem dele é livre, e se ele já é da casa (localhost, IP ou nome da rede), o que ele indica também é.
 * `buscar` troca o pedido, para teste; a conferência do endereço continua valendo.
 */
export function buscaPublica({ digitado, buscar, lookup } = {}) {
  let origem = null;
  if (digitado) {
    const u = new URL(digitado);
    if (ehDeCasa(hostDe(u))) return buscar ?? fetch;
    origem = u.origin;
  }
  return async (url, opcoes = {}) => {
    let alvo = new URL(url), pedido = opcoes;
    for (let salto = 0; ; salto++) {
      const livre = alvo.origin === origem;
      if (alvo.username || alvo.password || (!livre && (!urlPermitida(alvo) || ehDeCasa(hostDe(alvo))))) throw recusado();
      const pedir = buscar ?? (livre ? fetch : pedirPreso);
      const r = await pedir(alvo.href, { ...pedido, redirect: "manual", ...(pedir === pedirPreso && { lookup }) });
      const destino = REDIRECTS.has(r.status) ? r.headers.get("location") : null;
      if (!destino) return r;
      r.body?.cancel().catch(() => {});
      if (salto === MAX_REDIRECTS) throw new Error("redirects demais");
      const proximo = new URL(destino, alvo);
      const headers = Object.fromEntries(new Headers(pedido.headers));
      if (proximo.origin !== alvo.origin) { delete headers.authorization; delete headers.cookie; }
      pedido = { ...pedido, headers };
      if (r.status === 303 || (r.status < 303 && pedido.method === "POST")) {
        delete headers["content-type"];
        pedido = { ...pedido, method: "GET", body: undefined };
      }
      alvo = proximo;
    }
  };
}
