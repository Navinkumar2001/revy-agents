import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { relativo } from '../../ops/comum/caminhos.mjs';

const buscar = async () => ({ json: async () => ({ ready: true, failing: [] }) });

async function montar(t, prospeccao) {
  const raiz = await mkdtemp(join(tmpdir(), 'zap-srv-'));
  t.after(() => rm(raiz, { recursive: true, force: true }));
  await mkdir(join(raiz, 'config'), { recursive: true });
  await mkdir(join(raiz, 'estado'), { recursive: true });
  const gravar = (p, v) => writeFile(join(raiz, p), JSON.stringify(v));
  await gravar(relativo.pessoas, { ana: { dono: true } });
  const { definirSenha } = await import('../../ops/pessoas/senha.mjs');
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const { criarServidor } = await import('./server.mjs');
  const s = criarServidor({ raiz, agora: () => Date.now(), buscar, prospeccao });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = entrada.headers.get('set-cookie').split(';')[0];
  return { gravar, url, cookie };
}

const falsa = (estado, qr = null) => ({ estado: async () => estado, qr: async () => qr });

test('sem sessão: 401 nas duas rotas', async t => {
  const { url } = await montar(t, falsa({ whatsapp: 'conectado' }));
  assert.equal((await fetch(url + '/api/whatsapp/estado')).status, 401);
  assert.equal((await fetch(url + '/api/whatsapp/qr')).status, 401);
});

test('colaborador: 403 nas duas rotas, sem chamar o cliente', async t => {
  let chamadas = 0;
  const { gravar, url, cookie } = await montar(t, { estado: async () => { chamadas++; return {}; }, qr: async () => { chamadas++; return 'x'; } });
  await gravar(relativo.pessoas, { ana: {} });
  for (const rota of ['estado', 'qr']) {
    const r = await fetch(`${url}/api/whatsapp/${rota}`, { headers: { cookie } });
    assert.equal(r.status, 403);
    assert.match((await r.json()).erro, /dono/);
  }
  assert.equal(chamadas, 0);
});

test('dono: o estado do cliente passa como veio, sem cache', async t => {
  const estado = { whatsapp: 'conectado', pedido: { atual: null, ultimo: { id: 1, texto: 'achar dentistas', situacao: 'ok', resumo: '12 achados' } } };
  const { url, cookie } = await montar(t, falsa(estado));
  const r = await fetch(url + '/api/whatsapp/estado', { headers: { cookie } });
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), estado);
});

test('dono: cliente fora vira 200 com whatsapp fora', async t => {
  const { url, cookie } = await montar(t, falsa({ whatsapp: 'fora' }));
  const r = await fetch(url + '/api/whatsapp/estado', { headers: { cookie } });
  assert.equal(r.status, 200); assert.equal((await r.json()).whatsapp, 'fora');
});

test('dono: qr presente vira SVG; qr nulo vira 404', async t => {
  const com = await montar(t, falsa({ whatsapp: 'qr' }, '2@abc,def,ghi'));
  const r = await fetch(com.url + '/api/whatsapp/qr', { headers: { cookie: com.cookie } });
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^image\/svg\+xml/); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match(await r.text(), /<svg/);
  const sem = await montar(t, falsa({ whatsapp: 'carregando' }, null));
  const n = await fetch(sem.url + '/api/whatsapp/qr', { headers: { cookie: sem.cookie } });
  assert.equal(n.status, 404);
});

test('falha dentro da rota não vaza stack nem 500 com detalhe', async t => {
  const { url, cookie } = await montar(t, { estado: async () => { throw new Error('segredo-interno'); }, qr: async () => { throw new Error('segredo-interno'); } });
  for (const rota of ['estado', 'qr']) {
    const r = await fetch(`${url}/api/whatsapp/${rota}`, { headers: { cookie } });
    assert.ok(!(await r.text()).includes('segredo-interno'));
  }
});

// O item Prospecção saiu do menu (o número se liga no Configurar do agente); a página fica para os links antigos.
test('o menu não tem o item da Prospecção; a página /whatsapp continua aberta para o dono', async t => {
  const { gravar, url, cookie } = await montar(t, falsa({ whatsapp: 'conectado' }));
  const dono = await (await fetch(url + '/projetos', { headers: { cookie } })).text();
  assert.ok(!dono.includes('href="/whatsapp"'));
  assert.match(dono, /<a href="\/vps" data-s="tela">/);
  const pg = await fetch(url + '/whatsapp', { headers: { cookie } });
  assert.equal(pg.status, 200);
  const html = await pg.text();
  // A página tem o nome que o item tinha: Prospecção, não "WhatsApp" (que é o canal da Revy).
  assert.match(html, /<title>Prospecção · Revy<\/title>/); assert.match(html, /<h1>Prospecção<\/h1>/);
  await gravar(relativo.pessoas, { ana: {} });
  const colab = await (await fetch(url + '/projetos', { headers: { cookie } })).text();
  assert.ok(!colab.includes('href="/whatsapp"')); assert.ok(!colab.includes('href="/vps"'));
});

test('ponta a ponta: /status 200 e /pedido 401 no serviço viram token-invalido na página, sem QR', async t => {
  const { createServer } = await import('node:http');
  const { criarProspeccao } = await import('../../ops/conexoes/prospeccao.mjs');
  const servico = createServer((req, res) => {
    const pedido = req.url === '/pedido';
    res.writeHead(pedido ? 401 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(pedido ? { erro: 'token-invalido' } : { whatsapp: 'qr', painel: 'ligado' }));
  });
  await new Promise(r => servico.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => servico.close(r)));
  const prospeccao = criarProspeccao({ env: { PROSPECCAO_TOKEN: 'token-ficticio', PROSPECCAO_PORTA: String(servico.address().port) } });
  const { url, cookie } = await montar(t, prospeccao);
  const r = await fetch(url + '/api/whatsapp/estado', { headers: { cookie } });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { whatsapp: 'fora', erro: 'token-invalido' });
});

// A página vai para qualquer cliente: sem o nome de um, sem plano de projeto escrito na tela e sem termo de servidor
// para o dono. O que só quem instalou usa (variável, comando) fica dentro de "Detalhes".
test('página da prospecção: genérica, sem nome de cliente nem roadmap; o detalhe técnico fica em "Detalhes"', async t => {
  const { url, cookie } = await montar(t, falsa({ whatsapp: 'conectado' }));
  const html = await (await fetch(url + '/whatsapp', { headers: { cookie } })).text();
  const js = await (await fetch(url + '/whatsapp.js', { headers: { cookie } })).text();
  const cliente = new RegExp(['cheru', 'bini'].join(''), 'i'); // o nome do primeiro cliente, montado para não aparecer inteiro aqui
  const tela = html.replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '');
  const textos = [...js.matchAll(/'([^'\n]*)'/g)].map((m) => m[1]).join('\n');
  for (const [nome, fonte] of [['html', tela], ['js', textos]]) {
    assert.doesNotMatch(fonte, cliente, `${nome}: sem nome de cliente`);
    assert.doesNotMatch(fonte, /DeepSeek|projeto 2/, `${nome}: sem roadmap`);
  }
  assert.doesNotMatch(tela, /\bVPS\b/, 'sem VPS na tela');
  assert.match(html, /<details id="zap-detalhes"[^>]*hidden[^>]*>\s*<summary>Detalhes<\/summary>\s*<p id="zap-dica"/, 'a dica técnica dentro de Detalhes');
  // Mensagens para o dono: sem token, .env, VPS nem gateway fora do Detalhes.
  const doDono = [...js.matchAll(/(?:msg\.textContent|estadoDaPilula\()\s*=?\s*'([^']*)'/g)].map((m) => m[1]);
  assert.ok(doDono.length >= 5, 'achou as frases da tela');
  for (const f of doDono) assert.doesNotMatch(f, /token|\.env|VPS|gateway/i, f);
});
