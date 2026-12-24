// A instalação sem senha: no computador da pessoa entra-se com bilhete; num servidor, com a conta criada pelo código de instalação.
// A primeira abertura e o Google ficam em primeira-abertura.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { DOMINIO, MINUTO, pote, subir } from './teste/sem-senha.mjs';
import { ambienteDoFilho, ambienteLivre } from '../../ops/claude-code/ambiente.mjs';
import { arquivoConexao, arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { hashDaProva, normalizarCodigo, novoBilhete, novoCodigo } from '../../ops/docker/entrar.mjs';
import { lerSenhas, quemEntra } from '../../ops/pessoas/senha.mjs';

const semSessao = (r, status) => { assert.equal(r.status, status, r.texto.slice(0, 120)); assert.ok(!pote(r.cookies, 'painel_sessao'), 'sem sessão'); };

test('sem senha: o bilhete do app abre o painel uma vez, no prazo, e só a partir da nossa página', async (t) => {
  const p = await subir(t);
  const porta = await p.pedir('/entrar'); assert.equal(porta.status, 200); assert.match(porta.texto, /Abrir no navegador/); assert.doesNotMatch(porta.texto, /name="senha"/, 'não há senha a pedir');
  // Usuário e senha não abrem nada, nem vazios.
  for (const campos of [{ usuario: 'ana', senha: '' }, { usuario: 'dono', senha: '' }, { usuario: 'ana', senha: 'qualquer-coisa' }, {}]) semSessao(await p.formulario(p.pedir, '/entrar', campos), 401);

  const um = p.bilheteDoApp();
  for (const origin of ['https://mau.com', 'null', `https://localhost:${p.s.address().port}.mau.com`, 'http://127.0.0.1:1']) semSessao(await p.trocar(um, p.pedir, { origin }), 403);
  const semOrigem = await p.pedir('/entrar/bilhete', { metodo: 'POST', cabecalhos: { 'content-type': 'application/x-www-form-urlencoded' }, corpo: `bilhete=${um}` });
  semSessao(semOrigem, 403);
  semSessao(await p.pedir(`/entrar/bilhete?bilhete=${um}`), 200); // por GET não troca nada
  const r = await p.trocar(um); assert.equal(r.status, 303); assert.equal(r.vai, '/');
  assert.match(r.cookies.find((c) => c.startsWith('painel_sessao')), /HttpOnly; SameSite=Lax/);
  const ana = await p.dentro(pote(r.cookies, 'painel_sessao')); assert.equal((await ana.perfil()).temSenha, false);
  const outra = await p.trocar(um); semSessao(outra, 401); assert.match(outra.texto, /venceu ou já foi usado/); assert.ok(!outra.texto.includes(um));

  const vencido = p.bilheteDoApp(); p.relogio.agora += MINUTO; semSessao(await p.trocar(vencido), 401);
  const trocado = p.bilheteDoApp(); semSessao(await p.trocar([...trocado].reverse().join('')), 401);
  // Duas trocas ao mesmo tempo: uma entra.
  const junto = p.bilheteDoApp(), status = (await Promise.all(Array.from({ length: 6 }, () => p.trocar(junto)))).map((x) => x.status).sort();
  assert.deepEqual(status, [303, 401, 401, 401, 401, 401]);
});

test('o bilhete é de quem manda na instalação: trocou o dono, não abre', async (t) => {
  const p = await subir(t), daAna = p.bilheteDoApp();
  await writeFile(arquivoPessoas(p.raiz), JSON.stringify({ ana: {}, bia: { dono: true } }));
  semSessao(await p.trocar(daAna), 401);
  assert.equal((await (await p.entrar()).perfil()).id ?? 'bia', 'bia');
});

test('quem entrou com bilhete ou criou a conta e deixou de ser dono sai na hora, em todas as telas', async (t) => {
  const outroDono = (p) => writeFile(arquivoPessoas(p.raiz), JSON.stringify({ ana: {}, bia: { dono: true } }));
  const noApp = await subir(t), comBilhete = await noApp.entrar();
  assert.equal(await comBilhete.status(), 200); await outroDono(noApp);
  assert.equal(await comBilhete.status(), 401);
  assert.equal((await noApp.pedir('/mapa', { cabecalhos: { cookie: comBilhete.cookie } })).vai, '/entrar');

  const p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } }), codigo = await p.doRoot('codigo', normalizarCodigo(novoCodigo()));
  const conta = { codigo, usuario: 'ana@exemplo.com', senha: 'senha-da-ana-123' }, r = await p.formulario(p.fora, '/entrar/criar', conta); assert.equal(r.status, 303, r.texto.slice(0, 200));
  const criou = await p.dentro(pote(r.cookies, 'painel_sessao'), p.fora);
  assert.equal(await criou.status(), 200); await outroDono(p);
  assert.equal(await criou.status(), 401);
  semSessao(await p.formulario(p.fora, '/entrar', conta), 401);
});

test('as telas de bilhete e de criar conta levam os cabeçalhos do painel; HSTS só por https', async (t) => {
  const p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } });
  const bilhete = await p.doRoot('bilhete', novoBilhete());
  const respostas = { 'tela do bilhete': await p.pedir('/entrar/bilhete'), 'bilhete errado': await p.trocar(novoBilhete()), 'bilhete certo': await p.trocar(bilhete), 'origem de fora': await p.trocar(bilhete, p.pedir, { origin: 'https://mau.com' }),
    'nome de fora': await p.pedir('/entrar/bilhete', { host: 'mau.com' }), 'tela de criar': await p.fora('/entrar/criar'), 'código errado': await p.formulario(p.fora, '/entrar/criar', { codigo: 'x' }), 'bilhete por fora': await p.fora('/entrar/bilhete') };
  assert.deepEqual(Object.values(respostas).map((r) => r.status), [200, 401, 303, 403, 421, 200, 401, 200]);
  const deFora = ['tela de criar', 'código errado', 'bilhete por fora'];
  for (const [nome, { cab }] of Object.entries(respostas)) {
    assert.equal(cab['cross-origin-opener-policy'], 'same-origin-allow-popups', nome);
    assert.equal(cab['cross-origin-resource-policy'], 'same-origin', nome);
    assert.equal(cab['strict-transport-security'], deFora.includes(nome) ? 'max-age=15552000' : undefined, nome);
  }
});

test('sem senha: a ação sensível cria a senha ali mesmo, até 5 minutos depois do bilhete', async (t) => {
  const p = await subir(t), ana = await p.entrar(), outro = await p.entrar();
  p.relogio.agora += 5 * MINUTO;
  const velha = await ana.post('/api/perfil/senha', { nova: 'senha-da-ana-123' });
  assert.equal(velha.status, 403); assert.equal(velha.d.codigo, 'entre-de-novo'); assert.match(velha.d.erro, /Abrir no navegador/);
  assert.equal((await ana.post('/api/agentes/autonomia', { id: 'revy', autonomia: 'sozinho', senha: 'senha-da-ana-123' })).status, 403);
  assert.deepEqual(lerSenhas(p.raiz), {}, 'nada foi criado');

  const nova = await p.entrar(); // entrou de novo com bilhete
  assert.match((await nova.post('/api/perfil/senha', { nova: 'curta' })).d.erro, /pelo menos 10 caracteres/);
  assert.equal((await nova.post('/api/perfil/senha', {})).status, 400);
  assert.deepEqual((await nova.post('/api/perfil/senha', { nova: 'senha-da-ana-123' })).d, { ok: true, usuario: 'ana' });
  assert.equal(quemEntra(p.raiz, 'ana', 'senha-da-ana-123'), 'ana');
  assert.equal(await nova.status(), 200); assert.equal(await outro.status(), 401, 'os outros aparelhos saem'); assert.equal((await nova.perfil()).temSenha, true);
  // Daí em diante é uma instalação com senha: nem um bilhete novo a troca sem a atual.
  const depois = await p.entrar();
  assert.match((await depois.post('/api/perfil/senha', { nova: 'outra-senha-da-ana' })).d.erro, /atual não confere/);
  assert.equal((await depois.post('/api/perfil/senha', { atual: 'senha-da-ana-123', nova: 'outra-senha-da-ana' })).status, 200);
});

test('Age sozinho sem senha: a que se escolhe ali passa a ser a da instalação, e a de depois é conferida', async (t) => {
  const p = await subir(t), ana = await p.entrar(), ligar = (senha) => ana.post('/api/agentes/autonomia', { id: 'revy', autonomia: 'sozinho', senha });
  assert.equal((await ligar('curta')).status, 400); assert.equal((await ligar(undefined)).status, 400); assert.deepEqual(lerSenhas(p.raiz), {});
  assert.equal((await ligar('senha-da-ana-123')).d.autonomia, 'sozinho'); assert.equal(quemEntra(p.raiz, 'ana', 'senha-da-ana-123'), 'ana');
  assert.equal((await ligar('outra-senha-qualquer')).status, 403);
});

test('quem já tem senha segue entrando com ela, no 0.3.9 atualizado, e o bilhete também serve', async (t) => {
  const p = await subir(t, { senha: 'senha-da-ana-123' });
  assert.match((await p.pedir('/entrar')).texto, /name="senha"/);
  const r = await p.formulario(p.pedir, '/entrar', { usuario: 'ana', senha: 'senha-da-ana-123' }); assert.equal(r.status, 303);
  const ana = await p.dentro(pote(r.cookies, 'painel_sessao')); assert.equal(await ana.status(), 200);
  assert.equal(await (await p.entrar()).status(), 200); assert.equal(await ana.status(), 200, 'entrar pelo app não tira o navegador');
  semSessao(await p.formulario(p.pedir, '/entrar', { usuario: 'ana', senha: 'errada' }), 401);
});

test('a sessão velha do mesmo navegador sai quando se entra de novo com bilhete', async (t) => {
  const p = await subir(t), ana = await p.entrar(), r = await p.trocar(p.bilheteDoApp(), p.pedir, { cookie: ana.cookie });
  assert.equal(r.status, 303); assert.equal(await ana.status(), 401);
});

test('o painel que reinicia lembra de quem entrou, e há quanto tempo foi o bilhete', async (t) => {
  const p = await subir(t), ana = await p.entrar(), solto = p.bilheteDoApp();
  await p.reabrir(); semSessao(await p.trocar(solto), 401);
  const cookie = ana.cookie, de = await p.dentro(cookie); assert.equal((await de.post('/api/perfil/senha', { nova: 'senha-da-ana-123' })).status, 200);
});

test('só o app e o Docker sobem sem senha; o arquivo de senhas ilegível nunca vira "sem senha"', async (t) => {
  const p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO }, senha: 'senha-da-ana-123' });
  for (const BRAIN_SUPERVISOR of ['', 'systemd']) assert.throws(() => criarServidor({ raiz: join(p.raiz, 'outra'), env: { BRAIN_SUPERVISOR } }), /senha obrigatória/);
  await writeFile(arquivoConexao(p.raiz, 'senhas'), '{quebrado');
  assert.equal((await p.fora('/entrar/criar')).status, 404);
  assert.match((await p.pedir('/entrar')).texto, /name="senha"/);
  semSessao(await p.formulario(p.pedir, '/entrar', { usuario: 'ana', senha: 'senha-da-ana-123' }), 500);
});

// O agente com terminal: fala com 127.0.0.1 como o app, lê o disco e o ambiente que recebe.
test('agente com terminal: não há rota, arquivo nem variável que lhe dê um bilhete', async (t) => {
  for (const supervisor of ['desktop', 'docker']) {
    const inicial = novoBilhete(), p = await subir(t, { supervisor, antes: (r) => ({ REVY_BILHETE_INICIAL: `${hashDaProva(inicial)}.${r.agora + 15 * MINUTO}` }) });
    const doApp = p.bilheteDoApp(), porta = p.s.address().port, segredos = [doApp, inicial];
    const vistos = [];
    for (const caminho of ['/entrar', '/entrar/bilhete', '/entrar/criar', '/entrar/esqueci', '/saude', '/api/perfil', '/api/entrar', '/api/bilhete']) for (const metodo of ['GET', 'POST']) {
      const r = await p.pedir(caminho, { metodo, cabecalhos: { origin: `http://localhost:${porta}`, 'content-type': 'application/json' }, ...(metodo === 'POST' && { corpo: '{}' }) });
      assert.ok(!pote(r.cookies, 'painel_sessao'), `${metodo} ${caminho}`); vistos.push(r.texto + JSON.stringify(r.cookies));
    }
    // O hash, que ele pode ler, não abre.
    for (const x of segredos) semSessao(await p.trocar(hashDaProva(x)), 401);
    for (const e of await readdir(p.raiz, { recursive: true, withFileTypes: true })) if (e.isFile()) vistos.push(await readFile(join(e.parentPath, e.name), 'utf8'));
    vistos.push(JSON.stringify(ambienteLivre(p.ambiente)), JSON.stringify(ambienteDoFilho(p.ambiente)));
    for (const x of segredos) assert.ok(!vistos.join('\n').includes(x), supervisor);
    assert.equal(ambienteDoFilho(p.ambiente).REVY_BILHETE_INICIAL, undefined);
  }
});

test('no Docker o bilhete vem do arquivo do root; o do app não vale lá, nem o do Docker no app', async (t) => {
  const p = await subir(t, { supervisor: 'docker' }), porta = await p.pedir('/entrar');
  assert.match(porta.texto, /<code>docker compose exec -u root revy revy entrar<\/code>/);
  p.relogio.agora += 1000; const x = await p.doRoot('bilhete', novoBilhete());
  assert.equal(await (await p.entrar(x)).status(), 200); semSessao(await p.trocar(x), 401);
  const app = await subir(t); app.relogio.agora += 1000; semSessao(await app.trocar(await app.doRoot('bilhete', novoBilhete())), 401);
});

test('o bilhete da primeira subida vale 15 minutos, até alguém entrar', async (t) => {
  const x = novoBilhete(), criar = () => subir(t, { supervisor: 'docker', antes: (r) => ({ REVY_BILHETE_INICIAL: `${hashDaProva(x)}.${r.agora + 15 * MINUTO}` }) });
  const p = await criar(); p.relogio.agora += 14 * MINUTO; await p.entrar(x);
  await p.reabrir(); semSessao(await p.trocar(x), 401);
  const q = await criar(); q.relogio.agora += 15 * MINUTO; semSessao(await q.trocar(x), 401);
});

test('sem conta, por domínio ou pela rede só existe a tela de criar conta, mesmo com o cookie de uma sessão', async (t) => {
  const p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } });
  p.relogio.agora += 1000; const ana = await p.entrar(await p.doRoot('bilhete', novoBilhete())), cookie = ana.cookie;
  const PROXY = { cabecalhos: { 'x-forwarded-for': '203.0.113.9' } };
  for (const jeito of [(c, o) => p.fora(c, o), (c, o) => p.pedir(c, { ...o, cabecalhos: { ...PROXY.cabecalhos, ...o?.cabecalhos } })]) {
    for (const caminho of ['/', '/conversa', '/configuracoes', '/perfil']) assert.equal((await jeito(caminho, { cabecalhos: { cookie } })).vai, '/entrar', caminho);
    assert.equal((await jeito('/api/perfil', { cabecalhos: { cookie } })).status, 401);
    assert.equal((await jeito('/entrar', { cabecalhos: { cookie } })).vai, '/entrar/criar');
    assert.match((await jeito('/entrar/criar')).texto, /name="codigo"/);
  }
  const rede = (c) => p.pedir(c, { host: '192.168.0.10:8787', cabecalhos: { cookie } });
  assert.deepEqual([(await rede('/')).vai, (await rede('/api/perfil')).status, (await rede('/entrar/criar')).status], ['/entrar', 401, 421]);
  // Nem o bilhete certo abre de fora, e ele não se gasta na tentativa.
  p.relogio.agora += 1000; const x = await p.doRoot('bilhete', novoBilhete()), de = await p.trocar(x, p.fora);
  semSessao(de, 303); assert.equal(de.vai, '/entrar'); assert.equal((await p.trocar(x)).status, 303);
  assert.equal(await ana.status(), 200, 'neste computador segue aberto');
});

test('no app, de fora e sem conta: a porta não abre e não há código a digitar', async (t) => {
  const p = await subir(t, { env: { PAINEL_DOMINIO: DOMINIO } }), ana = await p.entrar();
  assert.equal((await p.fora('/entrar/criar')).status, 404);
  const porta = await p.fora('/entrar', { cabecalhos: { cookie: ana.cookie } }); assert.equal(porta.status, 200); assert.match(porta.texto, /crie uma senha em Meu perfil/);
  semSessao(await p.trocar(p.bilheteDoApp(), p.fora), 303);
  assert.equal((await ana.post('/api/perfil/senha', { nova: 'senha-da-ana-123' })).status, 200);
  assert.equal((await p.formulario(p.fora, '/entrar', { usuario: 'ana', senha: 'senha-da-ana-123' })).status, 303);
});

test('criar conta no servidor: com o código, uma vez, e depois a rota não existe', async (t) => {
  const codigo = novoCodigo(), p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO }, antes: (r) => ({ REVY_CODIGO_INICIAL: `${hashDaProva(normalizarCodigo(codigo))}.${r.agora + 24 * 60 * MINUTO}` }) });
  const criar = (campos, cabecalhos) => p.formulario(p.fora, '/entrar/criar', { codigo, usuario: 'Ana@Exemplo.com ', senha: 'senha-da-ana-123', ...campos }, cabecalhos);
  semSessao(await criar({}, { origin: 'https://mau.com' }), 403);
  const errado = await criar({ codigo: 'AAAA-AAAA-AAAA', usuario: '"><b>x' }); semSessao(errado, 401); assert.match(errado.texto, /Este código não vale/);
  assert.ok(errado.texto.includes('value="&quot;>&lt;b>x"') || errado.texto.includes('value="&quot;&gt;&lt;b&gt;x"'), 'o que ela digitou volta sem virar página');
  semSessao(await criar({ usuario: 'a b' }), 400); semSessao(await criar({ senha: 'curta' }), 400); assert.deepEqual(lerSenhas(p.raiz), {});
  // Dois pedidos juntos com o código certo: uma conta só.
  const dois = await Promise.all([criar(), criar({ usuario: 'intruso', senha: 'senha-do-intruso' })]);
  assert.deepEqual(dois.map((r) => r.status).sort(), [303, 404]);
  const [nome, senha] = dois[0].status === 303 ? ['ana@exemplo.com', 'senha-da-ana-123'] : ['intruso', 'senha-do-intruso'];
  const ok = dois.find((r) => r.status === 303); assert.equal(ok.vai, '/'); assert.match(ok.cookies.find((c) => c.startsWith('__Host-painel_sessao')), /Secure/);
  assert.equal(await (await p.dentro(pote(ok.cookies, 'painel_sessao'), p.fora)).status(), 200);
  for (const metodo of ['GET', 'POST']) assert.equal((await p.fora('/entrar/criar', { metodo, cabecalhos: { origin: `https://${DOMINIO}` } })).status, 404);
  semSessao(await criar(), 404); assert.equal((await p.pedir('/entrar/criar')).status, 404);
  // Entra com o nome que escolheu, ou com o id do perfil. E o mesmo erro para quem não existe.
  for (const usuario of [nome, nome.toUpperCase(), 'ana']) assert.equal((await p.formulario(p.fora, '/entrar', { usuario, senha })).status, 303, usuario);
  semSessao(await p.formulario(p.fora, '/entrar', { usuario: 'outro@exemplo.com', senha }), 401);
});

// DNS rebinding: um site aponta o domínio dele para 127.0.0.1 e fala daqui de dentro com Host e Origin iguais, os dois dele.
const comoSiteDeFora = (p, nome) => (caminho, { cabecalhos = {}, ...o } = {}) => { const host = `${nome}:${p.s.address().port}`; return p.pedir(caminho, { ...o, host, cabecalhos: { ...cabecalhos, ...(cabecalhos.origin && { origin: `http://${host}` }) } }); };
const nada = (r, onde) => { semSessao(r, 421); assert.equal(r.texto, '', onde); assert.equal(r.vai, undefined, onde); };

test('sem conta, um nome que não é o da instalação não recebe nada do painel, nem com o bilhete ou o código certo', async (t) => {
  for (const [supervisor, env] of [['desktop', {}], ['docker', {}], ['docker', { PAINEL_DOMINIO: DOMINIO }]]) {
    const p = await subir(t, { supervisor, env }), dono = supervisor === 'desktop' ? await p.entrar() : null;
    const bilhete = supervisor === 'desktop' ? p.bilheteDoApp() : await p.doRoot('bilhete', novoBilhete()), codigo = novoCodigo();
    if (supervisor === 'docker') await p.doRoot('codigo', normalizarCodigo(codigo));
    for (const nome of ['mau.com', 'localhost.mau.com', '127.0.0.1.nip.io', `${DOMINIO}.mau.com`, 'localhost@mau.com']) {
      const por = comoSiteDeFora(p, nome);
      for (const caminho of ['/', '/entrar', '/entrar/bilhete', '/entrar/criar', '/entrar/esqueci', '/entrar.js', '/saude', '/api/perfil', '/x']) nada(await por(caminho, { cabecalhos: dono ? { cookie: dono.cookie } : {} }), `${supervisor} ${nome}${caminho}`);
      nada(await p.trocar(bilhete, por)); nada(await p.formulario(por, '/entrar/criar', { codigo, usuario: 'mau', senha: 'senha-de-fora-1' })); nada(await p.formulario(por, '/entrar', { usuario: 'ana', senha: 'x' }));
    }
    assert.deepEqual(lerSenhas(p.raiz), {});
    // O bilhete não foi gasto, e o computador da pessoa entra por qualquer nome dele, na porta que o Docker ou o túnel SSH publicou.
    assert.equal((await p.pedir('/entrar', { host: '127.0.0.1:9000' })).status, 200); assert.equal((await p.pedir('/entrar', { host: '[::1]:9000' })).status, 200); assert.equal((await p.pedir('/entrar', { host: 'LOCALHOST' })).status, 200);
    assert.equal((await p.trocar(bilhete)).status, 303);
  }
});

test('com conta, bilhete e criação de conta seguem só nos nomes da instalação; a senha entra por onde já entrava', async (t) => {
  const p = await subir(t, { senha: 'senha-de-antes' }), bilhete = p.bilheteDoApp();
  for (const nome of ['mau.com', 'pc.rede.ts.net', '192.168.0.9']) {
    const por = comoSiteDeFora(p, nome);
    for (const caminho of ['/entrar/bilhete', '/entrar/criar']) nada(await por(caminho), nome + caminho);
    nada(await p.trocar(bilhete, por));
    // Tailscale, IP da rede e proxy próprio não estão em configuração nenhuma: por eles a pessoa continua entrando.
    assert.equal((await por('/entrar')).status, 200); const r = await p.formulario(por, '/entrar', { usuario: 'ana', senha: 'senha-de-antes' });
    assert.equal(r.status, 303); assert.equal((await (await p.dentro(pote(r.cookies, 'painel_sessao'), por)).status()), 200);
  }
  assert.equal((await p.trocar(bilhete)).status, 303);
});

test('sem conta, pelo IP da rede: a porta diz como entrar, e não manda para uma tela que não abre ali', async (t) => {
  const p = await subir(t, { supervisor: 'docker' }), r = await comoSiteDeFora(p, '192.168.0.9')('/entrar');
  assert.equal(r.status, 200); assert.match(r.texto, /docker compose exec -u root revy revy entrar/);
});

test('código errado muitas vezes: o lugar espera, os outros não; vencido não vale', async (t) => {
  const codigo = novoCodigo(), p = await subir(t, { supervisor: 'docker', env: { PAINEL_DOMINIO: DOMINIO } });
  await p.doRoot('codigo', normalizarCodigo(codigo));
  const criar = (c, ip) => p.formulario(p.fora, '/entrar/criar', { codigo: c, usuario: 'ana', senha: 'senha-da-ana-123' }, { 'cf-connecting-ip': ip });
  for (let i = 0; i < 5; i++) semSessao(await criar(novoCodigo(), '198.51.100.7'), 401);
  semSessao(await criar(codigo, '198.51.100.7'), 429);
  p.relogio.agora += 24 * 60 * MINUTO; semSessao(await criar(codigo, '198.51.100.8'), 401);
  const outro = novoCodigo(); await p.doRoot('codigo', normalizarCodigo(outro)); assert.equal((await criar(outro.toLowerCase(), '198.51.100.8')).status, 303);
});

test('em inglês nada da porta fica em português', async (t) => {
  for (const [supervisor, caminho] of [['desktop', '/entrar'], ['docker', '/entrar'], ['docker', '/entrar/criar'], ['docker', '/entrar/bilhete']]) {
    const p = await subir(t, { supervisor }), cabecalhos = { cookie: 'painel_idioma=en' }, visto = (r) => { const corpo = r.texto.slice(r.texto.indexOf('<body>')).replace(/<nav[\s\S]*<\/nav>/, '').replace(/<code>.*?<\/code>/g, ''); return [corpo.replace(/<[^>]+>/g, ' '), ...[...corpo.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)].map((m) => m[1])].join('\n'); };
    const textos = [await p.pedir(caminho, { cabecalhos }), await p.trocar('x', p.pedir, cabecalhos), await p.formulario(p.pedir, '/entrar/criar', { codigo: 'x' }, cabecalhos)].map(visto);
    for (const x of textos) assert.doesNotMatch(x, /\b(Entrar|Entrando|Criar|conta|senha|código|endereço|Para|Peça|navegador|Rode)\b/, `${supervisor} ${caminho}`);
  }
});

// 24 dez 2026: um app aberto em app.<domínio> põe `painel_sessao` no domínio do painel, com um Path mais comprido, e ele passava na frente.
test('por https a sessão anda no nome __Host-: o cookie que outro pôs no domínio não derruba ninguém, e quem já estava dentro continua', async (t) => {
  const SENHA = 'senha-da-ana-123', p = await subir(t, { supervisor: undefined, senha: SENHA, env: { PAINEL_DOMINIO: DOMINIO } });
  const entrar = async (por) => { const r = await p.formulario(por, '/entrar', { usuario: 'ana', senha: SENHA }); assert.equal(r.status, 303); return r.cookies; };
  const perfil = async (por, cookie) => (await por('/api/perfil', { cabecalhos: { cookie } })).status, soPar = (c) => c.split(';')[0];
  const deFora = await entrar(p.fora), novo = deFora[0];
  assert.match(novo, /^__Host-painel_sessao=[\w-]{20,}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=\d+; Secure$/); assert.ok(deFora.includes('painel_sessao=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure'), 'o de antes sai');
  for (const cookie of [soPar(novo), `painel_sessao=mau; ${soPar(novo)}`, `${soPar(novo)}; painel_sessao=mau`]) assert.equal(await perfil(p.fora, cookie), 200, cookie.slice(0, 30));
  // Aqui dentro, por http, o nome é o de sempre, e o novo não conta: ali quem o tivesse posto seria outro programa em localhost.
  const daqui = await entrar(p.pedir), velho = soPar(daqui[0]); assert.match(daqui[0], /^painel_sessao=/); assert.ok(!daqui.some((c) => c.startsWith('__Host-') || /Secure/.test(c)));
  assert.equal(await perfil(p.pedir, `__Host-painel_sessao=mau; ${velho}`), 200);
  // Quem entrou por https antes do nome novo só tem o antigo: segue dentro.
  assert.equal(await perfil(p.fora, velho), 200);
  // O WebSocket lê a sessão do mesmo jeito. O caminho não existe: com sessão a conexão só fecha, sem ela vem o 401.
  const ws = (cookie) => new Promise((ok, falha) => { const s = connect(p.s.address().port, '127.0.0.1'); let x = ''; s.setEncoding('latin1'); s.on('data', (d) => { x += d; }); s.on('close', () => ok(x)); s.on('error', falha); s.write(`GET /nada HTTP/1.1\r\nHost: ${DOMINIO}\r\nOrigin: https://${DOMINIO}\r\nCF-Connecting-IP: 203.0.113.9\r\nCookie: ${cookie}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`); });
  assert.equal(await ws(`painel_sessao=mau; ${soPar(novo)}`), ''); assert.equal(await ws(velho), ''); assert.match(await ws('painel_sessao=mau'), /^HTTP\/1\.1 401 /);
  // Sair apaga os dois.
  const saiu = await p.fora('/sair', { metodo: 'POST', cabecalhos: { origin: `https://${DOMINIO}`, cookie: soPar(novo) } }); assert.equal(saiu.status, 303);
  for (const nome of ['__Host-painel_sessao', 'painel_sessao']) assert.ok(saiu.cookies.includes(`${nome}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure`), nome);
  assert.equal(await perfil(p.fora, soPar(novo)), 401); assert.equal(await perfil(p.fora, velho), 200, 'a outra sessão é outra');
});
