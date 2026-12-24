// O Worker neste computador, sem a Cloudflare: para testar e para ver as páginas. `node entrar/local.mjs <cliente> [porta]`.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarEntrar } from './entrar.mjs';
import { ARQUIVOS, DO_PAINEL } from './montar.mjs';

const TIPOS = { css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', ttf: 'font/ttf', txt: 'text/plain' };

// `opcoes`: as de criarEntrar. `servidor`: para subir com https nos testes.
export function servirEntrar({ servidor = createServer, esquema = 'http', ...opcoes }) {
  const atender = criarEntrar(opcoes);
  return servidor(async (pedido, resposta) => {
    const arquivo = ARQUIVOS.find((a) => `/${a}` === pedido.url);
    if (arquivo && pedido.method === 'GET') return resposta.writeHead(200, { 'Content-Type': TIPOS[arquivo.split('.').pop()] }).end(await readFile(join(DO_PAINEL, arquivo)));
    const partes = []; for await (const p of pedido) partes.push(p);
    const r = await atender(new Request(`${esquema}://${pedido.headers.host}${pedido.url}`, { method: pedido.method, headers: Object.entries(pedido.headers).filter(([n]) => !n.startsWith(':')), ...(partes.length && { body: Buffer.concat(partes) }) }));
    resposta.writeHead(r.status, Object.fromEntries(r.headers)).end(Buffer.from(await r.arrayBuffer()));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cliente, porta = 8788] = process.argv.slice(2);
  servirEntrar({ cliente }).listen(Number(porta), '127.0.0.1', () => console.log(`http://127.0.0.1:${porta}/google`));
}
