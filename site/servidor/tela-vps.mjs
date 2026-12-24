import net from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { statusNaCloudflare } from './status-na-cloudflare.mjs';

// Proxy da tela da VPS: repassa o noVNC (HTTP) e o WebSocket para o websockify local.
// Só valida caminho e repassa; auth e Origin ficam no server.mjs.
// `sandbox`: o painel só importa os módulos daqui (vps.js). Uma página aberta direto não pode rodar na origem dele: com a tela
// desligada, quem atende nesta porta pode ser outro programa.
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'self'; sandbox";
// Credenciais do painel não vão para o websockify.
const SEM_REPASSE = new Set(['cookie', 'authorization', 'origin']);
const PERMITIDO = /^[A-Za-z0-9._/-]+$/;

function responder(resposta, status, texto) {
  resposta.writeHead(statusNaCloudflare(resposta.req, status), { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Security-Policy': CSP });
  resposta.end(texto);
}

// A senha do VNC, sorteada pelo novnc.sh a cada subida. Sem arquivo (a tela subiu antes desta versão), null: ela não pede senha.
export function senhaDaTela(raiz) {
  try { return readFileSync(join(raiz, 'estado', 'conexoes', 'tela-senha'), 'utf8').trim() || null; } catch { return null; }
}

export function criarTela({ host = '127.0.0.1', porta = 6080, conectar = net.connect, buscar = fetch } = {}) {
  return {
    async http(pedido, resposta, caminho) {
      if (pedido.method !== 'GET' && pedido.method !== 'HEAD') return responder(resposta, 405, 'Método não permitido.');
      let resto;
      try { resto = decodeURIComponent(String(caminho).split(/[?#]/)[0].slice('/tela/'.length)); } catch { return responder(resposta, 400, 'Caminho inválido.'); }
      if (!String(caminho).startsWith('/tela/') || !PERMITIDO.test(resto) || resto.includes('..') || resto.includes('//')) return responder(resposta, 400, 'Caminho inválido.');
      try {
        const r = await buscar(`http://${host}:${porta}/${resto}`, { method: pedido.method, redirect: 'manual', signal: AbortSignal.timeout(10000) });
        if (r.status >= 300 && r.status < 400) return responder(resposta, 502, 'A tela da VPS não respondeu.');
        const corpo = Buffer.from(await r.arrayBuffer());
        const cab = { 'Content-Security-Policy': CSP, 'Content-Length': corpo.length };
        const tipo = r.headers.get('content-type');
        if (tipo) cab['Content-Type'] = tipo;
        resposta.writeHead(r.status, cab);
        resposta.end(pedido.method === 'HEAD' ? undefined : corpo);
      } catch {
        if (!resposta.headersSent) responder(resposta, 502, 'A tela da VPS não respondeu.');
        else resposta.destroy();
      }
    },

    upgrade(pedido, socket, cabeca) {
      const caminho = String(pedido.url || '').split('?')[0];
      if (caminho !== '/tela/websockify') { socket.destroy(); return; }
      const alvo = conectar(porta, host);
      const encerrar = () => { socket.destroy(); alvo.destroy(); };
      alvo.on('error', encerrar); socket.on('error', encerrar);
      alvo.on('close', encerrar); socket.on('close', encerrar);
      alvo.on('end', encerrar); socket.on('end', encerrar); // meia-conexão não serve para WebSocket
      alvo.on('connect', () => {
        const linhas = ['GET /websockify HTTP/1.1'];
        for (let i = 0; i < pedido.rawHeaders.length; i += 2) {
          const nome = pedido.rawHeaders[i];
          if (SEM_REPASSE.has(nome.toLowerCase())) continue;
          linhas.push(`${nome}: ${nome.toLowerCase() === 'host' ? `${host}:${porta}` : pedido.rawHeaders[i + 1]}`);
        }
        alvo.write(linhas.join('\r\n') + '\r\n\r\n');
        if (cabeca?.length) alvo.write(cabeca);
        socket.pipe(alvo).pipe(socket);
      });
    },

    async disponivel() {
      try {
        const r = await buscar(`http://${host}:${porta}/vnc.html`, { signal: AbortSignal.timeout(1000) });
        await r.arrayBuffer();
        return r.status === 200;
      } catch { return false; }
    },
  };
}
