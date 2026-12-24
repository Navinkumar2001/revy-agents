// A primeira conta: a tela que aparece na primeira abertura no computador da pessoa (Google, email e senha, ou "Agora não"), a conta
// criada com o Google no servidor, e quem tem só o Google, sem senha nenhuma. O painel, o endereço do meio (entrar/) e o Google de
// mentira falam por HTTP de verdade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { PAGINAS } from './server.mjs';
import { DOMINIO, MINUTO, pote, subir as subirPainel } from './teste/sem-senha.mjs';
import { CLIENTE, CONTA, criarGoogle, ouvir } from './teste/google-de-mentira.mjs';
import { servirEntrar } from '../../entrar/local.mjs';
import { arquivoConexao } from '../../ops/comum/caminhos.mjs';
import { hashDaProva, normalizarCodigo, novoCodigo } from '../../ops/docker/entrar.mjs';
import { ficouParaDepois, semConta, usuarioDaPessoa } from '../../ops/pessoas/conta.mjs';
import { definirSenha, lerSenhas, quemEntra } from '../../ops/pessoas/senha.mjs';
import { ligarGoogle, lerGoogle } from '../../ops/pessoas/google.mjs';

const COMECAR = '/entrar/comecar', SENHA = 'senha-da-ana-123';
const semSessao = (r, status) => { assert.equal(r.status, status, r.texto.slice(0, 160)); assert.ok(!pote(r.cookies, 'painel_sessao'), 'sem sessão'); };
const doHtml = (html) => /http-equiv="refresh" content="0;url=([^"]+)"/.exec(html)?.[1].replace(/&#38;|&amp;/g, '&');
const cru = (porta, caminho, { metodo = 'GET', cabecalhos = {}, corpo } = {}) => new Promise((ok, falha) => {
  const r = request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: cabecalhos }, (res) => { let texto = ''; res.on('data', (d) => { texto += d; }); res.on('end', () => ok({ status: res.statusCode, vai: res.headers.location, cookies: res.headers['set-cookie'] ?? [], texto })); }); r.on('error', falha); r.end(corpo);
});

async function subir(t, { env = {}, google = true, ...o } = {}) {
  let p; const g = criarGoogle({ agora: () => p.relogio.agora }), meio = await ouvir(t, servirEntrar({ cliente: CLIENTE }));
  p = await subirPainel(t, { ...o, buscarGoogle: g.buscar, env: { REVY_GOOGLE_CLIENTE: google ? CLIENTE : 'desligado', REVY_GOOGLE_ENTRADA: `http://127.0.0.1:${meio}`, ...env } });
  p.google = g;
  p.codigo = () => { const c = novoCodigo(); return p.doRoot('codigo', normalizarCodigo(c)).then(() => c); };
  // Do endereço do meio até o que volta depois do #. De fora, a página que confirma o painel vem antes.
  p.passear = async (ida) => {
    const u = new URL(ida), r = await cru(meio, u.pathname + u.search), form = { 'content-type': 'application/x-www-form-urlencoded' };
    const sim = r.vai ? null : await cru(meio, '/google', { metodo: 'POST', cabecalhos: { ...form, origin: `http://127.0.0.1:${meio}` }, corpo: u.searchParams.toString() }), noGoogle = new URL(r.vai ?? doHtml(sim.texto));
    const volta = await cru(meio, '/google/retorno', { metodo: 'POST', cabecalhos: { ...form, cookie: sim ? pote(sim.cookies, '__Host-paineis') : '' }, corpo: new URLSearchParams(g.responder(noGoogle.searchParams)).toString() }); assert.equal(volta.status, 303);
    return Object.fromEntries(new URLSearchParams(new URL(volta.vai).hash.slice(1)));
  };
  p.voltar = (campos, ida, cookie = '', por = p.pedir) => p.formulario(por, '/entrar/google/retorno', campos, { cookie: [pote(ida.cookies, 'painel_google'), cookie].filter(Boolean).join('; ') });
  p.ir = (cookie, campos = {}, por = p.pedir) => p.formulario(por, '/entrar/google', campos, cookie ? { cookie } : {});
  p.contaDoGoogle = async (cookie, por = p.pedir, campos = {}) => { const ida = await p.ir(cookie, campos, por); assert.equal(ida.status, 200, ida.texto.slice(0, 200)); return p.voltar(await p.passear(doHtml(ida.texto)), ida, cookie, por); };
  p.sessao = async () => pote((await p.trocar(p.bilheteDoApp())).cookies, 'painel_sessao');
  return p;
}

test('a primeira página de quem abre no próprio computador vira a tela das três saídas; o resto do painel responde como antes', async (t) => {
  const p = await subir(t), cookie = await p.sessao(), ver = (caminho, o = {}) => p.pedir(caminho, { ...o, cabecalhos: { cookie, ...o.cabecalhos } });
  for (const caminho of Object.keys(PAGINAS)) { const r = await ver(caminho); assert.equal(r.status, 302, caminho); assert.equal(r.vai, COMECAR, caminho); assert.match(r.cookies[0], /^painel_destino=\/[^;]*; HttpOnly; SameSite=Lax; Path=\/entrar; Max-Age=3600$/); }
  for (const [caminho, status] of [['/api/perfil', 200], ['/saude', 200], ['/entrar.css', 200], ['/perfil.js', 200], ['/sw.js', 200], ['/nada', 404]]) assert.equal((await ver(caminho)).status, status, caminho);
  const tela = await ver(COMECAR); assert.equal(tela.status, 200);
  for (const parte of [/Continuar com Google/, /name="usuario"/, /name="senha"/, /id="agora-nao"[^>]*>Agora não</]) assert.match(tela.texto, parte);
  assert.doesNotMatch(tela.texto, /name="codigo"/); assert.match((await ver(`${COMECAR}?idioma=en`)).texto, /id="agora-nao"[^>]*>Not now</);
  assert.equal((await p.pedir(COMECAR)).vai, '/entrar', 'sem sessão, a porta de sempre'); assert.equal((await ver(COMECAR, { metodo: 'PUT' })).status, 405);
});

test('"Agora não" vale para a instalação e leva para onde a pessoa ia; Meu perfil segue podendo criar a conta', async (t) => {
  const p = await subir(t), cookie = await p.sessao(), destino = pote((await p.pedir('/configuracoes', { cabecalhos: { cookie } })).cookies, 'painel_destino');
  semSessao(await p.formulario(p.pedir, COMECAR, { depois: 'sim' }, { cookie, origin: 'https://ruim.com' }), 403); assert.equal((await p.formulario(p.pedir, COMECAR, { depois: 'sim' })).vai, '/entrar', 'sem sessão não responde por ninguém'); assert.equal(ficouParaDepois(p.raiz), false);
  p.relogio.agora += 60 * MINUTO; // não pede entrada recente: não cria nada
  const r = await p.formulario(p.pedir, COMECAR, { depois: 'sim' }, { cookie: `${cookie}; ${destino}` }); assert.equal(r.status, 303); assert.equal(r.vai, '/configuracoes'); assert.match(r.cookies.join(), /painel_destino=;.*Max-Age=0/);
  assert.equal((await p.pedir('/', { cabecalhos: { cookie } })).status, 200); assert.equal((await p.pedir(COMECAR, { cabecalhos: { cookie } })).vai, '/'); assert.ok(semConta(p.raiz));
  await p.reabrir(); const outra = await p.sessao(); assert.equal((await p.pedir('/conversa', { cabecalhos: { cookie: outra } })).status, 200, 'a resposta fica no disco');
  const ana = await p.dentro(outra); assert.deepEqual((await ana.perfil()).google, { email: null }); assert.equal((await ana.perfil()).semSenha, true);
  assert.equal((await ana.post('/api/perfil/senha', { nova: SENHA })).status, 200); assert.ok(ficouParaDepois(p.raiz)); assert.equal(quemEntra(p.raiz, 'ana', SENHA), 'ana');
  // Um destino inventado no cookie não leva para fora.
  const q = await subir(t), c = await q.sessao(); for (const d of ['https://ruim.com', '//ruim.com', '/sair', 'toString', '']) { const x = await q.formulario(q.pedir, COMECAR, { depois: 'sim' }, { cookie: `${c}; painel_destino=${d}` }); assert.equal(x.vai, '/', d); }
});

test('criar a conta com email e senha nessa tela: entra, e daí em diante vale o login de sempre', async (t) => {
  const p = await subir(t), cookie = await p.sessao(), criar = (campos, c = cookie) => p.formulario(p.pedir, COMECAR, { usuario: 'Ana@Exemplo.com', senha: SENHA, ...campos }, { cookie: `${c}; painel_destino=/configuracoes` });
  for (const [campos, texto] of [[{ senha: 'curta' }, /pelo menos 10/], [{ usuario: 'com espaço' }, /sem espaços/]]) { const r = await criar(campos); semSessao(r, 400); assert.match(r.texto, texto); assert.match(r.texto, /id="agora-nao"/); }
  p.relogio.agora += 6 * MINUTO; const velha = await criar(); semSessao(velha, 403); assert.match(velha.texto, /Por segurança, entre de novo/); assert.ok(semConta(p.raiz));
  const nova = await p.sessao(), r = await criar({}, nova); assert.equal(r.status, 303); assert.equal(r.vai, '/configuracoes');
  const depois = pote(r.cookies, 'painel_sessao'); assert.notEqual(depois, nova); assert.equal((await p.pedir('/', { cabecalhos: { cookie: depois } })).status, 200);
  for (const c of [cookie, nova]) assert.equal((await p.pedir('/', { cabecalhos: { cookie: c } })).vai, '/entrar', 'as sessões de antes da conta caem');
  assert.equal((await p.formulario(p.pedir, '/entrar', { usuario: 'ana@exemplo.com', senha: SENHA })).status, 303); assert.equal((await criar({ senha: 'outra-senha-boa' }, depois)).vai, '/'); assert.equal(quemEntra(p.raiz, 'ana', 'outra-senha-boa'), null, 'com conta, não cria outra');
  assert.equal((await p.pedir('/', { cabecalhos: { cookie: await p.sessao() } })).status, 200, 'o app segue entrando com o bilhete');
});

test('criar a conta com o Google nessa tela, e o que a volta exige', async (t) => {
  const p = await subir(t), cookie = await p.sessao(), destino = 'painel_destino=/configuracoes';
  p.google.desistir = true; assert.equal((await p.contaDoGoogle(cookie)).vai, COMECAR, 'desistiu: volta para a tela'); p.google.desistir = false;
  p.google.mudar = { aud: 'outro' }; const ruim = await p.contaDoGoogle(cookie); semSessao(ruim, 502); assert.match(ruim.texto, /O Google não confirmou/); assert.match(ruim.texto, /id="agora-nao"/); p.google.mudar = {};
  // A volta sem a sessão de quem pediu não cria nada.
  const ida = await p.ir(cookie), trazido = await p.passear(doHtml(ida.texto)); semSessao(await p.voltar(trazido, ida), 403); assert.ok(semConta(p.raiz));
  assert.equal((await p.ir(null)).vai, '/entrar', 'sem sessão não começa');
  semSessao(await p.formulario(p.pedir, '/entrar/google', {}, { cookie, origin: 'https://ruim.com' }), 403);
  const r = await p.contaDoGoogle(`${cookie}; ${destino}`); assert.equal(r.status, 303, r.texto.slice(0, 200)); assert.equal(r.vai, '/configuracoes');
  assert.deepEqual(lerGoogle(p.raiz).contas, { ana: { sub: CONTA.sub, email: 'ana@gmail.com' } }); assert.deepEqual(lerSenhas(p.raiz), {});
  const dentro = pote(r.cookies, 'painel_sessao'); assert.equal((await p.pedir('/', { cabecalhos: { cookie: dentro } })).status, 200); assert.equal((await p.pedir(COMECAR, { cabecalhos: { cookie: dentro } })).vai, '/');
  assert.match((await p.pedir('/entrar')).texto, /Continuar com Google/); const de = await p.pedir('/entrar/google'); assert.equal((await p.voltar(await p.passear(de.vai), de)).vai, '/');
  // Passou da hora de provar que é a pessoa: nem começa.
  const q = await subir(t), c = await q.sessao(); q.relogio.agora += 6 * MINUTO; const tarde = await q.ir(c); assert.equal(tarde.status, 403); assert.match(tarde.texto, /Por segurança, entre de novo/);
});

test('a tela não aparece na demonstração, com conta, com PAINEL_SENHA, por domínio, nem fora do computador da pessoa', async (t) => {
  const abre = async (o, prepara = () => {}) => { const p = await subir(t, o); prepara(p); const cookie = o.senha ?? o.senhaAntiga ? pote((await p.formulario(p.pedir, '/entrar', { usuario: o.senha ? 'ana' : 'dono', senha: o.senha ?? o.senhaAntiga })).cookies, 'painel_sessao') : o.supervisor === 'docker' ? pote((await p.trocar(await p.doRoot('bilhete', randomBytes(32).toString('base64url')))).cookies, 'painel_sessao') : await p.sessao(); return (await p.pedir('/', { cabecalhos: { cookie } })).vai ?? 'abriu'; };
  assert.equal(await abre({ supervisor: 'docker' }), COMECAR); assert.equal(await abre({ google: false }), COMECAR);
  assert.equal(await abre({ supervisor: 'docker', env: { REVY_DEMO: '1' } }), 'abriu'); assert.equal(await abre({}, (p) => writeFileSync(`${p.raiz}/config/demo.json`, '{}')), 'abriu');
  assert.equal(await abre({ supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } }), 'abriu'); assert.equal(await abre({ senha: SENHA }), 'abriu'); assert.equal(await abre({ senhaAntiga: SENHA }), 'abriu'); assert.equal(await abre({}, (p) => ligarGoogle(p.raiz, 'ana', CONTA)), 'abriu');
  const sem = await subir(t, { google: false }), tela = (await sem.pedir(COMECAR, { cabecalhos: { cookie: await sem.sessao() } })).texto; assert.doesNotMatch(tela, /Google|class="ou"/); assert.match(tela, /id="agora-nao"/); assert.match(tela, /name="senha"/);
});

test('criar conta no servidor com o Google: o código é conferido na saída e não sai daqui', async (t) => {
  const p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } }), codigo = await p.codigo();
  assert.match((await p.fora('/entrar/criar')).texto, /form="ida".*Continuar com Google/); assert.equal((await p.fora('/entrar/google')).vai, '/entrar', 'sem o POST com o código não há ida');
  for (const errado of ['', 'ZZZZ-ZZZZ-ZZZZ']) { const r = await p.ir(null, { codigo: errado }, p.fora); assert.equal(r.status, 401); assert.match(r.texto, /Este código não vale/); assert.equal(r.cookies.length, 0); }
  const ida = await p.ir(null, { codigo }, p.fora); assert.equal(ida.status, 200); const url = doHtml(ida.texto), nu = codigo.replaceAll('-', '');
  for (const onde of [url, ...ida.cookies.map((c) => Buffer.from(c.split('=')[1].split('.')[0], 'base64url').toString())]) for (const c of [codigo, nu, hashDaProva(normalizarCodigo(codigo))]) assert.ok(!onde.includes(c), 'o código não vai junto');
  // Duas voltas ao mesmo tempo, de duas contas: só uma vira a dona.
  const outra = await p.ir(null, { codigo }, p.fora), a = await p.passear(url); p.google.conta = { sub: '777777', email: 'outro@gmail.com', email_verified: true }; const b = await p.passear(doHtml(outra.texto));
  const rs = await Promise.all([p.voltar(a, ida, '', p.fora), p.voltar(b, outra, '', p.fora)]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [303, 409]); assert.match(rs.find((r) => r.status === 409).texto, /já tem conta/); assert.equal(Object.keys(lerGoogle(p.raiz).contas).length, 1);
  assert.equal(rs.find((r) => r.status === 303).vai, '/'); assert.equal((await p.fora('/', { cabecalhos: { cookie: pote(rs.find((r) => r.status === 303).cookies, 'painel_sessao') } })).status, 200);
  assert.equal((await p.fora('/entrar/criar')).status, 404); assert.equal((await p.ir(null, { codigo }, p.fora)).cookies.some((c) => /criar/.test(Buffer.from(c.split('=')[1], 'base64url').toString())), false, 'com conta o código não vale mais nada');
});

// Quem demora no Google, ou pega o painel reiniciando, volta para a tela de onde saiu, com o botão.
test('a ida que venceu devolve cada um à sua tela', async (t) => {
  const venceu = (r) => { semSessao(r, 400); assert.match(r.texto, /Essa entrada venceu/); assert.match(r.texto, /Continuar com Google/); };
  for (const supervisor of ['desktop', 'docker']) {
    const p = await subir(t, { supervisor }), cookie = supervisor === 'desktop' ? await p.sessao() : pote((await p.trocar(await p.doRoot('bilhete', randomBytes(32).toString('base64url')))).cookies, 'painel_sessao');
    const ida = await p.ir(cookie), trazido = await p.passear(doHtml(ida.texto)); p.relogio.agora += 11 * MINUTO;
    const r = await p.voltar(trazido, ida, cookie); venceu(r); assert.match(r.texto, /id="agora-nao"/, supervisor); assert.ok(semConta(p.raiz));
  }
  const s = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } }), ida = await s.ir(null, { codigo: await s.codigo() }, s.fora), trazido = await s.passear(doHtml(ida.texto)); s.relogio.agora += 11 * MINUTO;
  const r = await s.voltar(trazido, ida, '', s.fora); venceu(r); assert.match(r.texto, /id="codigo"/);
  const q = await subir(t, { senha: SENHA }), dentro = pote((await q.formulario(q.pedir, '/entrar', { usuario: 'ana', senha: SENHA })).cookies, 'painel_sessao'), ana = await q.dentro(dentro);
  const l = await ana.post('/api/perfil/google', { senha: SENHA }), dele = await q.passear(l.d.url); q.relogio.agora += 11 * MINUTO;
  assert.equal((await q.voltar(dele, l, dentro)).vai, '/perfil?google=falhou'); assert.deepEqual(lerGoogle(q.raiz).contas, {});
});

test('a conta criada com o Google derruba as sessões de antes dela', async (t) => {
  const p = await subir(t), velha = await p.sessao(), cookie = await p.sessao(), r = await p.contaDoGoogle(cookie); assert.equal(r.status, 303);
  for (const c of [velha, cookie]) assert.equal((await p.pedir('/api/perfil', { cabecalhos: { cookie: c } })).status, 401);
  assert.equal((await p.pedir('/api/perfil', { cabecalhos: { cookie: pote(r.cookies, 'painel_sessao') } })).status, 200);
});

test('ligar pelo app não vale mais se a senha mudou no meio', async (t) => {
  for (const mudar of [false, true]) {
    const p = await subir(t, { senha: SENHA }), ana = await p.dentro(pote((await p.formulario(p.pedir, '/entrar', { usuario: 'ana', senha: SENHA })).cookies, 'painel_sessao'));
    const l = await ana.post('/api/perfil/google', { senha: SENHA, app_porta: '45678', app_prova: 'a'.repeat(64) }), u = new URL(l.d.ir);
    const ida = await p.formulario(p.pedir, u.pathname, Object.fromEntries(new URLSearchParams(u.hash.slice(1)))), trazido = await p.passear(doHtml(ida.texto));
    if (mudar) definirSenha(p.raiz, 'ana', 'senha-trocada-456');
    await p.voltar(trazido, ida); assert.deepEqual(Object.keys(lerGoogle(p.raiz).contas), mudar ? [] : ['ana']);
  }
});

// O endereço de volta é o do painel: um programa desta máquina não consegue pedir a volta para a porta dele.
test('o Google só volta para a porta do painel, ou para a de fora do Docker', async (t) => {
  const p = await subir(t, { env: { REVY_PORTA: '9000' } }), porta = p.s.address().port; ligarGoogle(p.raiz, 'ana', CONTA);
  const volta = async (host) => { const { vai } = await p.pedir('/entrar/google', { host }); return vai && URL.canParse(vai) ? new URL(new URL(vai).searchParams.get('volta')).host : null; };
  for (const host of [`localhost:${porta}`, `127.0.0.1:${porta}`, 'localhost:9000']) assert.equal(await volta(host), host);
  for (const host of ['localhost:9999', '127.0.0.1:1', 'localhost']) assert.equal(await volta(host), null, host);
});

test('com o Google desligado depois de a conta nascer nele, ninguém manda entrar com o Google', async (t) => {
  const p = await subir(t, { google: false }); ligarGoogle(p.raiz, 'ana', CONTA);
  const ana = await p.entrar(); p.relogio.agora += 6 * MINUTO; const r = await ana.post('/api/perfil/senha', { nova: SENHA });
  assert.equal(r.status, 403); assert.doesNotMatch(r.d.erro, /Google/); assert.match(r.d.erro, /perto do relógio/);
  assert.equal((await (await p.entrar()).post('/api/perfil/senha', { nova: SENHA })).status, 200);
});

test('uma conta com senha criada no meio da ida ao Google ganha', async (t) => {
  const p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } }), codigo = await p.codigo(), ida = await p.ir(null, { codigo }, p.fora), trazido = await p.passear(doHtml(ida.texto));
  assert.equal((await p.formulario(p.fora, '/entrar/criar', { codigo, usuario: 'ana', senha: SENHA })).status, 303);
  semSessao(await p.voltar(trazido, ida, '', p.fora), 409); assert.deepEqual(lerGoogle(p.raiz).contas, {});
});

test('código errado com o Google conta no mesmo limite da senha', async (t) => {
  const p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } }), codigo = await p.codigo();
  let r; for (let i = 0; i < 30 && r?.status !== 429; i++) r = i % 2 ? await p.ir(null, { codigo: 'ZZZZ-ZZZZ-ZZZZ' }, p.fora) : await p.formulario(p.fora, '/entrar/criar', { codigo: 'ZZZZ-ZZZZ-ZZZZ', usuario: 'ana', senha: SENHA });
  assert.equal(r.status, 429); assert.equal((await p.ir(null, { codigo }, p.fora)).status, 429, 'nem o certo, até passar');
});

// Quem criou a conta com o Google não tem senha: o que pede uma cria ali, se a pessoa acabou de entrar.
for (const supervisor of ['desktop', 'docker']) test(`só com o Google, sem senha (${supervisor}): criar senha, Age sozinho e desligar o Google`, async (t) => {
  const fora = supervisor === 'docker', p = await subir(t, { supervisor, ...(fora && { env: { PAINEL_DOMINIO: DOMINIO } }) }), por = fora ? p.fora : p.pedir;
  const r = await p.contaDoGoogle(fora ? '' : await p.sessao(), por, fora ? { codigo: await p.codigo() } : {}); assert.equal(r.status, 303, r.texto.slice(0, 200));
  const ana = await p.dentro(pote(r.cookies, 'painel_sessao'), por), perfil = await ana.perfil(); assert.equal(perfil.semSenha, true); assert.equal(perfil.temSenha, false); assert.deepEqual(perfil.google, { email: 'ana@gmail.com' });
  assert.equal(usuarioDaPessoa(p.raiz, 'ana'), 'ana@gmail.com'); assert.match((await por('/entrar')).texto, /name="senha"/, 'a porta não conta que não há senha'); semSessao(await p.formulario(por, '/entrar', { usuario: 'ana@gmail.com', senha: '' }), 401);
  p.relogio.agora += 6 * MINUTO;
  for (const [rota, corpo] of [['/api/perfil/senha', { nova: SENHA }], ['/api/agentes/autonomia', { id: 'revy', autonomia: 'sozinho', senha: SENHA }], ['/api/perfil/google-desligar', { senha: SENHA }], ['/api/perfil/google', {}]]) { const x = await ana.post(rota, corpo); assert.equal(x.status, 403, rota); assert.equal(x.d.codigo, 'entre-de-novo'); assert.equal(x.d.erro, 'Por segurança, saia e entre de novo com o Google.'); }
  assert.deepEqual(lerSenhas(p.raiz), {});
  // Entrou de novo com o Google: vale como prova, e desligar pede uma senha nova para a instalação não ficar sem dono.
  const de = await por('/entrar/google'), nova = await p.dentro(pote((await p.voltar(await p.passear(de.vai), de, '', por)).cookies, 'painel_sessao'), por);
  for (const senha of [undefined, '', 'curta']) assert.equal((await nova.post('/api/perfil/google-desligar', { senha })).status, 400); assert.equal((await nova.perfil()).google.email, 'ana@gmail.com', 'nada mudou');
  const fim = await nova.post('/api/perfil/google-desligar', { senha: SENHA }); assert.equal(fim.status, 200, fim.texto); assert.deepEqual(fim.d, { google: { email: null }, usuario: 'ana@gmail.com' });
  assert.equal(semConta(p.raiz), false); assert.equal(await ana.status(), 401, 'os outros aparelhos saem'); assert.equal(await nova.status(), 200); assert.equal((await nova.perfil()).semSenha, undefined);
  assert.equal((await p.formulario(por, '/entrar', { usuario: 'ana@gmail.com', senha: SENHA })).status, 303);
});

test('ligar o Google sem ter senha: não pede nem cria uma, só a entrada recente', async (t) => {
  const p = await subir(t), ana = await p.entrar(), r = await ana.post('/api/perfil/google', {}); assert.equal(r.status, 200, r.texto);
  assert.equal((await p.voltar(await p.passear(r.d.url), r, ana.cookie)).vai, '/perfil?google=ligado'); assert.deepEqual(lerSenhas(p.raiz), {}); assert.equal(semConta(p.raiz), false);
  // O Age sozinho cria a senha ali, como na instalação sem conta.
  assert.equal((await ana.post('/api/agentes/autonomia', { id: 'revy', autonomia: 'sozinho', senha: SENHA })).status, 200); assert.equal(quemEntra(p.raiz, 'ana', SENHA), 'ana');
  definirSenha(p.raiz, 'ana', 'outra-senha-boa'); assert.ok(!existsSync(arquivoConexao(p.raiz, 'conta')) || !readFileSync(arquivoConexao(p.raiz, 'conta'), 'utf8').includes('senha'));
});

// ---- pelo app de desktop: a ida é no navegador do computador, a volta é um bilhete para a janela do app ----
const segredoDoApp = () => { const segredo = randomBytes(32).toString('base64url'); return { segredo, app: { app_porta: '45678', app_prova: hashDaProva(segredo) } }; };
async function noNavegador(p, ir, por = p.pedir) {
  const u = new URL(ir), pagina = await por(u.pathname); assert.equal(pagina.status, 200); const ida = await p.formulario(por, u.pathname, Object.fromEntries(new URLSearchParams(u.hash.slice(1))));
  if (!doHtml(ida.texto)) return ida;
  const volta = await p.voltar(await p.passear(doHtml(ida.texto)), ida, '', por); return { ...volta, app: doHtml(volta.texto) };
}
test('pelo app: as três idas saem pelo navegador e voltam num bilhete que só o segredo do app abre', async (t) => {
  const p = await subir(t), cookie = await p.sessao(), { segredo, app } = segredoDoApp();
  const ida = await p.ir(`${cookie}; painel_destino=/configuracoes`, app); assert.equal(ida.status, 200); const { ir } = JSON.parse(ida.texto); assert.match(ir, /^http:\/\/localhost:\d+\/entrar\/google\/app#passe=[\w-]+\.[\w-]+$/); assert.equal(ida.cookies.length, 0);
  const volta = await noNavegador(p, ir); semSessao(volta, 200); const url = new URL(volta.app); assert.equal(url.origin, 'http://127.0.0.1:45678'); assert.equal(url.pathname, `/${app.app_prova}`);
  const bilhete = url.searchParams.get('bilhete'); assert.match(bilhete, /^[\w-]{43}$/);
  assert.equal(lerGoogle(p.raiz).contas.ana.email, 'ana@gmail.com');
  const entrou = await p.trocar(`${bilhete}.${segredo}`); assert.equal(entrou.status, 303); assert.equal(entrou.vai, '/configuracoes'); assert.ok(pote(entrou.cookies, 'painel_sessao')); semSessao(await p.trocar(`${bilhete}.${segredo}`), 401);
  const repetido = await noNavegador(p, ir); assert.equal(repetido.status, 400); assert.match(repetido.texto, /Essa entrada venceu/);
  // Entrar: sem o segredo do app, o bilhete não abre nada, e se perde.
  const entrar = async () => { const s = segredoDoApp(), r = JSON.parse((await p.ir(null, s.app)).texto); return { ...s, bilhete: new URL((await noNavegador(p, r.ir)).app).searchParams.get('bilhete') }; };
  const um = await entrar(); for (const tentativa of [um.bilhete, `${um.bilhete}.${segredoDoApp().segredo}`, `${um.bilhete}.${um.segredo}`]) semSessao(await p.trocar(tentativa), 401);
  const dois = await entrar(); p.relogio.agora += 61_000; semSessao(await p.trocar(`${dois.bilhete}.${dois.segredo}`), 401);
  const tres = await entrar(); assert.equal((await p.trocar(`${tres.bilhete}.${tres.segredo}`)).vai, '/');
  // Desistiu: o app fica sabendo.
  p.google.desistir = true; const s = segredoDoApp(), d = await noNavegador(p, JSON.parse((await p.ir(null, s.app)).texto).ir); assert.equal(new URL(d.app).search, '?erro=cancelou');
});

test('pelo app: ligar no Meu perfil, e o que o servidor recusa responde em JSON', async (t) => {
  const p = await subir(t), ana = await p.entrar(), { segredo, app } = segredoDoApp(), r = await ana.post('/api/perfil/google', app); assert.equal(r.status, 200); assert.equal(r.cookies.length, 0);
  const url = new URL((await noNavegador(p, r.d.ir)).app), entrou = await p.trocar(`${url.searchParams.get('bilhete')}.${segredo}`); assert.equal(entrou.vai, '/perfil?google=ligado'); assert.equal((await ana.perfil()).google.email, 'ana@gmail.com');
  // Outra conta na porta: o navegador diz, e o app não recebe bilhete.
  p.google.conta = { ...CONTA, sub: '999' }; const n = await noNavegador(p, JSON.parse((await p.ir(null, segredoDoApp().app)).texto).ir); assert.equal(n.status, 403); assert.equal(n.app, undefined); assert.match(n.texto, /Volte para o Revy Agents.*Essa conta do Google não abre este painel/s);
  // Porta e prova fora do lugar não contam como app: um endereço qualquer não vira destino.
  for (const torto of [{ app_porta: '80' }, { app_porta: '99999' }, { app_porta: '4567.8' }, { app_porta: 'evil.com' }, { app_prova: 'x' }, { app_prova: `${'a'.repeat(63)}/` }]) { const x = await p.ir(null, { ...app, ...torto }); assert.ok(new URL(doHtml(x.texto)).pathname === '/google', JSON.stringify(torto)); }
  for (const passe of ['', 'x', 'a.b', new URLSearchParams(new URL(r.d.ir).hash.slice(1)).get('passe').replace(/^./, 'x')]) { const x = await p.formulario(p.pedir, '/entrar/google/app', { passe }); assert.equal(x.status, 400); assert.equal(x.cookies.length, 0); }
  semSessao(await p.formulario(p.pedir, '/entrar/google/app', { passe: 'x' }, { origin: 'https://ruim.com' }), 403);
  const q = await subir(t), c = await q.sessao(); q.relogio.agora += 6 * MINUTO; const tarde = await q.ir(c, segredoDoApp().app); assert.equal(tarde.status, 403); assert.equal(JSON.parse(tarde.texto).codigo, 'entre-de-novo');
  const d = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } }); assert.match(JSON.parse((await d.ir(null, { ...app, codigo: 'ZZZZ-ZZZZ-ZZZZ' }, d.fora)).texto).erro, /Este código não vale/);
  assert.match(JSON.parse((await d.ir(null, { ...app, codigo: await d.codigo() }, d.fora)).texto).ir, new RegExp(`^https://${DOMINIO}/entrar/google/app#passe=`));
});
