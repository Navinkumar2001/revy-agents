// A porta do painel vista de fora: continuar com Google de ponta a ponta (o painel, o endereço do meio de entrar/ e um Google de mentira,
// cada um no seu HTTP), ligar e desligar a conta, a página de senha esquecida e o limite de tentativas com o painel aberto na internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { criarLimites } from './limite-entrada.mjs';
import { configDoGoogle } from './google-login.mjs';
import { CLIENTE, CONTA, criarGoogle, ouvir } from './teste/google-de-mentira.mjs';
import { servirEntrar } from '../../entrar/local.mjs';
import { arquivoConexao, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const SENHA = 'senha-da-ana-123', FORM = 'application/x-www-form-urlencoded';
const DOMINIO = 'painel.exemplo.com.br', FORA = { host: DOMINIO, 'cf-connecting-ip': '203.0.113.9' }, RETORNO = `https://${DOMINIO}/entrar/google/retorno`;

// O fetch não deixa mandar outro Host: o pedido vai pelo http do Node, como o cloudflared faz.
async function pedir(porta, caminho, { metodo = 'GET', cabecalhos = {}, corpo } = {}) {
  const { request } = await import('node:http');
  return new Promise((ok, falha) => {
    const r = request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: cabecalhos }, (res) => {
      const partes = []; res.on('data', (d) => partes.push(d));
      res.on('end', () => ok({ status: res.statusCode, vai: res.headers.location, cookies: res.headers['set-cookie'] ?? [], cabecalhos: res.headers, texto: Buffer.concat(partes).toString('utf8') }));
    });
    r.on('error', falha); r.end(corpo);
  });
}
const pote = (cookies, nome) => cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith(`${nome}=`) || c.startsWith(`__Host-${nome}=`));
const doHtml = (html) => /http-equiv="refresh" content="0;url=([^"]+)"/.exec(html)?.[1].replace(/&#38;|&amp;/g, '&');

async function subir(t, env = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'entrada-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true }, caio: {} }));
  definirSenha(raiz, 'ana', SENHA); definirSenha(raiz, 'bia', 'senha-da-bia-123');
  const relogio = { agora: Date.parse('2026-12-24T12:00:00Z') }, agora = () => relogio.agora, google = criarGoogle({ agora });
  const entrar = await ouvir(t, servirEntrar({ cliente: CLIENTE }));
  const s = criarServidor({ raiz, senha: 'x', env: { PAINEL_DOMINIO: DOMINIO, REVY_GOOGLE_ENTRADA: `http://127.0.0.1:${entrar}`, REVY_GOOGLE_CLIENTE: CLIENTE, ...env }, agora, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscarGoogle: google.buscar });
  const porta = await ouvir(t, s);
  const http = (caminho, o = {}) => pedir(porta, caminho, { ...o, cabecalhos: { ...FORA, ...o.cabecalhos } });
  const comSenha = (usuario, senha, cabecalhos = {}) => http('/entrar', { metodo: 'POST', cabecalhos: { 'content-type': FORM, ...cabecalhos }, corpo: new URLSearchParams({ usuario, senha }).toString() });
  const dentro = async (usuario = 'ana', senha = SENHA) => {
    const cookie = pote((await comSenha(usuario, senha)).cookies, 'painel_sessao');
    const { csrf } = JSON.parse((await http('/api/perfil', { cabecalhos: { cookie } })).texto);
    return { cookie, post: (rota, corpo) => http(rota, { metodo: 'POST', cabecalhos: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, corpo: JSON.stringify(corpo) }), perfil: async () => JSON.parse((await http('/api/perfil', { cabecalhos: { cookie } })).texto).google };
  };
  // Do endereço da ida até o que o endereço do meio devolve: a página que confirma o painel, o Google, e o que vem depois do #.
  const passear = async (ida) => {
    const { pathname, search, searchParams } = new URL(ida), host = `127.0.0.1:${entrar}`, pagina = await pedir(entrar, pathname + search); assert.equal(pagina.status, 200, 'pergunta se é este painel');
    const sim = await pedir(entrar, '/google', { metodo: 'POST', cabecalhos: { 'content-type': FORM, origin: `http://${host}` }, corpo: searchParams.toString() });
    const noGoogle = new URL(doHtml(sim.texto)); assert.equal(noGoogle.origin, 'https://accounts.google.com');
    const volta = await pedir(entrar, '/google/retorno', { metodo: 'POST', cabecalhos: { 'content-type': FORM, origin: 'https://accounts.google.com', cookie: pote(sim.cookies, '__Host-paineis') }, corpo: new URLSearchParams(google.responder(noGoogle.searchParams)).toString() });
    if (volta.status !== 303) return volta;
    const url = new URL(volta.vai); assert.equal(url.origin + url.pathname, RETORNO); assert.equal(url.search, '');
    return Object.fromEntries(new URLSearchParams(url.hash.slice(1)));
  };
  // O POST que a página da volta faz com o que veio depois do #.
  const entregar = (campos, cookies, sessao = '', cabecalhos = {}) => http('/entrar/google/retorno', { metodo: 'POST', cabecalhos: { 'content-type': FORM, origin: `https://${DOMINIO}`, cookie: [pote(cookies, 'painel_google'), sessao].filter(Boolean).join('; '), ...cabecalhos }, corpo: new URLSearchParams(campos).toString() });
  const voltar = async (ida, cookies, mais = {}, sessao = '') => entregar({ ...await passear(ida), ...mais }, cookies, sessao);
  const ligar = async (eu, senha = SENHA) => { const r = await eu.post('/api/perfil/google', { senha }); return voltar(JSON.parse(r.texto).url, r.cookies, {}, eu.cookie); };
  return { raiz, http, comSenha, dentro, passear, entregar, voltar, ligar, google, relogio };
}

test('ligar no perfil e entrar com Google, de ponta a ponta', async (t) => {
  const p = await subir(t);
  assert.doesNotMatch((await p.http('/entrar')).texto, /Continuar com Google/, 'sem conta ligada não há botão na porta');
  const ana = await p.dentro();
  assert.deepEqual(await ana.perfil(), { email: null });
  const volta = await p.ligar(ana);
  assert.equal(volta.status, 303); assert.equal(volta.vai, '/perfil?google=ligado');
  assert.deepEqual(await ana.perfil(), { email: 'ana@gmail.com' });

  assert.match((await p.http('/entrar')).texto, /href="\/entrar\/google"/);
  const ida = await p.http('/entrar/google'); assert.equal(ida.status, 302);
  const q = new URL(ida.vai).searchParams; assert.equal(q.get('volta'), RETORNO); assert.match(q.get('estado'), /^[\w-]{43}$/); assert.match(q.get('desafio'), /^[\w-]{43}$/); assert.equal([...q.keys()].join(), 'volta,estado,desafio,idioma');
  assert.match(ida.cookies[0], /^painel_google=.+; HttpOnly; SameSite=Lax; Path=\/entrar\/google; Max-Age=600; Secure$/);
  const trazido = await p.passear(ida.vai), entrou = await p.entregar(trazido, ida.cookies);
  assert.equal(p.google.pedidos.at(-1).nonce, createHash('sha256').update(`${RETORNO}\n${q.get('desafio')}`).digest('base64url'));
  assert.equal(entrou.status, 303); assert.equal(entrou.vai, '/');
  assert.ok(entrou.cookies.some((c) => /^painel_google=;.*Max-Age=0/.test(c)), 'o cookie da ida sai');
  const sessao = pote(entrou.cookies, 'painel_sessao');
  assert.equal((await p.http('/api/perfil', { cabecalhos: { cookie: sessao } })).status, 200);
  // Quem guardou o cookie e o token não entra de novo com eles.
  const outra = await p.entregar(trazido, ida.cookies); assert.equal(outra.status, 400); assert.ok(!pote(outra.cookies, 'painel_sessao'));

  const guardado = arquivoConexao(p.raiz, 'google-login'); assert.deepEqual(JSON.parse(await readFile(guardado, 'utf8')), { contas: { ana: { sub: CONTA.sub, email: 'ana@gmail.com' } } });
  if (process.platform !== 'win32') assert.equal((await stat(guardado)).mode & 0o777, 0o600);
  assert.equal((await p.comSenha('ana@gmail.com', SENHA)).status, 303, 'o email da conta vale no lugar do usuário');
});

test('a página da volta: o que vem depois do # não passa pelo servidor, e ela nada diz por GET', async (t) => {
  const p = await subir(t);
  for (const caminho of ['/entrar/google/retorno', '/entrar/google/app']) {
    const r = await p.http(caminho); assert.equal(r.status, 200); assert.equal(r.cookies.length, 0); assert.match(r.texto, /<form id="trazido" method="post" hidden>/); assert.equal(r.cabecalhos['cache-control'], 'no-store');
    assert.equal((await p.http(caminho, { metodo: 'PUT' })).status, 405);
  }
});

test('a volta que não é daquele navegador, daquela hora ou daquela entrada não abre nada', async (t) => {
  const p = await subir(t); await p.ligar(await p.dentro());
  const comecar = () => p.http('/entrar/google');
  const recusada = (r, status, texto) => { assert.equal(r.status, status, r.texto.slice(0, 80)); assert.ok(!pote(r.cookies, 'painel_sessao'), 'sem sessão'); assert.match(r.texto, texto); if (status !== 403 || !/Origem/.test(r.texto)) assert.ok(r.cookies.some((c) => /^painel_google=;.*Max-Age=0/.test(c)), 'a ida acabou'); };
  let ida = await comecar(), trazido = await p.passear(ida.vai);
  recusada(await p.entregar(trazido, []), 400, /Essa entrada venceu/);
  recusada(await p.entregar({ ...trazido, estado: 'e'.repeat(43) }, ida.cookies), 400, /Essa entrada venceu/);
  recusada(await p.entregar({ id_token: trazido.id_token }, ida.cookies), 400, /Essa entrada venceu/);
  for (const cabecalhos of [{ origin: 'https://ruim.com' }, { origin: 'null' }, { origin: 'null', 'sec-fetch-site': 'cross-site' }]) recusada(await p.entregar(trazido, ida.cookies, '', cabecalhos), 403, /Origem não permitida/);
  const [nome, valor] = pote(ida.cookies, 'painel_google').split('=');
  const falso = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(valor.split('.')[0], 'base64url')), intencao: 'ligar', pessoa: 'bia' })).toString('base64url');
  recusada(await p.entregar(trazido, [`${nome}=${falso}.${valor.split('.')[1]}`]), 400, /Essa entrada venceu/);
  // O token de outra entrada deste painel, com o cookie e o estado desta.
  const outraIda = await comecar(), outro = await p.passear(outraIda.vai);
  recusada(await p.entregar({ ...outro, estado: trazido.estado }, ida.cookies), 502, /O Google não confirmou a sua conta/);
  // Um token de verdade, feito para outro painel com o mesmo desafio.
  const { desafio } = Object.fromEntries(new URL(ida.vai).searchParams), alheio = p.google.token({ nonce: createHash('sha256').update(`https://ruim.com/entrar/google/retorno\n${desafio}`).digest('base64url') });
  recusada(await p.entregar({ ...trazido, id_token: alheio }, ida.cookies), 502, /O Google não confirmou a sua conta/);
  p.relogio.agora += 11 * 60_000;
  recusada(await p.entregar(trazido, ida.cookies), 400, /Essa entrada venceu/);
  for (const [mudar, texto] of [[{ aud: 'outra' }, /não confirmou/], [{ iss: 'https://exemplo.com' }, /não confirmou/], [{ email_verified: false }, /não confirmou/], [{ sub: undefined }, /não confirmou/], [{ exp: 1 }, /relógio do computador/], [{ iat: 1 }, /relógio do computador/]]) {
    ida = await comecar(); p.google.mudar = mudar; recusada(await p.voltar(ida.vai, ida.cookies), 502, texto);
  }
  p.google.mudar = {}; p.relogio.agora += 61_000;
  p.google.cabecalho = { alg: 'none' }; ida = await comecar(); recusada(await p.voltar(ida.vai, ida.cookies), 502, /não confirmou/); p.google.cabecalho = {};
  // Conta que ninguém ligou, mesmo com o email da dona: vale o número da conta.
  p.google.conta = { ...CONTA, sub: '999999999' }; ida = await comecar();
  recusada(await p.voltar(ida.vai, ida.cookies), 403, /Essa conta do Google não abre este painel/); p.google.conta = CONTA;
  // Desistiu na tela do Google: volta para a porta, sem erro.
  p.google.desistir = true; ida = await comecar();
  const desistiu = await p.voltar(ida.vai, ida.cookies); assert.equal(desistiu.status, 303); assert.equal(desistiu.vai, '/entrar'); p.google.desistir = false;
  // Sem o Google para dar as chaves, ninguém entra; quando ele volta, entra.
  p.google.falha = new TypeError('fetch failed'); p.relogio.agora += 2 * 3600_000; ida = await comecar(); recusada(await p.voltar(ida.vai, ida.cookies), 502, /O Google não respondeu/);
  p.google.falha = null; ida = await comecar(); assert.equal((await p.voltar(ida.vai, ida.cookies)).vai, '/');
});

test('token falso não faz o painel conferir assinatura sem parar', async (t) => {
  const p = await subir(t); await p.ligar(await p.dentro()); p.google.mudar = { aud: 'outra' };
  const uma = async () => { const ida = await p.http('/entrar/google'); return p.voltar(ida.vai, ida.cookies); };
  for (let i = 0; i < 10; i++) assert.equal((await uma()).status, 502);
  p.google.mudar = {}; assert.equal((await uma()).status, 429); p.relogio.agora += 61_000; assert.equal((await uma()).vai, '/');
});

test('ligar pede a senha e a mesma pessoa na volta', async (t) => {
  const p = await subir(t), ana = await p.dentro(), bia = await p.dentro('bia', 'senha-da-bia-123');
  for (const senha of ['errada', undefined]) { const r = await ana.post('/api/perfil/google', { senha }); assert.equal(r.status, 400); assert.match(JSON.parse(r.texto).erro, /senha atual não confere/); assert.equal(r.cookies.length, 0); }
  // A ida da Ana, com a sessão da Bia (ou sem sessão) na volta, não liga nada. Vencida, quem segue dentro volta ao perfil.
  for (const sessao of [bia.cookie, '']) { const r = await ana.post('/api/perfil/google', { senha: SENHA }); assert.equal((await p.voltar(JSON.parse(r.texto).url, r.cookies, {}, sessao)).vai, '/perfil?google=falhou'); }
  assert.equal((await ana.perfil()).email, null);
  // A mesma conta Google não abre dois perfis.
  assert.equal((await p.ligar(ana)).vai, '/perfil?google=ligado'); assert.equal((await p.ligar(bia, 'senha-da-bia-123')).vai, '/perfil?google=ocupada');
  p.google.conta = { ...CONTA, sub: '222222' }; p.google.mudar = { exp: 1 }; assert.equal((await p.ligar(bia, 'senha-da-bia-123')).vai, '/perfil?google=relogio');
  p.google.mudar = {}; p.google.desistir = true; assert.equal((await p.ligar(bia, 'senha-da-bia-123')).vai, '/perfil');
});

test('desligar pede a senha, tira os outros aparelhos e fecha a porta do Google', async (t) => {
  const p = await subir(t), ana = await p.dentro(); await p.ligar(ana);
  const ida = await p.http('/entrar/google'), outro = pote((await p.voltar(ida.vai, ida.cookies)).cookies, 'painel_sessao');
  const sessao = async (cookie) => (await p.http('/api/perfil', { cabecalhos: { cookie } })).status;
  assert.equal((await ana.post('/api/perfil/google-desligar', { senha: 'errada' })).status, 400); assert.equal(await sessao(outro), 200);
  const r = await ana.post('/api/perfil/google-desligar', { senha: SENHA }); assert.equal(r.status, 200); assert.deepEqual(JSON.parse(r.texto), { google: { email: null }, usuario: 'ana@gmail.com' });
  assert.equal(await sessao(outro), 401); assert.equal(await sessao(ana.cookie), 200); assert.equal((await p.comSenha('ana@gmail.com', SENHA)).status, 303, 'o email que a pessoa digitava segue valendo');
  assert.equal((await p.http('/entrar/google')).vai, '/entrar'); assert.doesNotMatch((await p.http('/entrar')).texto, /Continuar com Google/);
  // Quem deixou de ser dono não entra pelo Google, mesmo com a conta ligada.
  await p.ligar(ana); const de = await p.http('/entrar/google');
  await writeFile(arquivoPessoas(p.raiz), JSON.stringify({ ana: {}, bia: { dono: true } }));
  assert.equal((await p.voltar(de.vai, de.cookies)).status, 403);
});

test('instalação de antes, com a chave do Google Cloud no arquivo: a conta segue entrando, e a chave some na próxima gravação', async (t) => {
  const p = await subir(t), arquivo = arquivoConexao(p.raiz, 'google-login'), app = { id: CLIENTE, segredo: 'GOCSPX-segredo-de-teste-01' };
  await mkdir(join(arquivo, '..'), { recursive: true }); await writeFile(arquivo, JSON.stringify({ app, contas: { ana: { sub: CONTA.sub, email: 'ana@gmail.com' } } }));
  const ida = await p.http('/entrar/google'); assert.equal((await p.voltar(ida.vai, ida.cookies)).vai, '/');
  const bia = await p.dentro('bia', 'senha-da-bia-123'); p.google.conta = { ...CONTA, sub: '222222', email: 'bia@gmail.com' }; assert.equal((await p.ligar(bia, 'senha-da-bia-123')).vai, '/perfil?google=ligado');
  const depois = JSON.parse(await readFile(arquivo, 'utf8')); assert.deepEqual(Object.keys(depois), ['contas']); assert.deepEqual(Object.keys(depois.contas), ['ana', 'bia']);
});

test('sem cliente do Google não há botão nem ida; o cliente e o endereço do meio vêm do ambiente', async (t) => {
  const p = await subir(t, { REVY_GOOGLE_CLIENTE: 'torto' }), ana = await p.dentro(), arquivo = arquivoConexao(p.raiz, 'google-login');
  assert.equal(await ana.perfil(), undefined); assert.equal((await ana.post('/api/perfil/google', { senha: SENHA })).status, 400);
  await writeFile(arquivo, JSON.stringify({ contas: { ana: { sub: CONTA.sub, email: 'ana@gmail.com' } } }));
  assert.doesNotMatch((await p.http('/entrar')).texto, /Continuar com Google/); assert.equal((await p.http('/entrar/google')).vai, '/entrar');
  assert.deepEqual(await ana.perfil(), { email: 'ana@gmail.com' }, 'a que já estava ligada aparece, para poder desligar'); assert.equal((await ana.post('/api/perfil/google-desligar', { senha: SENHA })).status, 200);
  const com = (REVY_GOOGLE_ENTRADA) => configDoGoogle({ REVY_GOOGLE_CLIENTE: CLIENTE, REVY_GOOGLE_ENTRADA })?.entrada;
  assert.equal(com(''), 'https://entrar.revyapp.com.br'); assert.equal(com('https://entrar.outra.com/x'), 'https://entrar.outra.com'); assert.equal(com('http://127.0.0.1:8788'), 'http://127.0.0.1:8788');
  for (const ruim of ['http://entrar.outra.com', 'x', 'ftp://a.com']) assert.equal(com(ruim), undefined, ruim);
});

test('senha esquecida: diz o comando da instalação e não diz quem é o dono', async (t) => {
  const p = await subir(t), r = await p.http('/entrar/esqueci');
  assert.equal(r.status, 200); assert.match(r.texto, /<code>node ops\/pessoas\/senha\.mjs definir USUARIO<\/code>/); assert.doesNotMatch(r.texto, /\bana\b/);
  assert.match((await p.http('/entrar/esqueci?idioma=en')).texto, /Change the password on your server/);
  assert.equal((await p.http('/entrar/outra')).vai, '/entrar');
  assert.equal((await p.http('/entrar/esqueci', { metodo: 'POST' })).status, 405);
});

test('senha errada de fora não tranca quem já entrou neste navegador, nem a confirmação de quem está dentro', async (t) => {
  const p = await subir(t), primeira = await p.comSenha('ana', SENHA), aparelho = pote(primeira.cookies, 'painel_aparelho');
  assert.match(primeira.cookies.find((c) => c.startsWith('painel_aparelho')), /HttpOnly; SameSite=Lax; .*Secure/);
  const de = (n) => ({ 'cf-connecting-ip': `198.51.100.${n}` });
  // Trinta erros vindos de lugares diferentes: a conta fecha para navegador novo, e a pessoa segue entrando do dela.
  for (let i = 0; i < 30; i++) assert.equal((await p.comSenha('ana', 'errada', de(i))).status, 401);
  assert.equal((await p.comSenha('ana', SENHA, de(99))).status, 429);
  assert.equal((await p.comSenha('ana', SENHA, { ...de(99), cookie: aparelho })).status, 303);
  assert.equal((await p.comSenha('ana', SENHA, { ...de(99), cookie: 'painel_aparelho=inventado' })).status, 429);
  const { cookie } = { cookie: pote(primeira.cookies, 'painel_sessao') }, { csrf } = JSON.parse((await p.http('/api/perfil', { cabecalhos: { cookie } })).texto);
  const trocar = (atual) => p.http('/api/perfil/senha', { metodo: 'POST', cabecalhos: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, corpo: JSON.stringify({ atual, nova: 'outra-senha-da-ana' }) });
  for (let i = 0; i < 5; i++) assert.equal((await trocar('errada')).status, 400);
  assert.equal((await trocar(SENHA)).status, 429, 'quem está dentro também tem limite');
  p.relogio.agora += 61_000; assert.equal((await trocar(SENHA)).status, 200);
  // Trocada a senha, o navegador deixa de ser conhecido; passados dez minutos a conta abre para todos.
  assert.equal((await p.comSenha('ana', 'outra-senha-da-ana', { ...de(99), cookie: aparelho })).status, 429);
  p.relogio.agora += 10 * 60_000; assert.equal((await p.comSenha('ana', 'outra-senha-da-ana', de(99))).status, 303);
});

// Cada tentativa custa ~100 ms de processador (scrypt), com o painel parado: quem tem muitos /64 não pode mandar quantas quiser.
test('IPv6: trocar de /64 e de usuário a cada tentativa não foge do limite; outra rede e o navegador conhecido seguem entrando', () => {
  const limites = criarLimites({ agora: () => 1_000_000 });
  let passaram = 0;
  for (let i = 0; i < 500; i++) {
    const r = limites.entrar(`u${i}`, `2001:db8:aa:${i.toString(16)}::1`, false);
    if (limites.cheio(r)) continue;
    passaram++; limites.errou(r);
  }
  assert.equal(passaram, 60);
  assert.equal(limites.cheio(limites.entrar('ana', '2001:db8:bb::1', false)), false);
  assert.equal(limites.cheio(limites.entrar('ana', '2001:db8:aa::1', true)), false);
  // Em IPv4 não há bloco a somar: vizinhos são outras pessoas.
  for (let i = 0; i < 100; i++) limites.errou(limites.entrar(`v${i}`, `198.51.100.${i}`, false));
  assert.equal(limites.cheio(limites.entrar('ana', '198.51.100.200', false)), false);
});
