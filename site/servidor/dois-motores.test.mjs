// A mesma conversa com dois motores (o gateway e o Claude Code), pelas rotas do painel. Motores falsos, sem rede de fora.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { criarAgente } from './agente.mjs';
import { criarClaudeCode } from './claude-code.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { usarFila } from '../../ops/empresa/brain.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const CONVERSA = '7d4c1f0e-8a52-4b7e-9d3a-1c2b3a4d5e6f', OUTRA = CONVERSA.replace(/f$/, '0');
const GATEWAY = '/api/agente/mensagem', CLAUDE = '/api/claude-code/mensagem';
const OCUPADA = 'Esta conversa ainda está respondendo. Aguarde ou abra outra.';

function cicloFalso() {
  const estados = new Map();
  return {
    estadoDe: (c) => estados.get(c) ?? null,
    preparar: async ({ conversa }) => { const iniciada = estados.get(conversa)?.iniciada ?? false; estados.set(conversa, { nome: null, iniciada }); return { cwd: '/w', branch: 'claude/x', ub: false, primeira: !iniciada, escrita: true }; },
    iniciou: (c) => { estados.get(c).iniciada = true; }, parou: () => {}, consumirParado: () => false,
    guardar: async () => ({ guardou: false }), fechar: async () => ({ mudou: false }), limparParadas: async () => [], navegador: () => 'nenhum',
  };
}
// `gateway` e `claude`: o que cada motor falso faz no turno. Quem segura o turno devolve uma promessa.
async function subir(t, { gateway = async () => 'do gateway', claude = async () => ({}), modulos = null, ...opcoes } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'dois-motores-'));
  mkdirSync(join(raiz, 'config')); mkdirSync(join(raiz, 'estado'));
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } })); writeFileSync(join(raiz, 'MEMORY.md'), '# F\n');
  if (modulos) writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  usarFila(raiz, filaEmMemoria()); definirSenha(raiz, 'ana', 'senha-de-ana-123');
  const claudeCode = criarClaudeCode({ raiz, home: join(raiz, 'casa'), estadoPassos: () => raiz, login: async () => ({ estado: 'logado', dica: '' }), ciclo: cicloFalso(), historico: async () => [],
    rodar: async (o) => { o.aoSessao?.(); return { texto: 'do claude', erro: null, sessao: o.sessao, custo: 0, uso: null, ...(await claude(o)) }; }, env: { OPENCODE_API_KEY: 'chave-de-teste' } });
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, agente: criarAgente({ raiz, perguntar: gateway, env: {} }), claudeCode, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, ...opcoes });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(async () => { s.closeAllConnections(); await new Promise((r) => s.close(r)); rmSync(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-de-ana-123' }) });
  const auth = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const csrf = (await (await fetch(url + '/api/agente', { headers: auth })).json()).csrf;
  const post = async (rota, corpo) => { const r = await fetch(url + rota, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }); return { status: r.status, corpo: await r.json() }; };
  return { raiz, post };
}
// Segura só o primeiro turno que passa por ela.
function porta(t) { let abrir, chegou, n = 0; const espera = new Promise((r) => { abrir = r; }), dentro = new Promise((r) => { chegou = r; }); t.after(() => abrir()); return { abrir, dentro, passar: async () => { if (n++) return; chegou(); await espera; } }; }

test('um motor respondendo: a mensagem para o outro na mesma conversa espera (503), outra conversa não, e a trava solta no fim', async (t) => {
  for (const [um, outro] of [[GATEWAY, CLAUDE], [CLAUDE, GATEWAY]]) {
    const p = porta(t);
    const a = await subir(t, um === GATEWAY ? { gateway: async () => { await p.passar(); return 'ok'; } } : { claude: async () => { await p.passar(); return {}; } });
    const primeira = a.post(um, { texto: 'um', conversa: CONVERSA });
    await p.dentro;
    assert.deepEqual(await a.post(outro, { texto: 'dois', conversa: CONVERSA.toUpperCase() }), { status: 503, corpo: { erro: OCUPADA } }, `${um} depois ${outro}`);
    assert.equal((await a.post(outro, { texto: 'dois', conversa: OUTRA })).status, 200);
    p.abrir();
    assert.equal((await primeira).status, 200);
    assert.equal((await a.post(outro, { texto: 'dois', conversa: CONVERSA })).status, 200);
  }
});

test('turno que falha, pedido recusado e turno parado também soltam a conversa para o outro motor', async (t) => {
  let falhar = true;
  const p = porta(t);
  const a = await subir(t, { gateway: async () => { if (falhar) throw new Error('caiu'); return 'ok'; }, claude: async (o) => { if (o.texto.includes('demora')) { p.passar(); await new Promise((r) => o.sinal.addEventListener('abort', r, { once: true })); throw Object.assign(new Error('parado'), { cancelado: true }); } return {}; } });
  assert.notEqual((await a.post(GATEWAY, { texto: 'um', conversa: CONVERSA })).status, 200);
  assert.equal((await a.post(CLAUDE, { texto: 'dois', conversa: CONVERSA })).status, 200);
  falhar = false;
  assert.equal((await a.post(CLAUDE, { texto: ' ', conversa: CONVERSA })).status, 400);
  assert.equal((await a.post(CLAUDE, { texto: 'oi', conversa: CONVERSA, apresentacao: true })).status, 400);
  assert.equal((await a.post(GATEWAY, { texto: 'tres', conversa: CONVERSA })).status, 200);
  const parada = a.post(CLAUDE, { texto: 'demora', conversa: CONVERSA });
  await p.dentro;
  assert.equal((await a.post(GATEWAY, { texto: 'quatro', conversa: CONVERSA })).status, 503);
  assert.equal((await a.post('/api/claude-code/cancelar', { conversa: CONVERSA })).status, 200);
  await parada;
  assert.equal((await a.post(GATEWAY, { texto: 'cinco', conversa: CONVERSA })).status, 200);
});

test('apagar um agente respondendo, em qualquer motor, dá 409 com frase simples; outro agente e o turno que acabou não seguram', async (t) => {
  const criar = (nome) => ({ dados: { nome, personagem: 'revy', faz: '', instrucoes: '', contas: [] } });
  for (const [rota, motor] of [[GATEWAY, 'gateway'], [CLAUDE, 'claude']]) {
    const p = porta(t);
    const a = await subir(t, { [motor]: async () => { await p.passar(); return motor === 'gateway' ? 'ok' : {}; }, regenerarConfig: async () => {} });
    for (const nome of ['Zq Um', 'Zq Dois']) assert.equal((await a.post('/api/agentes/criar', criar(nome))).status, 200);
    const turno = a.post(rota, { texto: 'um', conversa: CONVERSA, agente: 'zq-um' });
    await p.dentro;
    assert.deepEqual(await a.post('/api/agentes/apagar', { id: 'zq-um' }), { status: 409, corpo: { erro: 'Zq Um está trabalhando agora. Espere terminar ou pare a resposta antes de apagar.' } });
    assert.equal((await a.post('/api/agentes/apagar', { id: 'zq-dois' })).status, 200);
    p.abrir();
    assert.equal((await turno).status, 200);
    assert.equal((await a.post('/api/agentes/apagar', { id: 'zq-um' })).status, 200);
  }
});

test('apagar um agente com card aberto dá 409 com o número do card; com os cards fechados, apaga', async (t) => {
  let estado = 'pr-pronta';
  const banco = { consultar: async (sql, valores) => ({ rows: /from esteira_cards where agente = \$1/.test(sql) && valores[0] === 'zq-um' ? [{ numero: 20, agente: 'zq-um', estado: 'cancelado' }, { numero: 21, agente: 'zq-um', estado }] : [] }) };
  const a = await subir(t, { regenerarConfig: async () => {}, banco, esteira: {}, modulos: { desenvolvedor: true } });
  assert.equal((await a.post('/api/agentes/criar', { dados: { nome: 'Zq Um', personagem: 'revy', faz: '', instrucoes: '', contas: [] } })).status, 200);
  assert.deepEqual(await a.post('/api/agentes/apagar', { id: 'zq-um' }), { status: 409, corpo: { erro: 'Zq Um ainda tem o card 21 aberto. Termine ou cancele o card antes de apagar.' } });
  estado = 'feito';
  assert.equal((await a.post('/api/agentes/apagar', { id: 'zq-um' })).status, 200);
});

test('a resposta do DeepSeek pelo Claude Code entra nos gastos do painel', async (t) => {
  const linhas = [];
  const a = await subir(t, { claude: async () => ({ gasto: { entrada: 1000, cacheLido: 0, cacheEscrito: 0, saida: 1000 } }), gastos: { registrar: async (g) => { linhas.push(g); }, resumo: async () => ({ mes: 0, claudeMes: 0, conversa: 0 }) } });
  assert.equal((await a.post(CLAUDE, { texto: 'um', conversa: CONVERSA, modelo: 'claude-code-deepseek' })).status, 200);
  assert.equal((await a.post(CLAUDE, { texto: 'dois', conversa: CONVERSA })).status, 200);
  assert.deepEqual(linhas.map((l) => ({ ...l, custo: Number(l.custo.toFixed(8)) })), [{ pessoa: 'ana', conversa: CONVERSA, modelo: 'opencode-go/deepseek-v4.1-flash', custo: 0.00075 }]);
});

test('turno do gateway que falhou depois de gastar entra nos gastos; o que não gastou não', async (t) => {
  const linhas = [];
  const falhas = [Object.assign(new Error('caiu'), { status: 502, custo: 0.02 }), Object.assign(new Error('caiu'), { status: 502, custo: null })];
  const a = await subir(t, { agente: { estado: () => ({ disponivel: true, dono: 'ana', motivo: null, aviso: null }), andamento: () => [], falhas: () => [], enviar: async () => { throw falhas.shift(); } },
    gastos: { registrar: async (g) => { linhas.push(g); }, resumo: async () => ({ mes: 0, claudeMes: 0, conversa: 0 }) } });
  for (let i = 0; i < 2; i++) assert.equal((await a.post(GATEWAY, { texto: 'um', conversa: CONVERSA, modelo: 'opencode-go/deepseek-v4.1-flash' })).status, 502);
  assert.deepEqual(linhas, [{ pessoa: 'ana', conversa: CONVERSA, modelo: 'opencode-go/deepseek-v4.1-flash', custo: 0.02 }]);
});
