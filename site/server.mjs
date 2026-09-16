// BFF minimo do painel do gustavo-brain.
// Serve site/app e proxia o chat pro Gateway do OpenClaw, mantendo o token no servidor.
// Zero dependencia. Node >= 18 (fetch global). Rode: node site/server.mjs
//
// Env:
//   PORT                    porta do painel            (default 8787)
//   OPENCLAW_URL            base do Gateway             (default http://127.0.0.1:18789)
//   OPENCLAW_TOKEN          bearer token (operator)     (obrigatorio pra conversar)
//   OPENCLAW_SESSION_KEY    sessao unica web+whatsapp   (default agent:main:main)
//   OPENCLAW_MODEL          modelo                      (default openclaw/default)
//
// O Gateway precisa do endpoint OpenAI-compativel ligado:
//   openclaw config set gateway.http.endpoints.chatCompletions.enabled true

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), 'app');
const PORT = process.env.PORT || 8787;
const GATEWAY = process.env.OPENCLAW_URL || 'http://127.0.0.1:18789';
const TOKEN = process.env.OPENCLAW_TOKEN || '';
const SESSION = process.env.OPENCLAW_SESSION_KEY || 'agent:main:main';
const MODEL = process.env.OPENCLAW_MODEL || 'openclaw/default';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8',
};

const sendJSON = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
};

async function chat(req, res) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  let message = '';
  try { message = String(JSON.parse(raw || '{}').message || '').trim(); } catch { /* vazio */ }
  if (!message) return sendJSON(res, 400, { error: 'mensagem vazia' });
  if (!TOKEN) return sendJSON(res, 503, { error: 'OPENCLAW_TOKEN nao definido no servidor' });
  try {
    const r = await fetch(GATEWAY + '/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + TOKEN,
        'x-openclaw-session-key': SESSION,
      },
      body: JSON.stringify({ model: MODEL, stream: false, messages: [{ role: 'user', content: message }] }),
    });
    if (!r.ok) return sendJSON(res, 502, { error: 'gateway ' + r.status + ': ' + (await r.text()).slice(0, 300) });
    const data = await r.json();
    const reply = data?.choices?.[0]?.message?.content || '';
    return sendJSON(res, 200, { reply });
  } catch (e) {
    return sendJSON(res, 502, { error: 'nao alcancei o gateway em ' + GATEWAY + ' (' + (e?.message || e) + ')' });
  }
}

async function serveStatic(pathname, res) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = normalize(join(APP, decodeURIComponent(rel)));
  if (!file.startsWith(APP)) { res.writeHead(403); return res.end('403'); }
  try {
    const buf = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404);
    res.end('404');
  }
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && pathname === '/api/chat') return chat(req, res);
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJSON(res, 200, { gateway: GATEWAY, token: Boolean(TOKEN), sessionKey: SESSION, model: MODEL });
  }
  if (req.method === 'GET') return serveStatic(pathname, res);
  res.writeHead(405);
  res.end('405');
}).listen(PORT, '127.0.0.1', () => {
  console.log('painel  http://127.0.0.1:' + PORT);
  console.log('gateway ' + GATEWAY + ' · sessao ' + SESSION + ' · token ' + (TOKEN ? 'ok' : 'AUSENTE'));
});
