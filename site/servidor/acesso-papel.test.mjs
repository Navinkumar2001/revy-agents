import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { usarFila } from '../../ops/empresa/brain.mjs';
import { filaEmMemoria } from '../../ops/empresa/fila.mjs';
import { gravarSituacao } from '../../ops/conexoes/whatsapp-pessoal/comum.mjs';

const AGORA = Date.parse('2026-11-09T15:00:00Z');

// Colaborador não tem senha (só dono entra, quemEntra). O caso real é o de quem perdeu o papel com a sessão aberta.
async function subir(t, extra = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'acesso-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { pessoas: true, telegramMultipessoa: true, rotinas: true, voz: true } })); // as rotas de contas e a do Telegram só existem com o módulo ligado
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  definirSenha(raiz, 'gustavo', 'senha-do-gustavo-123');
  usarFila(raiz, filaEmMemoria()); // sem fila, /api/fila estoura antes de chegar na checagem de dono
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, agora: () => AGORA, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] }, ...extra });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const csrf = (await (await fetch(url + '/api/pessoas', { headers: { cookie } })).json()).csrf;
    return { cookie, csrf };
  };
  const tirarDono = (pessoa) => writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, [pessoa]: {} }));
  return { url, entrar, tirarDono, raiz };
}

const LEITURAS = ['/api/configuracoes', '/api/configuracoes/github', '/api/agente/turnos?conversa=00000000-0000-4000-8000-000000000001', '/api/whatsapp-pessoal', '/api/estado', '/api/pessoas', '/api/pessoas/uso?pessoa=gustavo', '/api/fila', '/api/rotinas/qualquer', '/api/rotinas', '/api/conversas', '/api/aprovacoes', '/api/aprovacoes/pendentes', '/api/arquivos/x.pdf', '/api/push', '/api/limites', '/api/monitor', '/api/monitor/erros', '/api/monitor/turno?id=1'];
const ESCRITAS = ['/api/whatsapp-pessoal/conectar', '/api/whatsapp-pessoal/agentes', '/api/whatsapp-pessoal/desconectar', '/api/whatsapp-pessoal/apagar-mensagens', '/api/composio/ligar', '/api/configuracoes/chave', '/api/configuracoes/github/entrar', '/api/configuracoes/github/esperar', '/api/pessoas/salvar', '/api/pessoas/adicionar', '/api/pessoas/telegram', '/api/skills/remover', '/api/skills/salvar', '/api/consumo/liberar', '/api/rotinas/liberar', '/api/rotinas/remover', '/api/rotinas/ligar', '/api/rotinas/horario', '/api/fila/aprovar', '/api/agente/mensagem', '/api/conversas/salvar', '/api/fontes/buscar', '/api/composio/atualizar', '/api/composio/adicionar', '/api/composio/renomear', '/api/composio/dona', '/api/fontes/remover', '/api/fontes/entrar', '/api/agente/voz/iniciar', '/api/agente/voz/contexto', '/api/agente/voz/ferramenta', '/api/agente/voz/fala', '/api/agente/voz/encerrar'];

// As que não são só do dono: antes respondiam a quem tinha perdido o papel.
const DE_QUEM_ENTRA = ['/api/agente', '/api/ajustes', '/api/banco', '/api/perfil', '/api/perfil/preferencias', '/api/projetos', '/api/projetos/colheita', '/api/versao-painel'];

test('quem deixa de ser dono perde a sessão na hora, em toda rota; o outro dono segue', async (t) => {
  const { url, entrar, tirarDono } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123'), gustavo = await entrar('gustavo', 'senha-do-gustavo-123');
  assert.equal((await fetch(url + '/api/fila', { headers: { cookie: ana.cookie } })).status, 200, 'dono vê a fila');
  await tirarDono('ana');
  const falhas = [];
  for (const rota of [...LEITURAS, ...DE_QUEM_ENTRA]) {
    const r = await fetch(url + rota, { headers: { cookie: ana.cookie }, redirect: 'manual' });
    if (r.status !== 401) falhas.push(`GET ${rota} respondeu ${r.status}`);
  }
  for (const rota of ESCRITAS) {
    const r = await fetch(url + rota, { method: 'POST', headers: { cookie: ana.cookie, 'content-type': 'application/json', 'x-painel-csrf': ana.csrf }, body: '{}' });
    if (r.status !== 401) falhas.push(`POST ${rota} respondeu ${r.status}`);
  }
  assert.deepEqual(falhas, []);
  const pagina = await fetch(url + '/mapa', { headers: { cookie: ana.cookie }, redirect: 'manual' });
  assert.deepEqual([pagina.status, pagina.headers.get('location')?.split('?')[0]], [302, '/entrar']);
  assert.equal((await fetch(url + '/api/fila', { headers: { cookie: gustavo.cookie } })).status, 200);
});

test('voltar a ser dono pede a senha de novo; pessoas.json que some por um instante não derruba ninguém', async (t) => {
  const { url, entrar, tirarDono, raiz } = await subir(t);
  const ana = await entrar('ana', 'senha-da-ana-123');
  const perfil = async () => (await fetch(url + '/api/perfil', { headers: { cookie: ana.cookie } })).status;
  const antes = await readFile(arquivoPessoas(raiz), 'utf8');
  await rm(arquivoPessoas(raiz));
  await perfil();
  await writeFile(arquivoPessoas(raiz), antes);
  assert.equal(await perfil(), 200);
  await tirarDono('ana');
  assert.equal(await perfil(), 401);
  await writeFile(arquivoPessoas(raiz), antes);
  assert.equal(await perfil(), 401);
});

test('tirar o papel de dono pela tela tira também os aparelhos que recebem aviso', async (t) => {
  const esquecidos = [];
  const push = new Proxy({ esquecer: async (p) => { esquecidos.push(p); } }, { get: (alvo, k) => alvo[k] ?? (async () => null) });
  const { url, entrar } = await subir(t, { push });
  const gustavo = await entrar('gustavo', 'senha-do-gustavo-123');
  const salvar = async () => (await fetch(url + '/api/pessoas/salvar', { method: 'POST', headers: { cookie: gustavo.cookie, 'content-type': 'application/json', 'x-painel-csrf': gustavo.csrf }, body: JSON.stringify({ pessoa: 'ana', papel: 'colaborador', desenvolvedor: false, liberado: [] }) })).status;
  assert.equal(await salvar(), 200);
  assert.equal(await salvar(), 200, 'salvar quem já não era dono não mexe em aparelho');
  assert.deepEqual(esquecidos, ['ana']);
});

test('dois donos: a conversa de um não abre para o outro', async (t) => {
  const { url, entrar } = await subir(t);
  const gustavo = await entrar('gustavo', 'senha-do-gustavo-123'), ana = await entrar('ana', 'senha-da-ana-123');
  const conversa = randomUUID();
  assert.equal((await fetch(`${url}/api/agente/passos?conversa=${conversa}`, { headers: { cookie: gustavo.cookie } })).status, 200);
  for (const rota of [`/api/agente/passos?conversa=${conversa}`, `/api/agente/turnos?conversa=${conversa}`]) {
    assert.equal((await fetch(url + rota, { headers: { cookie: ana.cookie } })).status, 404, rota);
  }
  const corpo = JSON.stringify({ conversa, valor: 1, ordem: 1, texto: 'oi' });
  for (const rota of ['/api/agente/cancelar', '/api/agente/mensagem', '/api/agente/resumir']) {
    const r = await fetch(url + rota, { method: 'POST', headers: { cookie: ana.cookie, 'content-type': 'application/json', 'x-painel-csrf': ana.csrf }, body: corpo });
    assert.equal(r.status, 404, rota);
  }
});

test('dois donos: o WhatsApp pessoal de um não aparece para o outro', async (t) => {
  const { url, entrar, raiz } = await subir(t);
  gravarSituacao(raiz, 'gustavo', { final: '9876', desde: AGORA, situacao: 'ligada' });
  const ana = await entrar('ana', 'senha-da-ana-123');
  const r = await fetch(url + '/api/whatsapp-pessoal', { headers: { cookie: ana.cookie } });
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const e = await r.json();
  assert.deepEqual([e.situacao, e.final, e.agentes], ['desconectada', null, []]);
  assert.equal(JSON.stringify(e).includes('9876'), false);
});

test('o dono lê /api/limites; ?atualizar=1 chega ao leitor', async (t) => {
  const pedidos = [];
  const limitesProvedores = { ler: async (op) => { pedidos.push(op); return { provedores: [{ id: 'opencode', nome: 'OpenCode Go', contas: [] }], agora: AGORA }; } };
  const { url, entrar } = await subir(t, { limitesProvedores });
  const ana = await entrar('ana', 'senha-da-ana-123');
  const r = await fetch(url + '/api/limites?atualizar=1', { headers: { cookie: ana.cookie } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await r.json()).provedores.map((p) => p.id), ['opencode']);
  assert.equal(pedidos[0].atualizar, true);
});

// Cartão de limite: Atualizar relê de verdade (atualizarLimites da conta) e "Mostrar no menu" grava a escolha.
// O claudeCode é um dublê: só atualizarLimites importa aqui; o resto responde vazio.
function claudeCodeDuble(chamadas) {
  const proprio = { atualizarLimites: async (conta) => { chamadas.push(conta); return {}; } };
  return new Proxy(proprio, { get: (alvo, k) => (k in alvo ? alvo[k] : () => undefined) });
}

test('POST /api/limites/atualizar lê a conta pelo atualizarLimites; pede CSRF, conta registrada e dono', async (t) => {
  const chamadas = [], leituras = [];
  const limitesProvedores = { ler: async (op) => { leituras.push(op); return { provedores: [], agora: AGORA }; } };
  const { url, entrar, tirarDono } = await subir(t, { limitesProvedores, claudeCode: claudeCodeDuble(chamadas) });
  const ana = await entrar('ana', 'senha-da-ana-123');
  const post = (corpo, csrf = ana.csrf) => fetch(url + '/api/limites/atualizar', { method: 'POST', headers: { cookie: ana.cookie, 'content-type': 'application/json', ...(csrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) });
  const r = await post({ conta: 'pessoal' });
  assert.equal(r.status, 200);
  assert.deepEqual(chamadas, ['pessoal']);
  assert.equal(leituras.at(-1).claudeLigado, true);
  assert.equal((await post({ conta: 'pessoal' }, null)).status, 403, 'sem CSRF');
  assert.equal((await post({ conta: 'nao-existe' })).status, 400);
  await tirarDono('ana');
  assert.equal((await post({ conta: 'pessoal' })).status, 401, 'não-dono');
  assert.deepEqual(chamadas, ['pessoal']);
});

test('POST /api/limites/menu grava a conta do menu fora do git e /api/limites passa a mostrá-la', async (t) => {
  const { url, entrar, raiz, tirarDono } = await subir(t);
  await mkdir(join(raiz, 'estado', 'claude-code'), { recursive: true });
  await writeFile(join(raiz, 'estado', 'claude-code', 'limites.json'), JSON.stringify({ pessoal: { janelas: { cincoHoras: { uso: 0.2, renovaEm: AGORA + 3_600_000 } }, lidoEm: AGORA } }));
  const ana = await entrar('ana', 'senha-da-ana-123');
  const post = (corpo, csrf = ana.csrf) => fetch(url + '/api/limites/menu', { method: 'POST', headers: { cookie: ana.cookie, 'content-type': 'application/json', ...(csrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) });
  assert.equal((await post({ conta: 'pessoal' }, null)).status, 403, 'sem CSRF');
  assert.equal((await post({ conta: 'nao-existe' })).status, 400);
  const r = await post({ conta: 'pessoal' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).provedores.find((p) => p.id === 'claude').menu, 'pessoal');
  assert.deepEqual(JSON.parse(await readFile(join(raiz, 'estado', 'claude-code', 'limites-menu.json'), 'utf8')), { conta: 'pessoal' });
  await tirarDono('ana');
  assert.equal((await post({ conta: 'pessoal' })).status, 401, 'não-dono');
});
