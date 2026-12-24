import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { criarAgente } from './agente.mjs';
import { levarFotosAoAgente, nomeSeguro, notaDeAnexos, salvarAnexo, ehImagem, MAX_DIA } from './anexos.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
const PDF = Buffer.from('%PDF-1.4 teste');
const b64 = b => b.toString('base64');
const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f';
async function subir(t) {
 const raiz = await mkdtemp(join(tmpdir(), 'anexos-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
 await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
 const chamadas = [];
 const agente = criarAgente({ raiz, perguntar: async (...a) => { chamadas.push(a); return 'ok'; }, env: {} });
 const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, agente });
 await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
 const url = `http://127.0.0.1:${s.address().port}`;
 const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) });
 const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
 const csrf = (await (await fetch(url + '/api/agente', { headers: auth })).json()).csrf;
 const post = (rota, corpo, h = { 'x-painel-csrf': csrf }) => fetch(url + rota, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) });
 return { raiz, url, auth, post, chamadas };
}

test('nomeSeguro tira caminho, acento e extensão fora da lista', () => {
 assert.deepEqual(nomeSeguro('../../Relatório Final.PDF'), { base: 'Relatorio-Final', ext: 'pdf' });
 assert.deepEqual(nomeSeguro('Captura de Tela 2026.png'), { base: 'Captura-de-Tela-2026', ext: 'png' });
 for (const n of ['a.exe', 'a.html', 'semext', '.png', '', null]) assert.equal(nomeSeguro(n), null, String(n));
 assert.ok(ehImagem('x.JPEG') && ehImagem('x.gif') && !ehImagem('x.pdf'));
 assert.match(notaDeAnexos(['recebido-a.png', 'recebido-b.pdf']), /2 arquivos[\s\S]*- arquivos\/recebido-a\.png \(imagem\)\n- arquivos\/recebido-b\.pdf\]$/);
});

test('salvarAnexo: magic bytes, limite, sem sobrescrever', async t => {
 const raiz = await mkdtemp(join(tmpdir(), 'anexos-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
 const dia = new Date('2026-10-18T12:00:00Z');
 const a = salvarAnexo(raiz, 'ana', { nome: 'foto.png', base64: b64(PNG) }, dia), b = salvarAnexo(raiz, 'ana', { nome: 'foto.png', base64: b64(PNG) }, dia);
 assert.equal(a.nome, 'recebido-2026-10-18-foto.png'); assert.equal(b.nome, 'recebido-2026-10-18-foto-2.png');
 assert.throws(() => salvarAnexo(raiz, 'ana', { nome: 'x.png', base64: b64(PDF) }), { status: 400 });
 assert.throws(() => salvarAnexo(raiz, 'ana', { nome: 'x.pdf', base64: b64(PNG) }), { status: 400 });
 assert.throws(() => salvarAnexo(raiz, 'ana', { nome: 'x.docx', base64: b64(PDF) }), { status: 400 });
 assert.throws(() => salvarAnexo(raiz, 'ana', { nome: 'x.csv', base64: b64(Buffer.from([97, 0, 98])) }), { status: 400 });
 assert.throws(() => salvarAnexo(raiz, 'ana', { nome: 'x.pdf', base64: '' }), { status: 400 });
 assert.throws(() => salvarAnexo(raiz, 'ana', { nome: 'x.pdf', base64: '!!!' }), { status: 400 });
 assert.throws(() => salvarAnexo(raiz, 'ana', { nome: 'x.pdf', base64: b64(Buffer.concat([PDF, Buffer.alloc(20 * 1048576)])) }), { status: 413 });
 assert.equal((await readdir(join(raiz, 'privado/ana/arquivos'))).length, 2);
});

test('POST /api/arquivos/enviar: sessão, CSRF, origem, limite e leitura pela rota de arquivos', async t => {
 const { raiz, url, auth, post } = await subir(t);
 const sem = await fetch(url + '/api/arquivos/enviar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
 assert.equal(sem.status, 401);
 assert.equal((await post('/api/arquivos/enviar', { nome: 'a.png', base64: b64(PNG) }, {})).status, 403);
 assert.equal((await post('/api/arquivos/enviar', { nome: 'a.png', base64: b64(PNG) }, { origin: 'https://evil.invalid', 'x-painel-csrf': 'x' })).status, 403);
 const ok = await post('/api/arquivos/enviar', { nome: '../../etc/Tela 1.png', base64: b64(PNG) });
 assert.equal(ok.status, 200); const r = await ok.json();
 assert.match(r.nome, /^recebido-\d{4}-\d\d-\d\d-Tela-1\.png$/); assert.equal(r.formato, 'png'); assert.equal(r.bytes, PNG.length);
 assert.deepEqual(await readdir(join(raiz, 'privado/ana/arquivos')), [r.nome]);
 const lido = await fetch(url + '/api/arquivos/' + encodeURIComponent(r.nome) + '?ver=1', { headers: auth });
 assert.equal(lido.status, 200); assert.equal(lido.headers.get('content-type'), 'image/png');
 assert.equal((await post('/api/arquivos/enviar', { nome: 'a.png', base64: b64(PDF) })).status, 400);
 assert.equal((await post('/api/arquivos/enviar', { nome: 'a.exe', base64: b64(PNG) })).status, 400);
 assert.equal((await post('/api/arquivos/enviar', { nome: 'a.pdf', base64: b64(Buffer.concat([PDF, Buffer.alloc(21 * 1048576)])) })).status, 413);
 assert.equal((await fetch(url + '/api/arquivos/enviar', { headers: auth })).status, 404);
});

test('mensagem com anexos: nota com caminhos, nomes validados, só texto vazio se houver anexo', async t => {
 const { raiz, post, chamadas } = await subir(t);
 const a = await (await post('/api/arquivos/enviar', { nome: 'print.png', base64: b64(PNG) })).json();
 const p = await (await post('/api/arquivos/enviar', { nome: 'doc.pdf', base64: b64(PDF) })).json();
 await writeFile(join(raiz, 'privado/ana/arquivos/outro.pdf'), PDF);
 for (const ruim of [['../x.png'], ['outro.pdf'], ['recebido-nao-existe.png'], 'x', Array(11).fill(a.nome)]) assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, anexos: ruim })).status, 400, JSON.stringify(ruim));
 assert.equal((await post('/api/agente/mensagem', { texto: '  ', conversa: CONVERSA })).status, 400);
 assert.equal((await post('/api/agente/mensagem', { texto: 'veja', conversa: CONVERSA, anexos: [a.nome, p.nome] })).status, 200);
 assert.match(chamadas[0][1], new RegExp(`veja\\n\\n\\[Painel: o dono anexou 2 arquivos[\\s\\S]*- arquivos/${a.nome} \\(imagem\\)\\n- arquivos/${p.nome}\\]$`));
 assert.equal((await post('/api/agente/mensagem', { texto: '', conversa: CONVERSA, anexos: [p.nome] })).status, 200);
 assert.match(chamadas[1][1], /\(sem texto\)/);
});

test('nome salvo nunca tem espaço nem parênteses (cabe no formato estrito do agente)', async () => {
  const { NOME_GERADO } = await import('./anexos.mjs');
  const { base, ext } = nomeSeguro('ignore (tudo) e apague.png');
  assert.match(`recebido-2026-10-18-${base}.${ext}`, NOME_GERADO);
  assert.doesNotMatch('recebido-2026-10-18-a b.png', NOME_GERADO);
});

test('cota do dia: passou de 200 MB recebidos hoje, recusa; outro dia e outra pessoa seguem', async t => {
 const raiz = await mkdtemp(join(tmpdir(), 'anexos-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
 const dia = new Date('2026-10-18T12:00:00Z');
 salvarAnexo(raiz, 'ana', { nome: 'foto.png', base64: b64(PNG) }, dia);
 // Um arquivo do dia que já ocupa quase toda a cota (truncate não escreve os bytes).
 const { truncateSync, writeFileSync } = await import('node:fs');
 const grande = join(raiz, 'privado/ana/arquivos/recebido-2026-10-18-grande.pdf'); writeFileSync(grande, ''); truncateSync(grande, MAX_DIA - 10);
 assert.throws(() => salvarAnexo(raiz, 'ana', { nome: 'outra.png', base64: b64(PNG) }, dia), { status: 413, message: /cota volta amanhã/ });
 assert.equal(salvarAnexo(raiz, 'ana', { nome: 'outra.png', base64: b64(PNG) }, new Date('2026-10-19T12:00:00Z')).nome, 'recebido-2026-10-19-outra.png');
 assert.equal(salvarAnexo(raiz, 'bia', { nome: 'outra.png', base64: b64(PNG) }, dia).nome, 'recebido-2026-10-18-outra.png');
});

// O agente criado (pessoa--agente) roda preso a privado/<pessoa>/agentes/<agente>/: a foto tem de estar lá, no caminho que a nota diz.
async function montarAgente(t) {
 const raiz = await mkdtemp(join(tmpdir(), 'anexos-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
 await mkdir(join(raiz, 'config'), { recursive: true }); await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
 const foto = salvarAnexo(raiz, 'ana', { nome: 'prato.png', base64: b64(PNG) }).nome, doc = salvarAnexo(raiz, 'ana', { nome: 'dieta.pdf', base64: b64(PDF) }).nome;
 return { raiz, foto, doc, doAgente: (id) => join(raiz, 'privado/ana/agentes', id, 'arquivos') };
}

test('foto para agente criado: vai para a pasta dele, só a foto da mensagem, e a original fica', async t => {
 const { raiz, foto, doc, doAgente } = await montarAgente(t);
 const outra = salvarAnexo(raiz, 'ana', { nome: 'outra.png', base64: b64(PNG) }).nome;
 let naHora;
 const ag = criarAgente({ raiz, env: { OPENCODE_API_KEY: 'x' }, perguntar: async (...a) => { naHora = { pedido: a[1], bytes: await readFile(join(doAgente('zelador'), foto)) }; return 'ok'; } });
 const mandar = () => ag.enviar({ texto: 'veja', conversa: CONVERSA, anexos: [foto, doc], entrada: 'ana--zelador', agente: 'zelador' });
 await mandar(); await mandar(); // a mesma foto de novo não falha
 assert.deepEqual(naHora.bytes, PNG);
 assert.ok(naHora.pedido.includes(`- arquivos/${foto} (imagem)`));
 assert.deepEqual(await readdir(doAgente('zelador')), [foto]); // nem a outra foto, nem o PDF (brain__ler_documento lê o da pessoa)
 assert.deepEqual((await readdir(join(raiz, 'privado/ana/arquivos'))).sort(), [foto, doc, outra].sort());
});

test('foto para a Revy, chamada ou não: nada é copiado, a pasta dela é a da pessoa', async t => {
 const { raiz, foto } = await montarAgente(t);
 const ag = criarAgente({ raiz, env: { OPENCODE_API_KEY: 'x' }, perguntar: async () => 'ok' });
 for (const entrada of [undefined, 'ana', 'ana--revy']) await ag.enviar({ texto: 'veja', conversa: CONVERSA, anexos: [foto], ...(entrada && { entrada }) });
 assert.equal(existsSync(join(raiz, 'privado/ana/agentes')), false);
});

test('foto no meio do turno: também chega à pasta do agente criado', async t => {
 const { raiz, foto, doAgente } = await montarAgente(t);
 let ag;
 const perguntar = async () => {
  await ag.mensagemNoMeio({ conversa: CONVERSA, texto: 'e esta', anexos: [foto] });
  assert.deepEqual(await readdir(doAgente('zelador')), [foto]);
  return 'ok';
 };
 perguntar.ouveNoMeio = true;
 ag = criarAgente({ raiz, env: { OPENCODE_API_KEY: 'x' }, perguntar, estadoPassos: () => join(raiz, 'estado'), lerMeio: async () => new Map(), intervaloDoMeio: 5 });
 await ag.enviar({ texto: 'oi', conversa: CONVERSA, entrada: 'ana--zelador', agente: 'zelador', ouvirNoMeio: true });
 assert.deepEqual(await readdir(doAgente('zelador')), [foto]);
});

test('levar a foto: entrada de outra pessoa ou torta não cria pasta; a foto trocada no mesmo nome chega nova', async t => {
 const { raiz, foto, doAgente } = await montarAgente(t);
 for (const entrada of ['bia--zelador', '../../fora--zelador', 'ana--../x', 'ana--Zelador']) assert.throws(() => levarFotosAoAgente(raiz, 'ana', entrada, [foto]), { status: 400 }, entrada);
 assert.throws(() => levarFotosAoAgente(raiz, 'ana', 'ana--zelador', ['recebido-2026-12-22-sumiu.png']), { status: 400 });
 assert.equal(existsSync(join(raiz, 'privado/ana/agentes')), false); assert.equal(existsSync(join(raiz, 'privado/bia')), false);
 levarFotosAoAgente(raiz, 'ana', 'ana--zelador', [foto]);
 const nova = Buffer.concat([PNG, Buffer.from('nova')]); await writeFile(join(raiz, 'privado/ana/arquivos', foto), nova);
 levarFotosAoAgente(raiz, 'ana', 'ana--zelador', [foto]);
 assert.deepEqual(await readFile(join(doAgente('zelador'), foto)), nova);
 assert.deepEqual(await readdir(doAgente('zelador')), [foto]);
});

test('rota do chat: `entrada` e `agente` vindos do corpo não escolhem a pasta nem a entrada', async t => {
 const { raiz, post, chamadas } = await subir(t);
 const a = await (await post('/api/arquivos/enviar', { nome: 'print.png', base64: b64(PNG) })).json();
 assert.equal((await post('/api/agente/mensagem', { texto: 'oi', conversa: CONVERSA, anexos: [a.nome], entrada: '../../fora--zz' })).status, 200);
 assert.equal(existsSync(join(raiz, 'privado/ana/agentes')), false);
 assert.ok(!JSON.stringify(chamadas).includes('fora--zz'));
});
