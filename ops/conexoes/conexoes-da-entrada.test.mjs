// A regra única de conexões por entrada (pessoa + agente): os dois portões, a Revy, as especiais e a instalação sem
// registro de donas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conexoesDaEntrada, diretasVivas, lerConexoes, substituidas, VAZIO } from './conexoes-da-entrada.mjs';

// Registro de teste: dono "gustavo"; colaboradora "ana", liberada só para "financas", com ficha [gmail_eq, gmail_eq3, gmail_meu].
// "financas" tem duas contas da equipe (gmail_eq na ficha da ana, gmail_eq2 fora), a só-minha do dono e duas especiais;
// gmail_eq3 é da equipe e está na ficha da ana, mas não no agente.
// "agenda" (só do dono) tem a só-minha e o navegador.
const base = {
  pessoas: { gustavo: { dono: true }, ana: { agentes: ['financas'], contas: ['gmail_eq', 'gmail_eq3', 'gmail_meu'] } },
  agentes: {
    revy: { contas: 'todas' },
    financas: { contas: ['gmail_meu', 'gmail_eq2', 'gmail_eq', 'timesheet', 'navegador'] },
    agenda: { contas: ['gmail_meu', 'navegador'] },
  },
  donas: {
    gmail_eq: { toolkit: 'gmail', dona: 'empresa', apelido: 'Contato' },
    gmail_eq2: { toolkit: 'gmail', dona: 'empresa', apelido: 'Vendas' },
    gmail_eq3: { toolkit: 'gmail', dona: 'empresa', apelido: 'Suporte' },
    gmail_meu: { toolkit: 'gmail', dona: 'gustavo', apelido: 'Pessoal' },
    gmail_semdona: { toolkit: 'gmail', dona: null, apelido: '' },
  },
  diretas: ['linear'],
};

test('Revy do dono recebe todas as contas que ele pode usar, o login direto e as especiais', () => {
  const r = conexoesDaEntrada({ ...base, p: 'gustavo', a: 'revy' });
  assert.deepEqual(r.composio, ['gmail_eq', 'gmail_eq2', 'gmail_eq3', 'gmail_meu']);
  assert.deepEqual(r.diretas, ['linear']);
  assert.equal(r.navegador && r.timesheet && r.github, true);
  assert.equal(r.composioAoVivo, false);
});

test('agente do dono recebe só a lista dele', () => {
  const r = conexoesDaEntrada({ ...base, p: 'gustavo', a: 'agenda' });
  assert.deepEqual(r.composio, ['gmail_meu']);
  assert.deepEqual(r.diretas, []);
  assert.equal(r.navegador, true);
  assert.equal(r.github, false);
  assert.equal(r.timesheet, false);
});

test('"todas" só vale para a Revy: outro agente com "todas" escrito à mão não recebe nada, nem ao vivo', () => {
  const agentes = { ...base.agentes, solto: { contas: 'todas' } };
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, p: 'gustavo', a: 'solto' }), VAZIO);
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, donas: {}, migrado: false, p: 'gustavo', a: 'solto' }), VAZIO);
});

test('agente do dono: a lista sai em ordem', () => {
  assert.deepEqual(conexoesDaEntrada({ ...base, p: 'gustavo', a: 'financas' }).composio, ['gmail_eq', 'gmail_eq2', 'gmail_meu']);
});

test('colaboradora no agente: só conta do agente E da ficha E da equipe; sem navegador nem github', () => {
  // gmail_eq2: da equipe e do agente, fora da ficha. gmail_eq3: da equipe e da ficha, fora do agente.
  // gmail_meu: no agente e na ficha, mas é só do dono.
  const r = conexoesDaEntrada({ ...base, p: 'ana', a: 'financas' });
  assert.deepEqual(r.composio, ['gmail_eq']);
  assert.deepEqual(r.diretas, []);
  assert.equal(r.navegador, false);
  assert.equal(r.github, false);
  assert.equal(r.timesheet, true);
});

test('colaboradora sem `contas` na ficha: vale a união dos agentes dela, só as da equipe', () => {
  const pessoas = { ...base.pessoas, ana: { agentes: ['financas'] } };
  assert.deepEqual(conexoesDaEntrada({ ...base, pessoas, p: 'ana', a: 'financas' }).composio, ['gmail_eq', 'gmail_eq2']);
});

test('Revy da colaboradora: nada', () => assert.deepEqual(conexoesDaEntrada({ ...base, p: 'ana', a: 'revy' }), VAZIO));

test('agente não liberado, agente inexistente ou pessoa de fora: nada', () => {
  // agenda com o que a ana alcançaria se estivesse liberada a ela
  const agentes = { ...base.agentes, agenda: { contas: ['gmail_eq', 'timesheet'] } };
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, p: 'ana', a: 'agenda' }), VAZIO);
  assert.deepEqual(conexoesDaEntrada({ ...base, p: 'gustavo', a: 'sumiu' }), VAZIO);
  assert.deepEqual(conexoesDaEntrada({ ...base, p: 'ze', a: 'revy' }), VAZIO);
  assert.deepEqual(conexoesDaEntrada({ ...base, p: 'constructor', a: 'revy' }), VAZIO);
  assert.deepEqual(conexoesDaEntrada({ ...base, p: 'gustavo', a: 'constructor' }), VAZIO);
});

test('id de conta com outra caixa ou que não está em donas não passa', () => {
  const agentes = { ...base.agentes, caixa: { contas: ['GMAIL_EQ', 'gmail_x'] } };
  const pessoas = { ...base.pessoas, ana: { ...base.pessoas.ana, agentes: ['caixa'], contas: ['GMAIL_EQ', 'gmail_x'] } };
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, p: 'gustavo', a: 'caixa' }).composio, []);
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, pessoas, p: 'ana', a: 'caixa' }).composio, []);
});

test('conta sem dona não chega a ninguém, nem ao dono', () => {
  assert.equal(conexoesDaEntrada({ ...base, p: 'gustavo', a: 'revy' }).composio.includes('gmail_semdona'), false);
  const agentes = { ...base.agentes, financas: { contas: ['gmail_semdona'] } };
  const pessoas = { ...base.pessoas, ana: { agentes: ['financas'], contas: ['gmail_semdona'] } };
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, p: 'gustavo', a: 'financas' }).composio, []);
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, pessoas, p: 'ana', a: 'financas' }).composio, []);
});

test('login direto vai só para o dono, e só se está na lista do agente', () => {
  const agentes = { ...base.agentes, financas: { contas: ['linear', 'outro'] } };
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, p: 'gustavo', a: 'financas' }).diretas, ['linear']);
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, p: 'ana', a: 'financas' }).diretas, []);
});

test('VAZIO não concede nada e é congelado', () => {
  assert.deepEqual(VAZIO, { composio: [], diretas: [], navegador: false, timesheet: false, github: false, composioAoVivo: false });
  assert.equal(Object.isFrozen(VAZIO) && Object.isFrozen(VAZIO.composio) && Object.isFrozen(VAZIO.diretas), true);
});

test('registro de donas não migrado e vazio: só a Revy do dono fica com a Composio de hoje (ao vivo)', () => {
  const semRegistro = { ...base, donas: {}, migrado: false };
  const r = conexoesDaEntrada({ ...semRegistro, p: 'gustavo', a: 'revy' });
  assert.equal(r.composioAoVivo, true);
  assert.deepEqual(r.composio, []);
  assert.equal(conexoesDaEntrada({ ...semRegistro, p: 'gustavo', a: 'agenda' }).composioAoVivo, false);
  const ana = conexoesDaEntrada({ ...semRegistro, p: 'ana', a: 'financas' });
  assert.deepEqual([ana.composio, ana.composioAoVivo], [[], false]);
  assert.deepEqual(conexoesDaEntrada({ ...semRegistro, p: 'ana', a: 'revy' }), VAZIO);
  // migrado (ou sem dizer): registro vazio é nenhuma conta.
  assert.equal(conexoesDaEntrada({ ...base, donas: {}, migrado: true, p: 'gustavo', a: 'revy' }).composioAoVivo, false);
  assert.equal(conexoesDaEntrada({ ...base, donas: {}, p: 'gustavo', a: 'revy' }).composioAoVivo, false);
  // não migrado mas com contas: vale o registro.
  assert.equal(conexoesDaEntrada({ ...base, migrado: false, p: 'gustavo', a: 'revy' }).composioAoVivo, false);
});

// ---- lerConexoes, com pasta temporária ----
const COMPOSIO = { url: '${COMPOSIO_MCP_URL}', modo: 'leitura', toolkits: { gmail: ['GMAIL_FETCH_EMAILS'] } };
const LINEAR = { login: 'oauth', nome: 'Linear', url: 'https://mcp.linear.app/mcp', tools: ['ler'] };
function raiz({ pessoas = { gustavo: { dono: true }, ana: {} }, integracoes = { composio: COMPOSIO }, cliente, agentes, donas } = {}) {
  const r = mkdtempSync(join(tmpdir(), 'conexoes-'));
  mkdirSync(join(r, 'config'), { recursive: true });
  const gravar = (nome, v) => writeFileSync(join(r, 'config', nome), typeof v === 'string' ? v : JSON.stringify(v));
  gravar('pessoas.json', pessoas);
  gravar('integracoes.json', integracoes);
  if (cliente !== undefined) gravar('cliente.json', cliente);
  if (agentes !== undefined) gravar('agentes.json', agentes);
  if (donas !== undefined) gravar('composio-contas.json', donas);
  return r;
}

test('instalação com pessoas desligado, sem composio-contas.json e sem composio.contas: a Revy do dono mantém a Composio', () => {
  const lidas = lerConexoes(raiz({ cliente: { modulos: {} } }));
  assert.deepEqual(lidas.donas, {});
  assert.equal(lidas.migrado, false);
  const r = conexoesDaEntrada({ ...lidas, p: 'gustavo', a: 'revy' });
  assert.equal(r.composioAoVivo, true);
  assert.deepEqual(conexoesDaEntrada({ ...lidas, p: 'ana', a: 'revy' }), VAZIO);
});

test('lerConexoes: diretas são os logins oauth ativos; donas vêm do registro', () => {
  const integracoes = { composio: COMPOSIO, linear: LINEAR, notion: { ...LINEAR, nome: 'Notion', ativa: false } };
  const donas = { migrado: true, contas: { gmail_eq: { toolkit: 'gmail', dona: 'empresa', apelido: 'Contato' } } };
  const agentes = { agentes: { financas: { nome: 'Finanças', personagem: 'financas', faz: '', instrucoes: '', contas: ['gmail_eq'] } } };
  const lidas = lerConexoes(raiz({ integracoes, donas, agentes }));
  assert.deepEqual(lidas.diretas, ['linear']);
  assert.deepEqual(lidas.donas, donas.contas);
  assert.equal(lidas.migrado, true);
  assert.deepEqual(Object.keys(lidas.agentes), ['revy', 'financas']);
  assert.deepEqual(Object.keys(lidas.pessoas), ['gustavo', 'ana']);
  assert.deepEqual(conexoesDaEntrada({ ...lidas, p: 'gustavo', a: 'revy' }).composio, ['gmail_eq']);
});

test('lerConexoes lança se algum arquivo está ilegível', () => {
  assert.throws(() => lerConexoes(raiz({ donas: '{quebrado' })));
  assert.throws(() => lerConexoes(raiz({ pessoas: '{quebrado' })));
  assert.throws(() => lerConexoes(raiz({ agentes: '{quebrado' })));
  assert.throws(() => lerConexoes(raiz({ integracoes: '{quebrado' })));
  assert.throws(() => lerConexoes(raiz({ integracoes: { composio: { url: 'http://solto' } } })));
});

// ---- semContas: a Revy do dono perde só o que ele desmarcou ----
test('Revy sem semContas recebe o mesmo da Entrega 1', () => {
  const sem = conexoesDaEntrada({ ...base, p: 'gustavo', a: 'revy' });
  const vazio = conexoesDaEntrada({ ...base, agentes: { ...base.agentes, revy: { contas: 'todas', semContas: [] } }, p: 'gustavo', a: 'revy' });
  assert.deepEqual(vazio, sem);
});

test('conta desmarcada na Revy sai dela e só dela', () => {
  const agentes = { ...base.agentes, revy: { contas: 'todas', semContas: ['gmail_meu', 'linear', 'navegador', 'timesheet', 'github'] } };
  const r = conexoesDaEntrada({ ...base, agentes, p: 'gustavo', a: 'revy' });
  assert.deepEqual(r.composio, ['gmail_eq', 'gmail_eq2', 'gmail_eq3']);
  assert.deepEqual(r.diretas, []);
  assert.deepEqual([r.navegador, r.timesheet, r.github], [false, false, false]);
  const fin = conexoesDaEntrada({ ...base, agentes, p: 'gustavo', a: 'financas' });
  assert.deepEqual(fin, conexoesDaEntrada({ ...base, p: 'gustavo', a: 'financas' }));
  assert.ok(fin.composio.includes('gmail_meu'));
});

test('conta nova no registro entra na Revy e não entra nos outros agentes', () => {
  const donas = { ...base.donas, gmail_novo: { toolkit: 'gmail', dona: 'gustavo', apelido: 'Novo' } };
  const agentes = { ...base.agentes, revy: { contas: 'todas', semContas: ['gmail_meu'] } };
  assert.ok(conexoesDaEntrada({ ...base, donas, agentes, p: 'gustavo', a: 'revy' }).composio.includes('gmail_novo'));
  assert.ok(!conexoesDaEntrada({ ...base, donas, agentes, p: 'gustavo', a: 'financas' }).composio.includes('gmail_novo'));
});

test('conta removida que ficou em semContas ou em contas é ignorada', () => {
  const agentes = { ...base.agentes, revy: { contas: 'todas', semContas: ['gmail_fantasma', 42, null] } };
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, p: 'gustavo', a: 'revy' }), conexoesDaEntrada({ ...base, p: 'gustavo', a: 'revy' }));
  const ag2 = { ...base.agentes, financas: { contas: ['gmail_fantasma', 'gmail_meu'] } };
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes: ag2, p: 'gustavo', a: 'financas' }).composio, ['gmail_meu']);
});

test('Revy da colaboradora continua sem conta, mesmo com semContas vazio e conta da equipe na ficha', () => {
  const agentes = { ...base.agentes, revy: { contas: 'todas', semContas: [] } };
  assert.deepEqual(conexoesDaEntrada({ ...base, agentes, p: 'ana', a: 'revy' }), VAZIO);
});

// ---- Troca: GitHub e logins diretos viram a conta da Composio quando ela existe ----
const comGit = { ...base.donas, github_a: { toolkit: 'github', dona: 'empresa', apelido: 'Org' }, github_b: { toolkit: 'github', dona: 'gustavo', apelido: 'Meu' }, github_c: { toolkit: 'github', dona: 'ana', apelido: 'Dela' } };

test('substituidas e diretasVivas', () => {
  const esc = new Set(['github', 'linear']);
  assert.deepEqual(substituidas(base.donas, ['linear'], 'gustavo', esc), { github: null, diretas: {} });
  assert.deepEqual(substituidas(comGit, ['linear'], 'gustavo', esc), { github: ['github_a', 'github_b'], diretas: {} });
  // Sem escrita do app na lista ativa da Composio (ou sem o argumento), nada troca.
  assert.deepEqual(substituidas(comGit, ['linear'], 'gustavo', new Set()), { github: null, diretas: {} });
  assert.deepEqual(substituidas(comGit, ['linear'], 'gustavo'), { github: null, diretas: {} });
  const comLin = { ...base.donas, linear_x: { toolkit: 'linear', dona: 'empresa', apelido: '' } };
  assert.deepEqual(substituidas(comLin, ['linear', 'notion'], 'gustavo', esc).diretas, { linear: ['linear_x'] });
  assert.deepEqual(substituidas(comLin, ['linear'], 'gustavo', new Set(['github'])).diretas, {});
  assert.deepEqual(diretasVivas(['linear', 'notion'], comLin, 'gustavo', esc), ['notion']);
  assert.deepEqual(diretasVivas(['linear'], comLin, 'gustavo', new Set()), ['linear']);
  assert.deepEqual(diretasVivas(['linear'], base.donas, 'gustavo'), ['linear']);
});

test('sem GitHub na Composio: github segue especial', () => {
  const r = conexoesDaEntrada({ ...base, p: 'gustavo', a: 'revy' });
  assert.equal(r.github, true);
  assert.deepEqual(r.diretas, ['linear']);
});

test('com GitHub na Composio: quem tinha "github" recebe as contas GitHub; github_escrita não sobra', () => {
  const agentes = { ...base.agentes, dev: { contas: ['github', 'gmail_meu'] } };
  const comEscrita = new Set(['github', 'linear']);
  // Só leituras do GitHub na Composio: o dono não perde o github especial (escrita).
  const so = conexoesDaEntrada({ ...base, donas: comGit, agentes, comEscrita: new Set(), pessoas: { ...base.pessoas, gustavo: { dono: true } }, p: 'gustavo', a: 'dev' });
  assert.equal(so.github, true);
  assert.ok(!so.composio.includes('github_a'));
  const r = conexoesDaEntrada({ ...base, donas: comGit, agentes, comEscrita, pessoas: { ...base.pessoas, gustavo: { dono: true } }, p: 'gustavo', a: 'dev' });
  assert.equal(r.github, false);
  assert.deepEqual(r.composio, ['github_a', 'github_b', 'gmail_meu']);
  const revy = conexoesDaEntrada({ ...base, donas: comGit, comEscrita, p: 'gustavo', a: 'revy' });
  assert.equal(revy.github, false);
  assert.ok(revy.composio.includes('github_a') && revy.composio.includes('github_b'));
});

test('Linear direto vive até existir conta linear; depois some e a conta Composio entra', () => {
  const agentes = { ...base.agentes, ag: { contas: ['linear'] } };
  const antes = conexoesDaEntrada({ ...base, agentes, p: 'gustavo', a: 'ag' });
  assert.deepEqual(antes.diretas, ['linear']);
  const donas = { ...base.donas, linear_x: { toolkit: 'linear', dona: 'empresa', apelido: '' } };
  // Conta Linear na Composio, mas sem escrita dela: o login direto fica.
  assert.deepEqual(conexoesDaEntrada({ ...base, donas, agentes, comEscrita: new Set(), p: 'gustavo', a: 'ag' }).diretas, ['linear']);
  const comEscrita = new Set(['linear']);
  const depois = conexoesDaEntrada({ ...base, donas, agentes, comEscrita, p: 'gustavo', a: 'ag' });
  assert.deepEqual(depois.diretas, []);
  assert.deepEqual(depois.composio, ['linear_x']);
  assert.deepEqual(conexoesDaEntrada({ ...base, donas, comEscrita, p: 'gustavo', a: 'revy' }).diretas, []);
});

test('GitHub "Só minha" de outra dona não entra pela troca; Revy da colaboradora segue vazia', () => {
  const agentes = { ...base.agentes, dev: { contas: ['github'] } };
  const r = conexoesDaEntrada({ ...base, donas: comGit, agentes, p: 'gustavo', a: 'dev' });
  assert.ok(!r.composio.includes('github_c'));
  assert.deepEqual(conexoesDaEntrada({ ...base, donas: comGit, p: 'ana', a: 'revy' }), VAZIO);
});

test('semContas da Revy: os ids que trocaram seguem as próprias entradas', () => {
  const agentes = { ...base.agentes, revy: { contas: 'todas', semContas: ['github', 'github_a'] } };
  const r = conexoesDaEntrada({ ...base, donas: comGit, agentes, p: 'gustavo', a: 'revy' });
  assert.ok(!r.composio.includes('github_a') && r.composio.includes('github_b'));
});

test('só GitHub/Linear "Só minha" de colaboradora no registro: o dono mantém github e o login direto', () => {
  const donas = { ...base.donas, github_c: { toolkit: 'github', dona: 'ana', apelido: '' }, linear_c: { toolkit: 'linear', dona: 'ana', apelido: '' } };
  assert.deepEqual(substituidas(donas, ['linear'], 'gustavo'), { github: null, diretas: {} });
  const r = conexoesDaEntrada({ ...base, donas, p: 'gustavo', a: 'revy' });
  assert.equal(r.github, true);
  assert.deepEqual(r.diretas, ['linear']);
  assert.ok(!r.composio.includes('github_c'));
});
