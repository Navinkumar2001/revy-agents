import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { versaoDaRotina } from '../../ops/aprovacao/rotinas.mjs';
import { arquivoCrons, arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64)]);
async function fixture(t) {
 const raiz = await mkdtemp(join(tmpdir(), 'projetos-')); t.after(() => rm(raiz, { recursive: true, force: true }));
 await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await mkdir(join(raiz, 'Projects'));
 await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: {}, caio: {} }));
 await writeFile(join(raiz, 'Projects/_indice.md'), '# Projetos\n\n## Ativos\n\n## Encerrados\n');
 return raiz;
}
async function subir(t, raiz, statusSync = ['ok'], extra = {}) {
 const sync = [];
 const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, sincronizar: a => { sync.push(a); return { status: statusSync.length > 1 ? statusSync.shift() : statusSync[0] }; }, pausaSync: 0, ...extra });
 await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
 const url = `http://127.0.0.1:${s.address().port}`;
 const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) });
 const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
 const csrf = (await (await fetch(url + '/api/projetos', { headers: auth })).json()).csrf;
 const post = (rota, corpo, h = { 'x-painel-csrf': csrf }) => fetch(url + rota, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) });
 return { url, auth, csrf, post, sync };
}
const DADOS = { nome: 'Obra Alfa', descricao: 'Reforma', icone: 'A', cor: '#112233', obra: null, colaboradores: ['bia'], instrucoes: 'Regras.' };

test('rotas de projetos exigem sessão, CSRF e origem', async t => {
 const { url, post } = await subir(t, await fixture(t));
 assert.equal((await fetch(url + '/api/projetos')).status, 401);
 for (const r of ['criar', 'salvar', 'remover', 'arquivo', 'remover-arquivo', 'remover-rotina']) {
  assert.equal((await post('/api/projetos/' + r, {}, {})).status, 403, r);
  assert.equal((await post('/api/projetos/' + r, {}, { 'x-painel-csrf': 'errado', origin: 'http://outro.com' })).status, 403, r);
 }
});

test('lista, cria, lê, salva e arquiva com commit', async t => {
 const raiz = await fixture(t); const { url, auth, post, sync } = await subir(t, raiz);
 const criado = await (await post('/api/projetos/criar', DADOS)).json();
 assert.equal(criado.slug, 'obra-alfa'); assert.equal(criado.commit, 'ok'); assert.equal(criado.mexidos, undefined);
 assert.deepEqual(sync[0], { raiz, apenas: ['Projects/obra-alfa/', 'Projects/obra-alfa/_indice.md', 'Projects/obra-alfa/arquivos/_indice.md', 'Projects/_indice.md'] });
 const lista = await (await fetch(url + '/api/projetos', { headers: auth })).json();
 assert.deepEqual(lista.pessoas, ['bia', 'caio']); assert.equal(lista.projetos[0].slug, 'obra-alfa'); assert.equal(lista.projetos[0].arquivos, 0);
 const um = await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json();
 assert.equal(um.instrucoes, 'Regras.'); assert.ok(um.csrf);
 assert.equal((await fetch(url + '/api/projetos/nao-existe', { headers: auth })).status, 404);
 const salvo = await post('/api/projetos/salvar', { slug: 'obra-alfa', descricao: 'Nova', instrucoes: 'Outra.' });
 assert.equal(salvo.status, 200);
 assert.equal((await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json()).descricao, 'Nova');
 assert.equal((await post('/api/projetos/salvar', { slug: 'nada-aqui', descricao: 'x' })).status, 404);
 assert.equal((await post('/api/projetos/criar', { ...DADOS, cor: 'vermelho' })).status, 400);
 const rem = await (await post('/api/projetos/remover', { slug: 'obra-alfa' })).json();
 assert.equal(rem.commit, 'ok');
 assert.deepEqual(sync.at(-1).apenas, ['Projects/obra-alfa/', 'Archives/projetos/obra-alfa/', 'Projects/_indice.md']);
 await access(join(raiz, 'Archives/projetos/obra-alfa/projeto.json'));
});

test('arquivos de conhecimento: envio, download, inline e remoção', async t => {
 const raiz = await fixture(t); const { url, auth, post, sync } = await subir(t, raiz);
 await post('/api/projetos/criar', DADOS);
 const env = await post('/api/projetos/arquivo', { slug: 'obra-alfa', nome: 'foto.png', base64: PNG.toString('base64') });
 assert.equal(env.status, 200); assert.equal((await env.json()).commit, 'ok');
 assert.deepEqual(sync.at(-1).apenas, ['Projects/obra-alfa/arquivos/', 'Projects/obra-alfa/arquivos/_indice.md']);
 assert.equal((await post('/api/projetos/arquivo', { slug: 'obra-alfa', nome: 'foto.png', base64: PNG.toString('base64') })).status, 409);
 assert.equal((await post('/api/projetos/arquivo', { slug: 'obra-alfa', nome: 'x.exe', base64: 'AAAA' })).status, 400);
 const baixa = await fetch(url + '/api/projetos/obra-alfa/arquivo/foto.png', { headers: auth });
 assert.equal(baixa.status, 200); assert.match(baixa.headers.get('content-disposition'), /^attachment/);
 assert.deepEqual(Buffer.from(await baixa.arrayBuffer()), PNG);
 const aberta = await fetch(url + '/api/projetos/obra-alfa/arquivo/foto.png?ver=1', { headers: auth });
 assert.match(aberta.headers.get('content-disposition'), /^inline/);
 await writeFile(join(raiz, 'Projects/obra-alfa/arquivos/nota.md'), '# oi');
 const md = await fetch(url + '/api/projetos/obra-alfa/arquivo/nota.md?ver=1', { headers: auth });
 assert.match(md.headers.get('content-disposition'), /^attachment/);
 for (const ruim of ['..%2Fprojeto.json', '..%2F..%2Fops%2Fpessoas.json', 'nada.png']) assert.equal((await fetch(url + '/api/projetos/obra-alfa/arquivo/' + ruim, { headers: auth })).status, 404, ruim);
 assert.equal((await fetch(url + '/api/projetos/..%2Fops/arquivo/pessoas.json', { headers: auth })).status, 404);
 assert.equal((await post('/api/projetos/remover-arquivo', { slug: 'obra-alfa', nome: 'foto.png' })).status, 200);
 assert.equal((await fetch(url + '/api/projetos/obra-alfa/arquivo/foto.png', { headers: auth })).status, 404);
});

test('skills do projeto vão no criar/salvar e voltam no GET', async t => {
 const raiz = await fixture(t); const { url, auth, post } = await subir(t, raiz);
 const criado = await (await post('/api/projetos/criar', { ...DADOS, skills: ['anotar', 'resumo-manha'] })).json();
 assert.equal(criado.slug, 'obra-alfa');
 const um = await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json();
 assert.deepEqual(um.skills, ['anotar', 'resumo-manha']);
 await post('/api/projetos/salvar', { slug: 'obra-alfa', skills: ['anotar'] });
 assert.deepEqual((await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json()).skills, ['anotar']);
 assert.equal((await post('/api/projetos/criar', { ...DADOS, nome: 'Sem Skills' })).status, 200);
 assert.deepEqual((await (await fetch(url + '/api/projetos/sem-skills', { headers: auth })).json()).skills, [], 'projeto criado sem o campo');
 assert.equal((await post('/api/projetos/salvar', { slug: 'obra-alfa', skills: ['Com Espaço'] })).status, 400);
 assert.equal((await post('/api/projetos/salvar', { slug: 'obra-alfa', skills: Array.from({ length: 21 }, (_, i) => 's' + String(i).padStart(2, '0')) })).status, 400);
 assert.deepEqual((await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json()).skills, ['anotar'], 'não mudou depois do 400');
 const lista = await (await fetch(url + '/api/projetos', { headers: auth })).json();
 assert.deepEqual(lista.projetos.find(p => p.slug === 'obra-alfa').skills, ['anotar']);
});

test('fontes do projeto vão no criar/salvar e voltam no GET', async t => {
 const raiz = await fixture(t); const { url, auth, post } = await subir(t, raiz);
 const fontes = [{ tipo: 'notion', url: 'https://www.notion.so/obra' }, { tipo: 'web', url: 'https://obra.example.com', nome: 'Site da obra' }];
 const criado = await (await post('/api/projetos/criar', { ...DADOS, fontes })).json();
 assert.equal(criado.slug, 'obra-alfa');
 const um = await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json();
 assert.deepEqual(um.fontes, fontes);
 await post('/api/projetos/salvar', { slug: 'obra-alfa', fontes: [{ tipo: 'drive', url: 'https://drive.google.com/drive/folders/abc' }] });
 assert.deepEqual((await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json()).fontes, [{ tipo: 'drive', url: 'https://drive.google.com/drive/folders/abc' }]);
 assert.equal((await post('/api/projetos/salvar', { slug: 'obra-alfa', fontes: [{ tipo: 'notion', url: 'notion.so/x' }] })).status, 400);
 assert.equal((await post('/api/projetos/salvar', { slug: 'obra-alfa', fontes: Array.from({ length: 11 }, (_, i) => ({ tipo: 'web', url: `https://x${i}.com` })) })).status, 400);
 assert.deepEqual((await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json()).fontes, [{ tipo: 'drive', url: 'https://drive.google.com/drive/folders/abc' }], 'não mudou depois do 400');
 assert.equal((await post('/api/projetos/criar', { ...DADOS, nome: 'Sem Fontes' })).status, 200);
 assert.deepEqual((await (await fetch(url + '/api/projetos/sem-fontes', { headers: auth })).json()).fontes, [], 'projeto criado sem o campo');
});

test('sincronizar ocupado repete e falha vira commit falhou', async t => {
 const raiz = await fixture(t);
 let r = await subir(t, raiz, ['ocupado', 'ocupado', 'ok']);
 assert.equal((await (await r.post('/api/projetos/criar', DADOS)).json()).commit, 'ok'); assert.equal(r.sync.length, 3);
 const raiz2 = await fixture(t);
 const s = criarServidor({ raiz: raiz2, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, sincronizar: () => { throw new Error('x'); }, pausaSync: 0 });
 await new Promise(ok => s.listen(0, '127.0.0.1', ok)); t.after(() => new Promise(ok => s.close(ok)));
 const url = `http://127.0.0.1:${s.address().port}`;
 const e = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'x' }) });
 const auth = { cookie: e.headers.get('set-cookie').split(';')[0] };
 const csrf = (await (await fetch(url + '/api/projetos', { headers: auth })).json()).csrf;
 const resp = await fetch(url + '/api/projetos/criar', { method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(DADOS) });
 assert.equal((await resp.json()).commit, 'falhou');
});

test('colheita do claude.ai: GET exige sessão e importar cria com commit', async t => {
 const raiz = await fixture(t);
 const base = join(raiz, 'Resources', 'claude-projects');
 await mkdir(join(base, 'Obra Beta', 'arquivos'), { recursive: true });
 await writeFile(join(base, '_indice.md'), '# claude-projects\n\n- `Obra Beta` — vinda do claude\n');
 await writeFile(join(base, 'Obra Beta', 'INSTRUCOES.md'), 'Regras do claude.');
 await writeFile(join(base, 'Obra Beta', 'arquivos', 'foto.png'), PNG);
 const { url, auth, post, sync } = await subir(t, raiz);
 assert.equal((await fetch(url + '/api/projetos/colheita')).status, 401);
 const c = await (await fetch(url + '/api/projetos/colheita', { headers: auth })).json();
 assert.deepEqual(c.colheita, [{ nome: 'Obra Beta', pasta: 'Resources/claude-projects/Obra Beta', temInstrucoes: true, arquivos: 1 }]);
 assert.ok(c.csrf);
 assert.equal((await post('/api/projetos/importar', { nome: 'Obra Beta' }, {})).status, 403);
 const imp = await (await post('/api/projetos/importar', { nome: 'Obra Beta' })).json();
 assert.equal(imp.slug, 'obra-beta'); assert.equal(imp.commit, 'ok'); assert.equal(imp.mexidos, undefined);
 assert.deepEqual(imp.importados, ['foto.png']);
 assert.ok(sync.at(-1).apenas.includes('Projects/obra-beta/'));
 assert.ok(sync.at(-1).apenas.includes('Projects/_indice.md'));
 const p = await (await fetch(url + '/api/projetos/obra-beta', { headers: auth })).json();
 assert.equal(p.nome, 'Obra Beta'); assert.equal(p.instrucoes, 'Regras do claude.'); assert.equal(p.arquivos.length, 1);
 assert.equal((await post('/api/projetos/importar', { nome: 'Obra Beta' })).status, 409);
 assert.equal((await post('/api/projetos/importar', { nome: '../x' })).status, 400);
});

test('rotinas do projeto: GET lista só as do slug e exige sessão', async t => {
 const raiz = await fixture(t); const { url, auth, post } = await subir(t, raiz);
 await post('/api/projetos/criar', DADOS);
 await post('/api/projetos/criar', { ...DADOS, nome: 'Obra Beta' });
 await writeFile(arquivoCrons(raiz), JSON.stringify([
   { id: 'r1', pessoa: 'ana', projeto: 'obra-alfa', horario: '0 17 * * 5', pedido: 'resumo semanal', nome: 'Resumo', enviaPara: ['bia'] },
   { id: 'r2', pessoa: 'ana', projeto: 'obra-beta', horario: '0 8 * * 1', pedido: 'outra rotina', enviaPara: [] },
   { id: 'r3', pessoa: 'ana', horario: '0 9 * * *', pedido: 'cron solto', enviaPara: [] },
 ]));
 assert.equal((await fetch(url + '/api/projetos/obra-alfa/rotinas')).status, 401);
 const d = await (await fetch(url + '/api/projetos/obra-alfa/rotinas', { headers: auth })).json();
 assert.deepEqual(d.rotinas, [{ id: 'r1', horario: '0 17 * * 5', pedido: 'resumo semanal', nome: 'Resumo', enviaPara: ['bia'] }]);
 assert.ok(d.csrf);
 assert.equal((await fetch(url + '/api/projetos/nao-existe/rotinas', { headers: auth })).status, 404);
});

test('remover-rotina tira do crons.json e devolve commit; id de outro projeto não passa', async t => {
 const raiz = await fixture(t); const { post, sync } = await subir(t, raiz);
 await post('/api/projetos/criar', DADOS);
 await post('/api/projetos/criar', { ...DADOS, nome: 'Obra Beta' });
 await writeFile(arquivoCrons(raiz), JSON.stringify([
   { id: 'r1', pessoa: 'ana', projeto: 'obra-alfa', horario: '0 17 * * 5', pedido: 'resumo semanal', enviaPara: ['bia'] },
   { id: 'r2', pessoa: 'ana', projeto: 'obra-beta', horario: '0 8 * * 1', pedido: 'outra rotina', enviaPara: [] },
   { id: 'r3', pessoa: 'ana', horario: '0 9 * * *', pedido: 'cron solto', enviaPara: [] },
 ]));
 assert.equal((await post('/api/projetos/remover-rotina', { slug: 'obra-alfa', id: 'r2' })).status, 404);
 assert.equal((await post('/api/projetos/remover-rotina', { slug: 'obra-alfa', id: 'r3' })).status, 404);
 assert.equal((await post('/api/projetos/remover-rotina', { slug: 'obra-alfa', id: 'nada' })).status, 404);
 const d = await (await post('/api/projetos/remover-rotina', { slug: 'obra-alfa', id: 'r1' })).json();
 assert.equal(d.commit, 'ok');
 assert.deepEqual(sync.at(-1), { raiz, apenas: [relativo.crons] });
 assert.deepEqual(JSON.parse(await readFile(arquivoCrons(raiz), 'utf8')).map(c => c.id), ['r2', 'r3']);
});

test('liberar no painel: só com cinco aprovadas, grava o crons.json e o estado para de oferecer', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), ''); const { url, auth, post, sync } = await subir(t, raiz);
 const EMAIL = 'composio__GMAIL_SEND_EMAIL';
 const base = { id: 'c1', pessoa: 'ana', horario: '0 17 * * 5', pedido: 'manda o resumo', enviaPara: [] };
 const gravar = arriscadas => writeFile(arquivoCrons(raiz), JSON.stringify([{ ...base, versao: versaoDaRotina(base), acoes: [EMAIL], arriscadas: { [EMAIL]: arriscadas } }]));
 const oferta = async () => (await (await fetch(url + '/api/estado', { headers: auth })).json()).crons.find(c => c.id === 'c1').liberar;
 assert.equal((await post('/api/rotinas/liberar', { id: 'c1', tool: EMAIL }, {})).status, 403);
 await gravar(4);
 assert.deepEqual(await oferta(), []);
 const cedo = await post('/api/rotinas/liberar', { id: 'c1', tool: EMAIL });
 assert.equal(cedo.status, 409); assert.match((await cedo.json()).erro, /4 de 5/);
 await gravar(5);
 assert.deepEqual(await oferta(), [EMAIL]);
 assert.equal((await (await post('/api/rotinas/liberar', { id: 'c1', tool: EMAIL })).json()).commit, 'ok');
 assert.deepEqual(sync.at(-1).apenas, [relativo.crons]);
 assert.deepEqual(JSON.parse(await readFile(arquivoCrons(raiz), 'utf8'))[0].liberadas, [EMAIL]);
 assert.deepEqual(await oferta(), []);
});

test('ficha da rotina: pedido, destinos e ações só pela rota própria, com sessão; o estado leva só o horário em português', async t => {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), ''); const { url, auth } = await subir(t, raiz);
 const EMAIL = 'composio__GMAIL_SEND_EMAIL', AGENDA = 'composio__GOOGLECALENDAR_CREATE_EVENT';
 const base = { id: 'c1', pessoa: 'ana', horario: '0 8 * * 1-5', pedido: 'manda o resumo do dia', enviaPara: ['bia'] };
 await writeFile(arquivoCrons(raiz), JSON.stringify([{ ...base, versao: versaoDaRotina(base), acoes: [EMAIL, AGENDA], arriscadas: { [EMAIL]: 2 } }]));
 assert.equal((await fetch(url + '/api/rotinas/c1')).status, 401);
 assert.equal((await fetch(url + '/api/rotinas/nada', { headers: auth })).status, 404);
 const d = await (await fetch(url + '/api/rotinas/c1', { headers: auth })).json();
 assert.equal(d.pedido, 'manda o resumo do dia'); assert.deepEqual(d.enviaPara, ['bia']); assert.equal(d.versaoMudou, false);
 assert.deepEqual(d.acoes, [{ tool: EMAIL, sim: 'pede', aprovadas: 2, destinatarios: [] }, { tool: AGENDA, sim: 'nao', aprovadas: 0, destinatarios: [] }]);
 const e = await (await fetch(url + '/api/estado', { headers: auth })).json();
 assert.equal(e.crons[0].quando, 'De segunda a sexta, às 08:00');
 assert.ok(!JSON.stringify(e).includes('resumo do dia'));
});

test('imagem do projeto: envio com CSRF, GET com sessão, troca e remoção com commit', async t => {
 const raiz = await fixture(t); const { url, auth, post, sync } = await subir(t, raiz);
 await post('/api/projetos/criar', DADOS);
 for (const r of ['imagem', 'remover-imagem']) assert.equal((await post('/api/projetos/' + r, { slug: 'obra-alfa' }, {})).status, 403, r);
 assert.equal((await fetch(url + '/api/projetos/obra-alfa/imagem')).status, 401);
 assert.equal((await fetch(url + '/api/projetos/obra-alfa/imagem', { headers: auth })).status, 404);
 assert.equal((await post('/api/projetos/imagem', { slug: 'obra-alfa', base64: Buffer.from('GIF89a-nao-vale').toString('base64') })).status, 400);
 const env = await post('/api/projetos/imagem', { slug: 'obra-alfa', base64: PNG.toString('base64') });
 assert.equal(env.status, 200);
 const corpo = await env.json();
 assert.equal(corpo.commit, 'ok'); assert.equal(corpo.imagem.nome, 'imagem.png'); assert.equal(corpo.mexidos, undefined);
 assert.deepEqual(sync.at(-1).apenas, ['Projects/obra-alfa/']);
 const im = await fetch(url + '/api/projetos/obra-alfa/imagem', { headers: auth });
 assert.equal(im.status, 200); assert.equal(im.headers.get('content-type'), 'image/png');
 assert.match(im.headers.get('content-security-policy'), /sandbox/);
 assert.deepEqual(Buffer.from(await im.arrayBuffer()), PNG);
 assert.equal((await fetch(url + '/api/projetos/obra-alfa/imagem/x', { headers: auth })).status, 404);
 const lista = await (await fetch(url + '/api/projetos', { headers: auth })).json();
 assert.equal(lista.projetos[0].imagem.formato, 'png');
 assert.equal((await post('/api/projetos/remover-imagem', { slug: 'obra-alfa' })).status, 200);
 assert.deepEqual(sync.at(-1).apenas, ['Projects/obra-alfa/']);
 assert.equal((await fetch(url + '/api/projetos/obra-alfa/imagem', { headers: auth })).status, 404);
 assert.equal((await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json()).imagem, null);
});

test('melhorar instruções: sessão nova a cada pedido, devolve só o texto e não grava nada', async t => {
 const raiz = await fixture(t);
 const pedidos = [];
 const { criarAgente } = await import('./agente.mjs');
 let resposta = 'Texto melhorado.';
 const agente = criarAgente({ raiz, env: {}, perguntar: async (pessoa, texto, conversa, sinal, escolha) => { pedidos.push({ pessoa, texto, conversa, escolha }); return typeof resposta === 'function' ? resposta() : resposta; } });
 const { post, sync } = await subir(t, raiz, ['ok'], { agente });
 assert.equal((await post('/api/projetos/melhorar', { texto: 'x' }, {})).status, 403);
 const r = await post('/api/projetos/melhorar', { texto: 'Obra da Rua 7. Cliente: Sr. Lima. Resumo às sextas.' });
 assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
 assert.deepEqual(await r.json(), { texto: 'Texto melhorado.' });
 assert.equal(pedidos[0].pessoa, 'ana');
 assert.match(pedidos[0].texto, /<instrucoes>\nObra da Rua 7\. Cliente: Sr\. Lima\. Resumo às sextas\.\n<\/instrucoes>/);
 assert.match(pedidos[0].texto, /mantenha todos os fatos/); assert.match(pedidos[0].texto, /Não invente/); assert.match(pedidos[0].texto, /Responda só com o texto/);
 assert.match(pedidos[0].conversa, /^[0-9a-f-]{36}$/); assert.ok(pedidos[0].escolha?.modelo);
 await post('/api/projetos/melhorar', { texto: 'De novo.' });
 assert.notEqual(pedidos[1].conversa, pedidos[0].conversa, 'cada pedido numa sessão nova');
 resposta = '```markdown\n# Obra\n- sextas\n```';
 assert.equal((await (await post('/api/projetos/melhorar', { texto: 'Obra, sextas.' })).json()).texto, '# Obra\n- sextas');
 for (const texto of ['', '   ', 5, 'x'.repeat(20001)]) assert.equal((await post('/api/projetos/melhorar', { texto })).status, 400, String(texto).slice(0, 10));
 assert.equal((await post('/api/projetos/melhorar', { texto: 'senha: sk-ant-api03-' + 'a'.repeat(90) })).status, 400, 'segredo não sai para o modelo');
 resposta = '   ';
 assert.equal((await post('/api/projetos/melhorar', { texto: 'Algo.' })).status, 502);
 resposta = () => { throw new Error('gateway fora'); };
 assert.equal((await post('/api/projetos/melhorar', { texto: 'Algo.' })).status, 502);
 assert.equal(pedidos.length, 5);
 assert.deepEqual(sync, [], 'nada vai para o git');
});

// Memória do projeto (peça 5): cada servidor sobe com env explícito e o módulo ligado no cliente.json.
const HOJE = Date.parse('2026-10-29T15:00:00Z');
async function memoriaFixture(t, { ligada = true } = {}) {
 const raiz = await fixture(t); await writeFile(join(raiz, '.env'), '');
 if (ligada) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ nome: 'Casa Teste', modulos: { memoriaProjetos: true } }));
 const { usarFila, propor } = await import('../../ops/empresa/brain.mjs'); const { filaEmMemoria } = await import('../../ops/empresa/fila.mjs');
 usarFila(raiz, filaEmMemoria());
 await mkdir(join(raiz, 'Spaces/acme'), { recursive: true }); await mkdir(join(raiz, 'Projects/p1')); await mkdir(join(raiz, 'Projects/p2'));
 for (const [s, n] of [['p1', 'P Um'], ['p2', 'P Dois']]) await writeFile(join(raiz, 'Projects', s, 'projeto.json'), JSON.stringify({ nome: n, descricao: 'd', icone: 'A', cor: '#112233', cliente: 'acme', colaboradores: [], skills: [], fontes: [] }));
 await writeFile(join(raiz, 'Projects/p1/MEMORY.md'), '# P\n\n- 2026-10-01 [responsável]: Ana\n- 2026-10-02 [responsável · substituído 2026-10-03]: Zé\n- 2026-10-01 [prazo · até 2026-11-20]: entrega\n- 2026-10-01 [prazo · até 2026-11-05]: vistoria\n- 2026-10-01 [pendência · até 2026-10-20]: laudo\n');
 await writeFile(join(raiz, 'Spaces/acme/MEMORY.md'), '# Acme Ltda\n\n- 2026-10-01 [contato]: Rui +5551900000001\n');
 await propor(raiz, { pessoa: 'bia', caminho: 'Spaces/acme/MEMORY.md', texto: 'paga em 15 dias', agora: HOJE });
 return raiz;
}
const sobe = (t, raiz) => subir(t, raiz, ['ok'], { agora: () => HOJE, env: {} });
const memoria = async (url, auth, slug) => (await fetch(url + `/api/projetos/${slug}/memoria`, { headers: auth })).json();

test('memória do projeto: resumo, atrasada, proposta do cliente nos dois projetos e contagem', async t => {
 const raiz = await memoriaFixture(t); const { url, auth } = await sobe(t, raiz);
 const m = await memoria(url, auth, 'p1');
 assert.equal(m.resumo.responsavel, 'Ana'); assert.equal(m.resumo.proximoPrazo.ate, '2026-11-05'); assert.equal(m.resumo.contato[0].texto, 'Rui +5551900000001');
 assert.deepEqual(m.pendencias.filter(x => x.tipo === 'atrasado').map(x => x.texto), ['laudo']);
 assert.equal(m.cliente.nome, 'Acme Ltda'); assert.equal(m.cliente.slug, 'acme');
 const p2 = await memoria(url, auth, 'p2');
 for (const x of [m, p2]) assert.equal(x.pendencias.filter(y => y.tipo === 'sim').length, 1);
 const lista = await (await fetch(url + '/api/projetos', { headers: auth })).json();
 assert.equal(lista.memoria, true);
 assert.equal(lista.projetos[0].slug, '_casa'); assert.deepEqual(lista.projetos.find(p => p.slug === 'p1').contagem, { atrasados: 1, sim: 1 });
 const esc = await memoria(url, auth, '_casa');
 assert.equal(esc.cliente, null);
 assert.equal((await fetch(url + '/api/projetos/nada/memoria', { headers: auth })).status, 404);
});

test('proposta com substitui traz contradiz com os dois lados; fonte vem da linha, não de quem propôs', async t => {
 const raiz = await memoriaFixture(t); const { propor } = await import('../../ops/empresa/brain.mjs');
 const velha = '- 2026-10-01 [prazo · até 2026-12-01 · ata]: entrega em dezembro';
 await writeFile(join(raiz, 'Projects/p1/MEMORY.md'), `# P\n\n${velha}\n`);
 await propor(raiz, { pessoa: 'coleta', caminho: 'Projects/p1/MEMORY.md', texto: 'entrega em janeiro', tipo: 'prazo', ate: '2027-01-10', fonte: 'email', link: 'https://exemplo.test/m', substitui: velha, alcanceTotal: true, agora: HOJE });
 await propor(raiz, { pessoa: 'coleta', caminho: 'Projects/p1/MEMORY.md', texto: 'sem origem', substitui: '- 2026-01-01: linha sumida', alcanceTotal: true, agora: HOJE });
 const { url, auth } = await sobe(t, raiz);
 const sim = (await memoria(url, auth, 'p1')).pendencias.filter(x => x.tipo === 'sim');
 const x = sim.find(y => y.texto.includes('janeiro'));
 assert.equal(x.fonte, 'email'); assert.equal(x.link, 'https://exemplo.test/m');
 assert.deepEqual(x.contradiz, { texto: 'entrega em dezembro', fonte: 'ata', link: null, ate: '2026-12-01', data: '2026-10-01' });
 const sem = sim.find(y => y.texto.includes('sem origem'));
 assert.equal(sem.contradiz, undefined); assert.equal(sem.fonte, 'coleta');
});

test('contradiz e a proposta trazem o prazo (ate) dos dois lados', async t => {
 const raiz = await memoriaFixture(t); const { propor } = await import('../../ops/empresa/brain.mjs');
 const velha = '- 2026-10-01 [prazo · até 2026-12-15 · ata]: entregar o projeto executivo';
 await writeFile(join(raiz, 'Projects/p1/MEMORY.md'), `# P\n\n${velha}\n`);
 const criada = await propor(raiz, { pessoa: 'coleta', caminho: 'Projects/p1/MEMORY.md', texto: 'entregar o projeto executivo', tipo: 'prazo', ate: '2026-12-20', fonte: 'email', substitui: velha, alcanceTotal: true, agora: HOJE });
 const { url, auth } = await sobe(t, raiz);
 const x = (await memoria(url, auth, 'p1')).pendencias.find(y => y.propostaId === criada.id);
 assert.equal(x.contradiz.ate, '2026-12-15'); assert.equal(x.ate, '2026-12-20');
});

test('proposta mostra o valor antigo só para fato de valor único', async t => {
 const raiz = await memoriaFixture(t); const { propor } = await import('../../ops/empresa/brain.mjs');
 await writeFile(join(raiz, 'Projects/p1/MEMORY.md'), '# P\n\n- 2026-10-01 [responsável]: Ana\n- 2026-10-01 [decisão]: usar gesso\n');
 await propor(raiz, { pessoa: 'ana', caminho: 'Projects/p1/MEMORY.md', texto: 'usar drywall', tipo: 'decisão', agora: HOJE });
 await propor(raiz, { pessoa: 'ana', caminho: 'Projects/p1/MEMORY.md', texto: 'Caio', tipo: 'responsável', agora: HOJE });
 const { url, auth } = await sobe(t, raiz);
 const sim = (await memoria(url, auth, 'p1')).pendencias.filter(x => x.tipo === 'sim');
 assert.equal(sim.find(x => x.texto.includes('drywall')).antigo, undefined);
 assert.equal(sim.find(x => x.texto.includes('Caio')).antigo, 'Ana');
});

test('proposta na raiz (regra da casa) só aparece no cartão da casa', async t => {
 const raiz = await memoriaFixture(t); const { propor } = await import('../../ops/empresa/brain.mjs');
 await writeFile(join(raiz, 'MEMORY.md'), '# Casa\n');
 await propor(raiz, { pessoa: 'bia', caminho: 'MEMORY.md', texto: 'sempre pedir confirmação', tipo: 'regra', agora: HOJE });
 const { url, auth } = await sobe(t, raiz);
 const sims = async slug => (await memoria(url, auth, slug)).pendencias.filter(x => x.tipo === 'sim').map(x => x.caminho);
 assert.deepEqual(await sims('_casa'), ['MEMORY.md']);
 assert.deepEqual(await sims('p1'), ['Spaces/acme/MEMORY.md']);
 const lista = await (await fetch(url + '/api/projetos', { headers: auth })).json();
 assert.equal(lista.projetos.find(p => p.slug === 'p1').contagem.sim, 1);
 assert.equal(lista.projetos[0].nome, 'Casa Teste');
});

test('fato novo: contato vai ao cliente, prazo ao projeto; ação com linha velha é 409; caminho fora é 400', async t => {
 const raiz = await memoriaFixture(t); const { post } = await sobe(t, raiz);
 assert.equal((await post('/api/projetos/fato', { slug: 'p1', tipo: 'contato', texto: 'Lia +5551900000002' })).status, 200);
 assert.match(await readFile(join(raiz, 'Spaces/acme/MEMORY.md'), 'utf8'), /\[contato · você\]: Lia \+5551900000002/);
 await post('/api/projetos/fato', { slug: 'p1', tipo: 'prazo', texto: 'projeto', ate: '2026-12-01' });
 assert.match(await readFile(join(raiz, 'Projects/p1/MEMORY.md'), 'utf8'), /\[prazo · até 2026-12-01 · você\]: projeto/);
 assert.equal((await post('/api/projetos/fato', { slug: 'p1', tipo: 'xis', texto: 'a' })).status, 400);
 const linha = '- 2026-10-01 [pendência · até 2026-10-20]: laudo';
 assert.equal((await post('/api/projetos/fato-acao', { slug: 'p1', caminho: 'Projects/p1/MEMORY.md', linha, acao: 'adiar' })).status, 200);
 assert.match(await readFile(join(raiz, 'Projects/p1/MEMORY.md'), 'utf8'), /até 2026-11-05\]: laudo/);
 assert.equal((await post('/api/projetos/fato-acao', { slug: 'p1', caminho: 'Projects/p1/MEMORY.md', linha, acao: 'adiar' })).status, 409);
 for (const caminho of ['Projects/p2/MEMORY.md', '../x.md']) assert.equal((await post('/api/projetos/fato-acao', { slug: 'p1', caminho, linha, acao: 'apagar' })).status, 400);
 assert.equal((await post('/api/projetos/fato-acao', { slug: 'p1', caminho: 'Projects/p1/MEMORY.md', linha: '- 2026-10-01 [responsável]: Ana', acao: 'resolver' })).status, 400);
});

test('linha escrita à mão fora da ordem canônica: o painel devolve a linha crua e a ação funciona', async t => {
 const raiz = await memoriaFixture(t); const { url, auth, post } = await sobe(t, raiz);
 const crua = '- 2026-10-01 [até 2026-10-20 · pendência]: boleto';
 await writeFile(join(raiz, 'Projects/p1/MEMORY.md'), `# P\n\n${crua}\n`);
 const f = (await memoria(url, auth, 'p1')).fatos.find(x => x.texto === 'boleto');
 assert.equal(f.linha, crua);
 assert.equal((await post('/api/projetos/fato-acao', { slug: 'p1', caminho: f.caminho, linha: f.linha, acao: 'resolver' })).status, 200);
 assert.match(await readFile(join(raiz, 'Projects/p1/MEMORY.md'), 'utf8'), /resolvido 2026-10-29/);
});

test('MEMORY.md com CRLF: os fatos aparecem e a ação acha a linha', async t => {
 const raiz = await memoriaFixture(t); const { url, auth, post } = await sobe(t, raiz);
 await writeFile(join(raiz, 'Projects/p1/MEMORY.md'), '# P\r\n\r\n- 2026-10-01 [responsável]: Ana\r\n- 2026-10-01 [pendência · até 2026-10-20]: laudo\r\n');
 const m = await memoria(url, auth, 'p1');
 assert.equal(m.resumo.responsavel, 'Ana');
 const f = m.fatos.find(x => x.texto === 'laudo');
 assert.equal((await post('/api/projetos/fato-acao', { slug: 'p1', caminho: f.caminho, linha: f.linha, acao: 'resolver' })).status, 200);
});

test('memória com linhas sem tipo: viram notas, com (conf.) e via, e nada é reescrito', async t => {
 const raiz = await memoriaFixture(t); const { url, auth } = await sobe(t, raiz);
 const conteudo = '# P\n\n- 2026-10-11: organizar as pastas (via @ana) (conf. 2026-10-20)\n';
 await writeFile(join(raiz, 'Projects/p1/MEMORY.md'), conteudo);
 const f = (await memoria(url, auth, 'p1')).fatos[0];
 assert.deepEqual([f.tipo, f.texto, f.autor, f.conf], ['nota', 'organizar as pastas', 'ana', '2026-10-20']);
 assert.equal(await readFile(join(raiz, 'Projects/p1/MEMORY.md'), 'utf8'), conteudo);
});

test('prazo sem data é 400; pendência sem data passa', async t => {
 const raiz = await memoriaFixture(t); const { post } = await sobe(t, raiz);
 assert.equal((await post('/api/projetos/fato', { slug: 'p1', tipo: 'prazo', texto: 'entrega' })).status, 400);
 assert.equal((await post('/api/projetos/fato', { slug: 'p1', tipo: 'pendência', texto: 'ligar' })).status, 200);
});

test('fato-acao: caminho que não é texto é 400, mesmo sem cliente', async t => {
 const raiz = await memoriaFixture(t); const { post } = await sobe(t, raiz);
 await post('/api/projetos/criar', { ...DADOS, nome: 'Sem Cliente' });
 for (const caminho of [null, 5, undefined]) assert.equal((await post('/api/projetos/fato-acao', { slug: 'sem-cliente', caminho, linha: '- x', acao: 'apagar' })).status, 400);
});

test('lista de projetos: contagem só com a memória ligada', async t => {
 const ligada = await sobe(t, await memoriaFixture(t));
 const l = await (await fetch(ligada.url + '/api/projetos', { headers: ligada.auth })).json();
 assert.ok(l.projetos.every(p => p.contagem)); assert.equal(l.memoria, true);
 const desligada = await sobe(t, await memoriaFixture(t, { ligada: false }));
 const d = await (await fetch(desligada.url + '/api/projetos', { headers: desligada.auth })).json();
 assert.ok(d.projetos.every(p => !('contagem' in p)));
 assert.ok(!('memoria' in d)); assert.deepEqual(d.projetos.map(p => p.slug), ['p2', 'p1']);
});

test('estadoProjetos desligado: o objeto de hoje, mesmas chaves e ordem, sem memoria', async t => {
 const raiz = await memoriaFixture(t, { ligada: false });
 const { estadoProjetos } = await import('./projetos.mjs');
 const hojeFixo = { projetos: [
  { slug: 'p2', nome: 'P Dois', descricao: 'd', icone: 'A', cor: '#112233', cliente: 'acme', colaboradores: [], skills: [], fontes: [], arquivos: 0, imagem: null },
  { slug: 'p1', nome: 'P Um', descricao: 'd', icone: 'A', cor: '#112233', cliente: 'acme', colaboradores: [], skills: [], fontes: [], arquivos: 0, imagem: null },
 ], pessoas: ['bia', 'caio'] }; // fixa
 const d = await estadoProjetos(raiz, { memoria: false, hoje: '2026-10-29' });
 assert.deepEqual(d, hojeFixo); assert.deepEqual(Object.keys(d), ['projetos', 'pessoas']);
 assert.deepEqual(Object.keys(d.projetos[0]), Object.keys(hojeFixo.projetos[0]));
 const l = await estadoProjetos(raiz, { memoria: true, hoje: '2026-10-29' });
 assert.equal(l.memoria, true); assert.equal(l.projetos[0].slug, '_casa');
});

test('contaClaude: /api/projetos traz o registro e o projeto guarda a conta', async t => {
 const raiz = await fixture(t);
 await writeFile(join(raiz, 'config/cliente.json'), JSON.stringify({ modulos: { contasClaude: true } }));
 await writeFile(join(raiz, 'config/contas-claude.json'), JSON.stringify({ padrao: 'pessoal', contas: [{ nome: 'pessoal' }, { nome: 'trabalho' }] }));
 const { url, auth, post } = await subir(t, raiz);
 const lista = await (await fetch(url + '/api/projetos', { headers: auth })).json();
 assert.deepEqual(lista.contasClaude.contas.map(c => c.nome), ['pessoal', 'trabalho']);
 await post('/api/projetos/criar', { ...DADOS, contaClaude: 'trabalho' });
 const um = await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json();
 assert.equal(um.contaClaude, 'trabalho');
 assert.equal((await post('/api/projetos/salvar', { slug: 'obra-alfa', contaClaude: '../x' })).status, 400);
 assert.equal((await (await fetch(url + '/api/projetos/obra-alfa', { headers: auth })).json()).contaClaude, 'trabalho');
});
