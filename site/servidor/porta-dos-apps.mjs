// A porta dos apps: o segundo servidor HTTP do painel, que mostra ao navegador o app aberto pelo "Abrir o app" (ops/esteira/abrir-app.mjs).
// O app é código que o modelo escreveu; na origem do painel ele agiria com a sessão do dono. Por isso ele tem outra origem, sempre:
// - neste computador, a mesma máquina com o outro nome (o painel em localhost, o app em 127.0.0.1, e vice-versa) e outra porta. O cookie não
//   separa porta, só nome: com o mesmo nome, o do painel iria junto para o app. Por isso o app também não pode saber do endereço de dentro:
//   um link para localhost:<porta dele> levaria a pessoa, e o cookie do painel, direto a ele. Contra o app que faz isso de propósito não há
//   cabeçalho que sirva: ele roda neste computador, e a documentação diz (docs/docker.md);
// - no servidor, um nome próprio (PAINEL_APPS_DOMINIO), que chega por loopback pelo Caddy ou pelo túnel.
// Entra-se com um bilhete de uso único que só a sessão do dono tira do painel; ele vira um cookie que vale para aquela abertura e enquanto
// a sessão valer. O destino é fixo: o app aberto, em loopback. Nada do pedido escolhe para onde ir.
import { createHash, randomBytes } from 'node:crypto';
import { createServer, request, STATUS_CODES } from 'node:http';
import { ehNomeDaInstalacao } from './loopback.mjs';
import { statusNaCloudflare } from './status-na-cloudflare.mjs';

const ENTRAR = '/__revy/entrar', DE_CASA = '/__revy/';
export const COOKIE_DO_APP = 'revy_app', COOKIE_DO_APP_HTTPS = '__Host-revy-app', COOKIE_DE_QUEM = 'revy_app_de';
const BILHETE_MS = 60_000, MAX_BILHETES = 50, MAX_ENTRADAS = 50, CONECTAR_MS = 5000, RESPONDER_MS = 5 * 60_000, LER_MS = 10_000, CONFERIR_MS = 5000;
// Os do painel nunca chegam ao app, nem o app os grava: em 127.0.0.1 os dois podem ter o mesmo nome de host (server.mjs, COOKIE e vizinhos).
// Os cf_ são o login do Cloudflare Access: quem os tem passa pela porta da frente do painel.
const nossoCookie = (nome) => /^painel_/i.test(nome) || /^revy_app/i.test(nome) || /^__(?:Host|Secure)-(?:revy|painel)/i.test(nome) || /^cf_(?:authorization|appsession)$/i.test(nome);
const DE_SALTO = new Set(['connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);
// Quem é o visitante e por onde veio: o app responde só ao dono, e um deles o faria montar endereço errado.
const DE_PROXY = /^(?:cf-|x-forwarded-|x-real-ip$|forwarded$|true-client-ip$|cdn-loop$|via$)/;
// Valem para mais do que o app: HSTS e Clear-Site-Data alcançam o domínio do painel; alt-svc levaria o navegador a outra porta.
const SO_DO_APP = new Set(['strict-transport-security', 'clear-site-data', 'alt-svc', 'public-key-pins', 'public-key-pins-report-only']);
const LOOPBACK = /^(?:localhost\.?|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])$/i;

const sha = (t) => createHash('sha256').update(t).digest('hex');
const sortear = () => randomBytes(32).toString('base64url');
const cookiesDe = (cabecalho) => String(cabecalho ?? '').split(';').map((c) => c.trim()).filter(Boolean).map((c) => { const i = c.indexOf('='); return i < 0 ? ['', c] : [c.slice(0, i).trim(), c.slice(i + 1).trim()]; });

// ---------- os cabeçalhos (funções puras) ----------

const quebrar = (crus) => { const l = []; for (let i = 0; i < crus.length; i += 2) l.push([crus[i], crus[i + 1]]); return l; };
const deSalto = (lista) => new Set([...DE_SALTO, ...lista.filter(([n]) => n.toLowerCase() === 'connection').flatMap(([, v]) => v.split(',').map((x) => x.trim().toLowerCase()))]);

/**
 * O pedido como o app deve vê-lo. `fora`: a origem que o navegador usa; `porta`: a do app. Neste computador ele vê o endereço de fora: é
 * com ele que monta link. Pela internet (https) vê localhost, o nome que Django, Vite e Next aceitam sem configuração.
 */
export function cabecalhosParaOApp(crus, { fora, porta }) {
  const lista = quebrar(crus), salto = deSalto(lista), dentro = fora.startsWith('https:') ? `http://localhost:${porta}` : fora, saida = [];
  for (const [nome, valor] of lista) {
    const n = nome.toLowerCase();
    if (salto.has(n) || DE_PROXY.test(n) || n === 'host' || n === 'expect') continue;
    if (n === 'cookie') { const c = cookiesDe(valor).filter(([k]) => !nossoCookie(k)).map(([k, v]) => (k ? `${k}=${v}` : v)).join('; '); if (c) saida.push(nome, c); continue; }
    // Django, Vite e Next conferem os dois contra o Host. O de outro site passa como veio: quem recusa é o app.
    if (n === 'origin') { saida.push(nome, valor === fora ? dentro : valor); continue; }
    if (n === 'referer') { saida.push(nome, valor === fora || valor.startsWith(`${fora}/`) ? dentro + valor.slice(fora.length) : valor); continue; }
    saida.push(nome, valor);
  }
  return ['Host', dentro.slice('http://'.length), ...saida];
}
/** O Set-Cookie do app sem alcance fora dele: sem Domain, e nunca com nome nosso (null). */
export function cookieDoApp(valor) {
  const [par, ...resto] = String(valor).split(';'), nome = par.includes('=') ? par.slice(0, par.indexOf('=')).trim() : '';
  if (!nome || nossoCookie(nome)) return null;
  return [par.trim(), ...resto.map((a) => a.trim()).filter((a) => a && !/^domain\s*(?:=|$)/i.test(a))].join('; ');
}
/** O endereço de dentro (localhost:<porta do app>) volta a ser um caminho do endereço de fora. O relativo fica como está. */
export function enderecoParaFora(valor, porta) {
  let u;
  try { u = new URL(valor, 'http://relativo.invalid/'); } catch { return valor; } // com base, para ler também //localhost:<porta>
  if (!/^https?:$/.test(u.protocol) || !LOOPBACK.test(u.hostname) || Number(u.port || (u.protocol === 'https:' ? 443 : 80)) !== porta) return valor;
  return `${u.pathname.replace(/^\/{2,}/, '/')}${u.search}${u.hash}`;
}
// Os cabeçalhos que levam a pessoa (ou o navegador) a outro endereço, e onde ele está em cada um.
const COM_ENDERECO = {
  location: enderecoParaFora, 'content-location': enderecoParaFora,
  refresh: (v, porta) => v.replace(/^([\s\d.]*[;,\s]\s*(?:url\s*=\s*)?["']?)([^"']+)/i, (_, antes, url) => antes + enderecoParaFora(url, porta)),
  link: (v, porta) => v.replace(/<([^<>]*)>/g, (_, url) => `<${enderecoParaFora(url, porta)}>`),
};
/** A resposta como o navegador deve vê-la. */
export function cabecalhosParaFora(crus, { porta }) {
  const lista = quebrar(crus), salto = deSalto(lista), saida = [];
  for (const [nome, valor] of lista) {
    const n = nome.toLowerCase();
    if (salto.has(n) || SO_DO_APP.has(n)) continue;
    if (n === 'set-cookie') { const c = cookieDoApp(valor); if (c) saida.push(nome, c); continue; }
    saida.push(nome, Object.hasOwn(COM_ENDERECO, n) ? COM_ENDERECO[n](valor, porta) : valor);
  }
  return saida;
}

// ---------- as páginas daqui ----------

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const FIXOS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': CSP };
const ESTILO = ':root{color-scheme:light dark}body{display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box;font:600 21px/1.4 system-ui,sans-serif;text-align:center}';
const pagina = (idioma, frase, script = '') => `<!DOCTYPE html><html lang="${idioma === 'en' ? 'en-US' : 'pt-BR'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Revy Agents</title><link rel="stylesheet" href="${ENTRAR}.css">${script}<body><p id="frase">${frase}</p></body></html>`;
const FRASES = {
  pt: { abrindo: 'Abrindo o app', abra: 'Abra pelo Revy Agents', parou: 'O app fechou. Abra de novo pelo Revy Agents.' },
  en: { abrindo: 'Opening the app', abra: 'Open it from Revy Agents', parou: 'The app closed. Open it again from Revy Agents.' },
};
// O bilhete sai da barra de endereço antes de qualquer pedido. O service worker de um app anterior não é aceito na porta (abaixo); o de
// antes dessa regra sai aqui.
const SCRIPT = `const bilhete = location.hash.slice(1); history.replaceState(null, '', location.pathname);
const falhou = () => { document.getElementById('frase').textContent = document.documentElement.dataset.abra; };
(async () => {
  try { for (const r of await navigator.serviceWorker?.getRegistrations() ?? []) await r.unregister(); } catch { /* o navegador não tem */ }
  const r = await fetch('${ENTRAR}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bilhete }) });
  if (r.ok) location.replace((await r.json()).caminho); else falhou();
})().catch(falhou);`;

/**
 * `alvo()`: { id, chave, host, porta, caminho } do app aberto, ou null. `tocar(id)`: chegou pedido. `dominio`: PAINEL_APPS_DOMINIO.
 * `portaDeFora`: a porta que o navegador vê (o Docker publica noutra); sem ela, a que escuta. `idioma()`: o da instalação. `lerMs`: quanto o
 * corpo do bilhete pode demorar; `conferirMs`: de quanto em quanto tempo o que está em curso prova que a sessão ainda vale.
 */
export function criarPortaDosApps({ alvo, tocar = () => {}, dominio = null, dominioDoPainel = null, portaDeFora = null, idioma = () => 'pt', agora = Date.now, lerMs = LER_MS, conferirMs = CONFERIR_MS }) {
  const bilhetes = new Map(), entradas = new Map(), abertos = new Map(); // hash -> { app, validade, vale } | hash -> { app, vale } | id -> sockets
  const https = (pedido) => Boolean(dominio) && String(pedido.headers.host ?? '').toLowerCase() === dominio;
  const origemDe = (pedido) => `${https(pedido) ? 'https' : 'http'}://${pedido.headers.host}`;
  const frases = () => FRASES[idioma() === 'en' ? 'en' : 'pt'];
  let estado = 'fechada', porta = null;
  const emCurso = new Map(); // pedido que está passando -> como cortá-lo

  /** A entrada que o cookie do pedido abre: do app de agora, com a sessão do dono ainda valendo. */
  function entrada(pedido) {
    const app = alvo(), nome = https(pedido) ? COOKIE_DO_APP_HTTPS : COOKIE_DO_APP;
    if (!app) return null;
    for (const [k, v] of cookiesDe(pedido.headers.cookie)) {
      const e = k === nome ? entradas.get(sha(v)) : null;
      if (e?.app === app.id && e.vale()) return app;
    }
    return null;
  }
  // Um fluxo aberto (SSE, WebSocket, um arquivo grande) não faz pedido novo: é aqui que ele cai quando a sessão do dono acaba.
  const conferindo = setInterval(() => { for (const [pedido, cortar] of [...emCurso]) if (!entrada(pedido)) cortar(); }, conferirMs);
  conferindo.unref();
  // De outro site com o cookie daqui: um subdomínio vizinho é "o mesmo site" para o SameSite. `null` é o formulário de uma página com
  // Referrer-Policy: no-referrer (o Helmet já vem assim); o navegador diz no Sec-Fetch-Site se ela é a do próprio app.
  function veioDeFora(pedido) {
    const { origin } = pedido.headers;
    return origin !== undefined && origin !== origemDe(pedido) && !(origin === 'null' && pedido.headers['sec-fetch-site'] === 'same-origin');
  }
  function segurar(id, socket) {
    if (!abertos.has(id)) abertos.set(id, new Set());
    const lista = abertos.get(id); if (lista.has(socket)) return;
    lista.add(socket); socket.once('close', () => { lista.delete(socket); if (!lista.size && abertos.get(id) === lista) abertos.delete(id); });
  }

  const responder = (resposta, status, corpo, cabecalhos = {}) => {
    resposta.writeHead(statusNaCloudflare(resposta.req, status), { ...FIXOS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(corpo), ...cabecalhos });
    resposta.end(resposta.req?.method === 'HEAD' ? undefined : corpo);
  };
  // O corpo de um pedido recusado não é lido: a conexão fecha.
  const recusar = (resposta, status, frase) => responder(resposta, status, pagina(idioma(), frase), { Connection: 'close' });
  const json = (resposta, status, dados, mais = {}) => responder(resposta, status, JSON.stringify(dados), { 'Content-Type': 'application/json', ...mais });

  function lerCurto(pedido, max = 1024) {
    return new Promise((ok, falha) => {
      let t = '';
      const chega = (porque) => { falha(new Error(porque)); pedido.destroy(); }, prazo = setTimeout(chega, lerMs, 'demorou');
      pedido.setEncoding('utf8');
      pedido.on('data', (d) => { t += d; if (t.length > max) chega('grande'); });
      pedido.on('end', () => { clearTimeout(prazo); ok(t); }); pedido.on('error', falha); pedido.on('close', () => { clearTimeout(prazo); falha(new Error('fechou')); });
    });
  }
  async function trocarBilhete(pedido, resposta) {
    if (pedido.headers.origin !== origemDe(pedido) || String(pedido.headers['content-type']).split(';')[0] !== 'application/json') return json(resposta, 403, {}, { Connection: 'close' });
    let dado = null;
    try { dado = JSON.parse(await lerCurto(pedido))?.bilhete; } catch { /* torto */ }
    const hash = typeof dado === 'string' && /^[\w-]{43}$/.test(dado) ? sha(dado) : null, b = hash ? bilhetes.get(hash) : null, app = alvo();
    if (hash) bilhetes.delete(hash);
    if (!b || b.validade <= agora() || !app || b.app !== app.id || !b.vale()) return json(resposta, 403, {});
    const seguro = https(pedido), valor = sortear(), jaVeio = cookiesDe(pedido.headers.cookie), quem = sha(app.chave).slice(0, 16);
    for (const [k, e] of entradas) if (e.app !== app.id || !e.vale()) entradas.delete(k);
    if (entradas.size >= MAX_ENTRADAS) entradas.delete(entradas.keys().next().value);
    entradas.set(sha(valor), { app: app.id, vale: b.vale });
    const fim = `; Path=/; HttpOnly; SameSite=Lax${seguro ? '; Secure' : ''}`, cookies = [`${seguro ? COOKIE_DO_APP_HTTPS : COOKIE_DO_APP}=${valor}${fim}`, `${COOKIE_DE_QUEM}=${quem}${fim}; Max-Age=31536000`];
    // Outro app neste navegador: o que o anterior guardou (localStorage, banco, service worker, cache) não é deste. O do mesmo app fica.
    // Nunca "cookies": o navegador apagaria também os do domínio do painel. No nome só dos apps eles saem um a um; em localhost podem ser de
    // outro programa da pessoa, e ficam.
    // Dois, ou um diferente: o app anterior pode ter posto o dele ao lado do nosso.
    const de = jaVeio.filter(([k]) => k === COOKIE_DE_QUEM), trocou = de.length !== 1 || de[0][1] !== quem;
    if (trocou && seguro) for (const nome of new Set(jaVeio.map(([k]) => k))) if (nome && !nossoCookie(nome)) cookies.push(`${nome}=; Path=/; Max-Age=0; Secure`);
    return json(resposta, 200, { caminho: app.caminho }, { 'Set-Cookie': cookies, ...(trocou && { 'Clear-Site-Data': '"cache", "storage"' }) });
  }

  function daCasa(pedido, resposta, caminho) {
    if (caminho === ENTRAR && pedido.method === 'POST') return trocarBilhete(pedido, resposta);
    if (pedido.method !== 'GET' && pedido.method !== 'HEAD') return recusar(resposta, 405, frases().abra);
    if (caminho === ENTRAR) return responder(resposta, 200, pagina(idioma(), frases().abrindo, `<script type="module" src="${ENTRAR}.js"></script>`).replace('<html ', `<html data-abra="${frases().abra}" `));
    if (caminho === `${ENTRAR}.js`) return responder(resposta, 200, SCRIPT, { 'Content-Type': 'text/javascript; charset=utf-8' });
    if (caminho === `${ENTRAR}.css`) return responder(resposta, 200, ESTILO, { 'Content-Type': 'text/css; charset=utf-8' });
    return recusar(resposta, 404, frases().abra);
  }

  // O alvo é sempre o app aberto, em loopback. `agent: false`: uma conexão por pedido, sem sobra de uma abertura para outra.
  const pedirAoApp = (app, pedido, cabecalhos) => request({ host: app.host, port: app.porta, method: pedido.method, path: pedido.url, headers: cabecalhos, agent: false, setHost: false });

  function passar(app, pedido, resposta) {
    tocar(app.id); segurar(app.id, pedido.socket);
    const cabecalhos = cabecalhosParaOApp(pedido.rawHeaders, { fora: origemDe(pedido), porta: app.porta });
    if (pedido.headers['transfer-encoding']) cabecalhos.push('Transfer-Encoding', 'chunked'); // o Node remonta os pedaços; sem isto um DELETE com corpo sairia sem tamanho
    const p = pedirAoApp(app, pedido, cabecalhos);
    let respondeu = false;
    emCurso.set(pedido, () => resposta.destroy());
    const cair = (status) => { p.destroy(); if (resposta.headersSent) resposta.destroy(); else recusar(resposta, status, frases().parou); };
    const conectar = setTimeout(() => cair(504), CONECTAR_MS);
    p.on('socket', (s) => s.once('connect', () => { clearTimeout(conectar); segurar(app.id, s); }));
    p.setTimeout(RESPONDER_MS, () => { if (!resposta.headersSent) cair(504); }); // depois que começou, um fluxo aberto (SSE) pode ficar quieto
    p.on('response', (r) => {
      respondeu = true;
      // A frase do status não passa: o Node lê do app o que depois se recusa a escrever, e o erro derrubaria o painel. O status torto, idem.
      try { if (r.statusCode < 200) return cair(502); resposta.writeHead(r.statusCode, cabecalhosParaFora(r.rawHeaders, { porta: app.porta })); }
      catch { return cair(502); }
      resposta.flushHeaders();
      r.on('error', () => resposta.destroy()); r.on('aborted', () => resposta.destroy());
      r.pipe(resposta);
    });
    p.on('upgrade', (r, doApp) => { respondeu = true; doApp.destroy(); cair(502); }); // um 101 que ninguém pediu
    // Depois da resposta quem manda é ela: um app que recusa um envio grande responde e fecha antes de ler tudo.
    p.on('error', () => { clearTimeout(conectar); if (!respondeu) cair(502); });
    // Quem fechou a aba não deixa o app trabalhando à toa.
    resposta.on('close', () => { clearTimeout(conectar); emCurso.delete(pedido); p.destroy(); });
    pedido.on('error', () => p.destroy());
    pedido.pipe(p);
  }

  const servidor = createServer({ requestTimeout: 30 * 60_000 }, (pedido, resposta) => {
    // O nome que o navegador usou tem de ser um dos nossos: um site que aponte o domínio dele para 127.0.0.1 não entra.
    if (!ehNomeDaInstalacao(pedido, dominio)) return recusar(resposta, 421, frases().abra);
    if (!pedido.url.startsWith('/')) return recusar(resposta, 400, frases().abra);
    const caminho = pedido.url.split('?')[0];
    if (caminho.startsWith(DE_CASA)) return Promise.resolve(daCasa(pedido, resposta, caminho)).catch(() => resposta.destroy());
    const app = entrada(pedido);
    if (!app) return recusar(resposta, 401, frases().abra);
    // Um service worker ficaria na porta depois de o app fechar, respondendo no lugar do próximo (até na página de entrada). O app abre sem ele.
    if (pedido.headers['service-worker'] === 'script') return recusar(resposta, 403, frases().abra);
    if (pedido.method !== 'GET' && pedido.method !== 'HEAD' && veioDeFora(pedido)) return recusar(resposta, 403, frases().abra);
    return passar(app, pedido, resposta);
  });
  servidor.on('upgrade', (pedido, socket, cabeca) => {
    socket.on('error', () => socket.destroy());
    const recusado = (status) => { socket.setTimeout(2000, () => socket.destroy()); socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? 'Unknown'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy()); };
    if (!ehNomeDaInstalacao(pedido, dominio) || !pedido.url.startsWith('/')) return recusado(421);
    const app = entrada(pedido);
    if (!app) return recusado(401);
    // O navegador sempre manda a Origin aqui, e o SameSite não separa um subdomínio do outro.
    if (pedido.headers.origin !== undefined && pedido.headers.origin !== origemDe(pedido)) return recusado(403);
    tocar(app.id); segurar(app.id, socket);
    const cabecalhos = cabecalhosParaOApp(pedido.rawHeaders, { fora: origemDe(pedido), porta: app.porta });
    const p = pedirAoApp(app, pedido, [...cabecalhos, 'Connection', 'Upgrade', 'Upgrade', String(pedido.headers.upgrade)]);
    p.setTimeout(30_000, () => { p.destroy(); recusado(504); });
    p.on('error', () => { if (!socket.destroyed) recusado(502); });
    p.on('response', (r) => { r.resume(); recusado(r.statusCode >= 400 ? r.statusCode : 502); }); // o app não quis trocar
    p.on('upgrade', (r, doApp, resto) => {
      p.setTimeout(0); segurar(app.id, doApp);
      const linhas = quebrar(cabecalhosParaFora(r.rawHeaders, { porta: app.porta })).map(([n, v]) => `${n}: ${v}`);
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ${r.headers.upgrade ?? 'websocket'}\r\n${linhas.map((l) => `${l}\r\n`).join('')}\r\n`);
      if (resto.length) socket.write(resto);
      if (cabeca.length) doApp.write(cabeca);
      doApp.on('error', () => doApp.destroy());
      // Um lado que fecha leva o outro, depois do que já estava a caminho. Sem isto o app ficaria com a conexão de uma aba fechada.
      for (const [de, para] of [[doApp, socket], [socket, doApp]]) for (const quando of ['end', 'close']) de.on(quando, () => para.destroySoon());
      // A sessão do dono acabou com a aba aberta: a próxima mensagem dela já não passa, e a do app cai na conferência seguinte.
      emCurso.set(pedido, () => socket.destroy());
      socket.on('data', () => { if (entrada(pedido)) tocar(app.id); else socket.destroy(); });
      socket.pipe(doApp); doApp.pipe(socket);
    });
    socket.on('close', () => { emCurso.delete(pedido); p.destroy(); });
    p.end();
  });
  servidor.on('clientError', (e, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); });

  return {
    /** Escuta. Nunca rejeita: com a porta ocupada o painel sobe igual, e o botão diz (`falta`). */
    escutar: (qual, host = '127.0.0.1') => new Promise((ok) => {
      if (servidor.listening) return ok(true);
      const falhou = (e) => { servidor.off('listening', abriu); estado = 'ocupada'; porta = qual; console.error(`Painel: a porta dos apps (${qual}) não abriu: ${e?.code ?? e?.message}. O "Abrir o app" fica sem funcionar até ela liberar.`); ok(false); };
      const abriu = () => { servidor.off('error', falhou); servidor.on('error', (e) => console.error(`Painel: erro na porta dos apps: ${e?.message ?? e}`)); estado = 'aberta'; porta = servidor.address().port; ok(true); };
      servidor.once('error', falhou); servidor.once('listening', abriu);
      servidor.listen(qual, host);
    }),
    porta: () => porta,
    /**
     * De onde este navegador alcança o app: { origem, nome }, ou { falta: 'dominio' | 'porta' }. `local`: o painel foi aberto pelo nome deste
     * computador. O app vai sempre no outro nome de loopback, para os cookies não se misturarem. `nome`: o Host que o app vai receber
     * (cabecalhosParaOApp); null, o de dentro.
     */
    onde({ host, local }) {
      if (estado !== 'aberta') return { falta: 'porta', porta };
      if (!local) return dominio && dominio !== dominioDoPainel ? { origem: `https://${dominio}`, nome: null } : { falta: 'dominio' };
      const nome = `${/^localhost(?::|$)/i.test(host) ? '127.0.0.1' : 'localhost'}:${portaDeFora ?? porta}`;
      return { origem: `http://${nome}`, nome };
    },
    /** O endereço que abre o app: o bilhete vai depois do #, que o navegador não manda a servidor nenhum. `vale()`: a sessão que o pediu. */
    endereco({ origem }, vale = () => true) {
      const app = alvo(); if (!app) return null;
      for (const [k, b] of bilhetes) if (b.validade <= agora() || b.app !== app.id) bilhetes.delete(k);
      if (bilhetes.size >= MAX_BILHETES) bilhetes.delete(bilhetes.keys().next().value);
      const b = sortear(); bilhetes.set(sha(b), { app: app.id, validade: agora() + BILHETE_MS, vale });
      return `${origem}${ENTRAR}#${b}`;
    },
    /** A abertura acabou: ninguém mais entra com o que era dela, e o que estava em curso cai. */
    esquecer(id) {
      for (const m of [bilhetes, entradas]) for (const [k, x] of m) if (x.app === id) m.delete(k);
      for (const s of [...(abertos.get(id) ?? [])]) s.destroy();
    },
    fechar: () => new Promise((ok) => { clearInterval(conferindo); if (!servidor.listening) return ok(); servidor.close(() => ok()); servidor.closeAllConnections(); for (const l of abertos.values()) for (const s of [...l]) s.destroy(); }),
  };
}
