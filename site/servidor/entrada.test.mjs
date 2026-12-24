// A porta do painel vista de fora: entrar com Google de ponta a ponta com um Google de mentira, ligar e desligar a conta com a
// senha, a página de senha esquecida e o limite de tentativas com o painel aberto na internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { criarLimites } from './limite-entrada.mjs';
import { arquivoConexao, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com', SEGREDO = 'GOCSPX-segredo-de-teste-01', SENHA = 'senha-da-ana-123';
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
const pote = (cookies, nome) => cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith(`${nome}=`));

async function subir(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'entrada-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true }, bia: { dono: true }, caio: {} }));
  definirSenha(raiz, 'ana', SENHA); definirSenha(raiz, 'bia', 'senha-da-bia-123');
  const relogio = { agora: Date.parse('2026-12-24T12:00:00Z') }, trocas = [];
  // O Google de mentira: confere o que o painel manda e devolve o id_token que o teste pedir.
  const google = { conta: { sub: '1098765432101', email: 'Ana@gmail.com', email_verified: true }, mudar: {}, ida: null, resposta: null };
  const buscarGoogle = async (url, o) => {
    const c = Object.fromEntries(new URLSearchParams(o.body)); trocas.push({ url, redirect: o.redirect, ...c });
    if (google.resposta) return google.resposta;
    if (createHash('sha256').update(c.code_verifier).digest('base64url') !== google.ida.get('code_challenge')) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const token = { iss: 'https://accounts.google.com', aud: ID, exp: relogio.agora / 1000 + 3600, nonce: google.ida.get('nonce'), ...google.conta, ...google.mudar };
    return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(token)).toString('base64url')}.y` });
  };
  const s = criarServidor({ raiz, senha: 'x', env: { PAINEL_DOMINIO: DOMINIO }, agora: () => relogio.agora, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, buscarGoogle });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const porta = s.address().port;
  const http = (caminho, o = {}) => pedir(porta, caminho, { ...o, cabecalhos: { ...FORA, ...o.cabecalhos } });
  const comSenha = (usuario, senha, cabecalhos = {}) => http('/entrar', { metodo: 'POST', cabecalhos: { 'content-type': 'application/x-www-form-urlencoded', ...cabecalhos }, corpo: new URLSearchParams({ usuario, senha }).toString() });
  const dentro = async (usuario = 'ana', senha = SENHA) => {
    const cookie = pote((await comSenha(usuario, senha)).cookies, 'painel_sessao');
    const { csrf } = JSON.parse((await http('/api/perfil', { cabecalhos: { cookie } })).texto);
    return { cookie, post: (rota, corpo) => http(rota, { metodo: 'POST', cabecalhos: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, corpo: JSON.stringify(corpo) }), perfil: async () => JSON.parse((await http('/api/perfil', { cabecalhos: { cookie } })).texto).google };
  };
  // O que o navegador faz na tela do Google: guarda o cookie da ida e volta com o código e o mesmo `state`.
  const voltar = async (ida, cookies, mais = {}, sessao = '') => {
    google.ida = new URL(ida).searchParams;
    const q = new URLSearchParams({ code: 'codigo-1', state: google.ida.get('state'), ...mais });
    return http(`/entrar/google/retorno?${q}`, { cabecalhos: { cookie: [pote(cookies, 'painel_google'), sessao].filter(Boolean).join('; ') } });
  };
  const chave = (web = {}) => JSON.stringify({ web: { client_id: ID, client_secret: SEGREDO, redirect_uris: [RETORNO], ...web } });
  const ligar = async (eu) => { const r = await eu.post('/api/perfil/google', { senha: SENHA, chave: chave() }); return voltar(JSON.parse(r.texto).url, r.cookies, {}, eu.cookie); };
  return { raiz, http, comSenha, dentro, voltar, chave, ligar, google, trocas, relogio };
}

test('ligar no perfil e entrar com Google, de ponta a ponta', async (t) => {
  const p = await subir(t);
  assert.doesNotMatch((await p.http('/entrar')).texto, /Entrar com Google/, 'sem chave não há botão');
  const ana = await p.dentro();
  assert.deepEqual(await ana.perfil(), { email: null, chave: false, retorno: RETORNO });
  const volta = await p.ligar(ana);
  assert.equal(volta.status, 303); assert.equal(volta.vai, '/perfil?google=ligado');
  assert.deepEqual(await ana.perfil(), { email: 'ana@gmail.com', chave: true, retorno: RETORNO });
  assert.equal(p.trocas[0].url, 'https://oauth2.googleapis.com/token'); assert.equal(p.trocas[0].redirect, 'error');
  assert.equal(p.trocas[0].redirect_uri, RETORNO); assert.equal(p.trocas[0].client_secret, SEGREDO);

  assert.match((await p.http('/entrar')).texto, /href="\/entrar\/google"/);
  const ida = await p.http('/entrar/google'); assert.equal(ida.status, 302);
  const url = new URL(ida.vai);
  assert.equal(url.origin, 'https://accounts.google.com'); assert.equal(url.searchParams.get('scope'), 'openid email'); assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(!ida.vai.includes(SEGREDO));
  assert.match(ida.cookies[0], /^painel_google=.+; HttpOnly; SameSite=Lax; Path=\/entrar\/google; Max-Age=600; Secure$/);
  const entrou = await p.voltar(ida.vai, ida.cookies);
  assert.equal(entrou.status, 303); assert.equal(entrou.vai, '/');
  assert.ok(entrou.cookies.some((c) => /^painel_google=;.*Max-Age=0/.test(c)), 'a ida vale uma vez');
  const sessao = pote(entrou.cookies, 'painel_sessao');
  assert.equal((await p.http('/api/perfil', { cabecalhos: { cookie: sessao } })).status, 200);

  // O segredo fica só no disco, e o email da conta ligada passa a valer no lugar do usuário.
  const guardado = arquivoConexao(p.raiz, 'google-login');
  assert.ok((await readFile(guardado, 'utf8')).includes(SEGREDO));
  if (process.platform !== 'win32') assert.equal((await stat(guardado)).mode & 0o777, 0o600);
  assert.ok(!(await p.http('/api/perfil', { cabecalhos: { cookie: sessao } })).texto.includes(SEGREDO));
  assert.equal((await p.comSenha('ana@gmail.com', SENHA)).status, 303);
});

test('a volta do Google que não é daquele navegador, daquela hora ou daquela chave não abre nada', async (t) => {
  const p = await subir(t); await p.ligar(await p.dentro());
  const comecar = () => p.http('/entrar/google');
  const recusada = (r, status, texto) => { assert.equal(r.status, status, r.texto.slice(0, 80)); assert.ok(!pote(r.cookies, 'painel_sessao'), 'sem sessão'); assert.match(r.texto, texto); };
  let ida = await comecar();
  recusada(await p.voltar(ida.vai, []), 400, /Essa entrada venceu/);
  recusada(await p.voltar(ida.vai, ida.cookies, { state: 'outro' }), 400, /Essa entrada venceu/);
  const [nome, valor] = pote(ida.cookies, 'painel_google').split('=');
  const falso = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(valor.split('.')[0], 'base64url')), intencao: 'ligar', pessoa: 'bia' })).toString('base64url');
  recusada(await p.voltar(ida.vai, [`${nome}=${falso}.${valor.split('.')[1]}`]), 400, /Essa entrada venceu/);
  p.relogio.agora += 11 * 60_000;
  recusada(await p.voltar(ida.vai, ida.cookies), 400, /Essa entrada venceu/);
  for (const mudar of [{ aud: 'outra' }, { iss: 'https://exemplo.com' }, { nonce: 'outro' }, { exp: 1 }, { email_verified: false }, { sub: undefined }]) {
    ida = await comecar(); p.google.mudar = mudar;
    recusada(await p.voltar(ida.vai, ida.cookies), 502, /O Google não confirmou a sua conta/);
  }
  // Conta que ninguém ligou, mesmo com o email da dona: vale o número da conta.
  p.google.mudar = { sub: '999999999' }; ida = await comecar();
  recusada(await p.voltar(ida.vai, ida.cookies), 403, /Essa conta do Google não abre este painel/);
  p.google.mudar = {}; p.google.resposta = Response.json({ error: 'invalid_client' }, { status: 401 }); ida = await comecar();
  recusada(await p.voltar(ida.vai, ida.cookies), 502, /não aceitou a chave deste painel/);
  // Desistiu na tela do Google: volta para a porta, sem erro.
  p.google.resposta = null; ida = await comecar();
  const desistiu = await p.voltar(ida.vai, ida.cookies, { error: 'access_denied' }); assert.equal(desistiu.status, 303); assert.equal(desistiu.vai, '/entrar');
});

test('ligar pede a senha, a chave certa e a mesma pessoa na volta', async (t) => {
  const p = await subir(t), ana = await p.dentro(), bia = await p.dentro('bia', 'senha-da-bia-123');
  const erro = async (corpo) => { const r = await ana.post('/api/perfil/google', corpo); assert.equal(r.status, 400); return JSON.parse(r.texto).erro; };
  assert.match(await erro({ senha: 'errada', chave: p.chave() }), /senha atual não confere/);
  assert.match(await erro({ senha: SENHA }), /Escolha o arquivo/);
  assert.match(await erro({ senha: SENHA, chave: 'não é json' }), /não é a chave do Google/);
  assert.match(await erro({ senha: SENHA, chave: JSON.stringify({ installed: {} }) }), /app para computador/);
  assert.match(await erro({ senha: SENHA, chave: p.chave({ redirect_uris: ['https://outro.com/x'] }) }), new RegExp(RETORNO));
  assert.deepEqual(await ana.perfil(), { email: null, chave: false, retorno: RETORNO }, 'nada foi guardado');
  // A ida da Ana, com a sessão da Bia (ou sem sessão) na volta, não liga nada.
  const r = await ana.post('/api/perfil/google', { senha: SENHA, chave: p.chave() }), { url } = JSON.parse(r.texto);
  for (const sessao of [bia.cookie, '']) assert.equal((await p.voltar(url, r.cookies, {}, sessao)).vai, '/perfil?google=falhou');
  assert.equal((await ana.perfil()).email, null);
  // A mesma conta Google não abre dois perfis.
  assert.equal((await p.voltar(url, r.cookies, {}, ana.cookie)).vai, '/perfil?google=ligado');
  const b = await bia.post('/api/perfil/google', { senha: 'senha-da-bia-123' });
  assert.equal((await p.voltar(JSON.parse(b.texto).url, b.cookies, {}, bia.cookie)).vai, '/perfil?google=ocupada');
});

test('desligar pede a senha, tira os outros aparelhos e fecha a porta do Google', async (t) => {
  const p = await subir(t), ana = await p.dentro(); await p.ligar(ana);
  const ida = await p.http('/entrar/google'), outro = pote((await p.voltar(ida.vai, ida.cookies)).cookies, 'painel_sessao');
  const sessao = async (cookie) => (await p.http('/api/perfil', { cabecalhos: { cookie } })).status;
  assert.equal((await ana.post('/api/perfil/google-desligar', { senha: 'errada' })).status, 400); assert.equal(await sessao(outro), 200);
  assert.equal((await ana.post('/api/perfil/google-desligar', { senha: SENHA })).status, 200);
  assert.equal(await sessao(outro), 401); assert.equal(await sessao(ana.cookie), 200);
  assert.equal((await p.http('/entrar/google')).vai, '/entrar'); assert.doesNotMatch((await p.http('/entrar')).texto, /Entrar com Google/);
  // Quem deixou de ser dono não entra pelo Google, mesmo com a conta ligada.
  await p.ligar(ana); const de = await p.http('/entrar/google');
  await writeFile(arquivoPessoas(p.raiz), JSON.stringify({ ana: {}, bia: { dono: true } }));
  assert.equal((await p.voltar(de.vai, de.cookies)).status, 403);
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
