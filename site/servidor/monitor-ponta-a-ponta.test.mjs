// O Monitor de ponta a ponta: uma mensagem no chat vira uma linha no banco, a rota soma e a tela mostra. Só o `claude` é de
// mentira. As outras provas do Monitor testam cada lado sozinho; esta é a que quebra se um lado mudar sem o outro.
// FOTOS=<pasta> guarda os prints.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { encontrarChrome } from '../../ops/arquivos/arquivos.mjs';
import { criarFluxo } from '../../ops/claude-code/fluxo.mjs';
import { turnosNoBanco, usarTurnos } from '../../ops/observabilidade/turnos.mjs';
import { S, comBanco } from '../../ops/testes/esteira-de-teste.mjs';
import { painelDoChat } from '../../ops/testes/painel-do-chat.mjs';

const usa = (id, name, input) => ({ type: 'assistant', message: { id: `m-${id}`, content: [{ type: 'tool_use', id, name, input }] } });
const voltou = (id, content, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });
const falas = (linhas) => async (o) => {
  const fluxo = criarFluxo({ trace: true });
  for (const l of linhas) { for (const e of fluxo.linha(JSON.stringify(l)) ?? []) o.aoEvento?.(e); await new Promise((r) => setTimeout(r, 15)); }
  return { ...fluxo.resultado(), sessao: o.sessao };
};
const BOA = [usa('a', 'Read', { file_path: 'leia.md' }), voltou('a', 'conteúdo'), usa('b', 'Bash', { command: 'npm test' }), voltou('b', 'exit 1: o teste do carrinho falhou', true),
  { type: 'assistant', message: { id: 'm-fim', content: [{ type: 'text', text: 'Pronto' }] } },
  { type: 'result', subtype: 'success', is_error: false, result: 'Pronto', modelUsage: { x: { inputTokens: 1000, outputTokens: 50, cacheReadInputTokens: 9000, cacheCreationInputTokens: 10 } } }];
const ate = async (fn) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 30)); } assert.fail('a linha não chegou ao banco'); };

comBanco('uma resposta boa e uma que falhou no chat aparecem no Monitor, com os passos de cada uma', async (t, banco) => {
  const p = await painelDoChat(t, banco), quantas = async () => (await banco.consultar('select count(*)::int as n from turnos')).rows[0].n;
  usarTurnos(p.raiz, turnosNoBanco(async () => banco));

  await p.dizer('roda os testes da loja', S(1), falas(BOA));
  await ate(async () => (await quantas()) === 1);
  await assert.rejects(p.dizer('e agora publica', S(2), async (o) => { o.aoEvento?.({ tipo: 'passo', fase: 'inicio', id: 'z', tool: 'Bash', rotulo: 'Rodando um comando' }); throw new Error('Request timed out'); }), /timed out/);
  await ate(async () => (await quantas()) === 2);

  const m = await p.get('/api/monitor?periodo=1');
  assert.equal(m.total.n, 2); assert.equal(m.total.falhas, 1); assert.equal(m.total.tokens, 10_060);
  assert.deepEqual(m.agentes.map((a) => [a.id, a.n]), [['dev', 2]]);
  assert.equal(m.serie.reduce((n, h) => n + h.n, 0), 2);
  assert.deepEqual(m.ferramentas, [], 'com poucos usos, uma falha ainda não vira porcentagem');

  const e = await p.get('/api/monitor/erros?periodo=1');
  assert.equal(e.contagem.resposta, 1); assert.equal(e.contagem.ferramenta, 1);
  const daTool = e.itens.find((i) => i.fonte === 'ferramenta'), daResposta = e.itens.find((i) => i.fonte === 'resposta');
  assert.equal(daTool.nome, 'Rodando um comando'); assert.equal(daResposta.motivo, 'tempo'); assert.equal(daResposta.canal, 'painel');

  const boa = await p.get(`/api/monitor/turno?id=${daTool.turnos[0]}`);
  assert.match(JSON.stringify(boa.passos), /o teste do carrinho falhou/, 'os passos são os desta resposta, com o erro exato');
  assert.equal(boa.passos.filter((x) => x.ok === false).length, 1);
  assert.equal((await p.get(`/api/monitor/turno?id=${daResposta.turnos[0]}`)).resultado, 'falhou');

  const chrome = encontrarChrome();
  if (!chrome) return;
  const nav = await chromium.launch({ executablePath: chrome, headless: true }); t.after(() => nav.close());
  const ctx = await nav.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' }), [name, value] = p.cookie.split('=');
  await ctx.addCookies([{ name, value, url: p.url }]);
  const pg = await ctx.newPage(), erros = []; pg.on('pageerror', (x) => erros.push(x.message));
  const foto = async (nome) => { if (process.env.FOTOS) await pg.screenshot({ path: join(process.env.FOTOS, `${nome}.png`), fullPage: true }); };
  await pg.goto(`${p.url}/monitor?periodo=1`); await pg.locator('#mo-geral > :last-child').waitFor(); await foto('ponta-geral');
  assert.match(await pg.locator('#mo-geral').innerText(), /1 de 2 respostas falh/);
  await pg.goto(`${p.url}/monitor?aba=erros&periodo=1`); await pg.locator('#mo-erros > :last-child').waitFor(); await foto('ponta-erros');
  await pg.getByRole('button', { name: 'Ver os passos' }).first().click();
  await pg.getByRole('dialog').waitFor(); await pg.waitForTimeout(400); await foto('ponta-passos');
  assert.deepEqual(erros, []);
});
