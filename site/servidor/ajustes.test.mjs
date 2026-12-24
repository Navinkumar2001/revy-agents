// Ajustes no servidor: o que cada papel recebe e o que o colaborador não consegue fazer mesmo chamando a rota na mão.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { notaDaSkill } from './contexto-da-conversa.mjs';
import { lerQuemUsa } from '../../ops/skills/quem-usa.mjs';
import { emMemoria } from '../../ops/aprovacao/autonomia-banco.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

async function subir(t) {
  const raiz = await mkdtemp(join(tmpdir(), 'ajustes-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { revy: { nome: 'Revy' }, horta: { nome: 'Horta', personagem: 'financas' }, obra: { nome: 'Obra', personagem: 'trabalho' } } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, senha: 'x', autonomia: emMemoria(), env: {}, agora: () => Date.now(), sincronizar: () => ({ status: 'ok' }), pausaSync: 0, uso: { listar: async () => [] } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); return new Promise((r) => s.close(r)); });
  const url = `http://127.0.0.1:${s.address().port}`;
  const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const ler = (rota) => fetch(url + rota, { headers: { cookie }, redirect: 'manual' });
  const escrever = (rota, csrf, corpo) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) });
  const virarColaborador = () => writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { agentes: ['horta'] } }));
  return { url, raiz, ler, escrever, virarColaborador };
}

test('/ajustes abre para o dono com todos os agentes; o colaborador não recebe agente nenhum', async (t) => {
  const { ler, virarColaborador } = await subir(t);
  assert.equal((await ler('/ajustes')).status, 200);
  const dono = await (await ler('/api/ajustes')).json();
  assert.equal(dono.dono, true);
  assert.deepEqual(dono.agentes.map((a) => a.id).sort(), ['horta', 'obra', 'revy']);
  assert.equal(dono.agentes[0].id, 'revy');
  assert.equal(dono.niveis.horta, 'precisa');
  assert.match(dono.versao, /^[\w-]{1,7}$/);

  await virarColaborador();
  assert.equal((await ler('/ajustes')).status, 200);
  const membro = await (await ler('/api/ajustes')).json();
  assert.equal(membro.dono, false);
  assert.deepEqual([membro.agentes, membro.niveis], [[], {}]);
});

test('o colaborador não lê nem muda o que é do dono pelas rotas das abas', async (t) => {
  const { ler, escrever, virarColaborador } = await subir(t);
  const { csrf } = await (await ler('/api/ajustes')).json();
  await virarColaborador();
  for (const rota of ['/api/agentes', '/api/estado', '/api/skills/lista', '/configuracoes']) {
    assert.ok([401, 403, 404].includes((await ler(rota)).status), `GET ${rota}`);
  }
  for (const [rota, corpo] of [['/api/agentes/autonomia', { id: 'horta', autonomia: 'sozinho', senha: 'senha-da-ana-123' }], ['/api/consumo/liberar', { pessoa: 'ana', modo: 'teto', usd: 100 }], ['/api/perfil/fuso', { fuso: 'Europe/Lisbon' }], ['/api/ajustes/skill', { skill: 'ata', agentes: [] }], ['/api/ajustes/silencio', { ligado: true, de: 22, ate: 7 }], ['/api/ajustes/limite', { agente: 'horta', usd: 100 }]]) {
    const r = await escrever(rota, csrf, corpo);
    assert.ok([401, 403, 404, 503].includes(r.status), `POST ${rota} respondeu ${r.status}`);
  }
});

test('quem usa cada skill: o dono grava, agente que não existe é recusado e a skill de fora não é chamada', async (t) => {
  const { raiz, ler, escrever } = await subir(t);
  await mkdir(join(raiz, 'Skills', 'ata'), { recursive: true });
  await writeFile(join(raiz, 'Skills', 'ata', 'SKILL.md'), '# Ata\n');
  await writeFile(join(raiz, 'SKILLS.md'), '| Skill | Quando |\n|---|---|\n| `ata` | ata |\n');
  const { csrf } = await (await ler('/api/ajustes')).json();
  assert.equal((await escrever('/api/ajustes/skill', csrf, { skill: 'ata', agentes: ['fantasma'] })).status, 400);
  assert.equal((await escrever('/api/ajustes/skill', csrf, { skill: '../x', agentes: [] })).status, 400);
  assert.equal((await escrever('/api/ajustes/skill', csrf, { skill: 'ata', agentes: ['horta'] })).status, 200);
  assert.deepEqual(lerQuemUsa(raiz), { ata: ['horta'] });
  assert.deepEqual((await (await ler('/api/ajustes')).json()).quemUsa, { ata: ['horta'] });
  assert.match(notaDaSkill(raiz, 'ata', { agente: 'horta' }), /ata/);
  assert.throws(() => notaDaSkill(raiz, 'ata', { agente: 'obra' }), /não é deste agente/);
  assert.throws(() => notaDaSkill(raiz, 'ata'), /não é deste agente/);
  assert.equal((await escrever('/api/ajustes/skill', csrf, { skill: 'ata', agentes: null })).status, 200);
  assert.deepEqual(lerQuemUsa(raiz), {});
});

test('limite do agente e silêncio: o dono grava, valor torto é recusado e /api/ajustes devolve os dois', async (t) => {
  const { ler, escrever } = await subir(t);
  const { csrf } = await (await ler('/api/ajustes')).json();
  assert.equal((await escrever('/api/ajustes/limite', csrf, { agente: 'fantasma', usd: 1 })).status, 400);
  assert.equal((await escrever('/api/ajustes/limite', csrf, { agente: 'horta', usd: -1 })).status, 400);
  assert.equal((await escrever('/api/ajustes/limite', csrf, { agente: 'horta', usd: 2 })).status, 200);
  assert.equal((await escrever('/api/ajustes/silencio', csrf, { ligado: true, de: 23, ate: 8 })).status, 200);
  const d = await (await ler('/api/ajustes')).json();
  assert.deepEqual(d.limites.horta, { usdPorDia: 2, base: 2, hoje: 0 });
  assert.deepEqual(d.silencio, { ligado: true, de: 23, ate: 8 });
});

test('os motivos de provedor que o servidor manda ao Consumo têm inglês', async () => {
  const { traduzirFrase } = await import('./idioma.mjs');
  for (const frase of ['provedor não informa saldo', 'provedor sem conferência', 'ainda não medido', 'sem saldo ou cota esgotada', 'chave recusada', 'conferência com erro', 'sem resposta', 'chave ausente']) assert.notEqual(traduzirFrase('en', frase), frase, frase);
});
