// Bot do Telegram de um agente pelo painel: conectar, desconectar, o estado e as rotas. Tokens falsos; o Telegram é um
// `buscar` falso e o gateway, `regenerar`/`reiniciar` falsos. Nenhum teste chama a rede nem reinicia serviço.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { conectarTelegram, desconectarTelegram, estadoTelegram } from './agentes-telegram.mjs';
import { aplicarAgente } from './agentes.mjs';
import { lerAgentes } from '../../ops/agente/agentes.mjs';
import { lerVariaveis } from '../../ops/comum/env-arquivo.mjs';
import { arquivoAgentes, arquivoPessoas, relativo } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const TOKEN = '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const OUTRO = '555555555:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const REVY = '987654321:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ENV = `# comentário que fica\nTELEGRAM_BOT_TOKEN=${REVY}\nOUTRA=1\n`;
const AGENTE = { personagem: 'financas', faz: 'x', instrucoes: '', modelo: 'claude', contas: [] };

async function fixture(t, { ligado = true } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'agentes-telegram-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true });
  await mkdir(join(raiz, 'privado', 'dono'), { recursive: true });
  await writeFile(join(raiz, '.env'), ENV);
  if (ligado) await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: { telegramAgentes: true } }));
  await writeFile(arquivoPessoas(raiz), JSON.stringify({
    dono: { dono: true, telegram: { id: 1000000009 } },
    ana: { agentes: ['financas'], telegram: { id: 1000000001 } },
    bia: { agentes: ['financas'] },
    caio: {},
  }));
  await writeFile(arquivoAgentes(raiz), JSON.stringify({ agentes: {
    financas: { ...AGENTE, nome: 'Finanças', criadoEm: '2026-12-01T00:00:00.000Z' },
    agenda: { ...AGENTE, nome: 'Agenda', personagem: 'agenda', criadoEm: '2026-12-02T00:00:00.000Z' },
  } }));
  return raiz;
}

// Telegram falso: cada token conhecido responde o getMe do bot dele; o resto é 401. `rede` faz o fetch lançar.
function telegramFalso({ rede = false, status = null } = {}) {
  const bots = { [TOKEN]: { id: 123456789, username: 'financas_k3f9_bot' }, [OUTRO]: { id: 555555555, username: 'agenda_x7p2_bot' }, [REVY]: { id: 987654321, username: 'revy_principal_bot' } };
  const f = async (url) => {
    f.n++;
    if (rede) throw new TypeError(`fetch failed ${url}`);
    if (status) return { ok: false, status, json: async () => ({ ok: false, error_code: status, description: 'x' }) };
    if (/\/getUpdates\?/.test(url)) { const offset = Number(new URL(url).searchParams.get('offset') ?? 0); return { ok: true, status: 200, json: async () => ({ ok: true, result: f.fila.filter((a) => a.update_id >= offset) }) }; }
    const token = /\/bot([^/]+)\/getMe$/.exec(url)?.[1], bot = bots[token];
    const corpo = bot ? { ok: true, result: { ...bot, is_bot: true } } : { ok: false, error_code: 401, description: 'Unauthorized' };
    return { ok: Boolean(bot), status: bot ? 200 : 401, json: async () => corpo };
  };
  f.n = 0; f.fila = [];
  return f;
}
const gateway = () => {
  const ordem = [];
  const regenerar = async () => { ordem.push('regenerar'); };
  const reiniciar = async () => { ordem.push('reiniciar'); return [{ nome: 'gateway', mortos: [], subiu: true }]; };
  return { ordem, regenerar, reiniciar };
};
const env = (raiz) => readFileSync(join(raiz, '.env'), 'utf8');
const registro = (raiz) => readFileSync(arquivoAgentes(raiz), 'utf8');
const conectar = (raiz, extra = {}) => { const g = gateway(); return { g, r: conectarTelegram({ raiz, id: 'financas', token: TOKEN, ...g, buscar: telegramFalso(), env: {}, ...extra }) }; };

test('conectar com token bom: .env ganha a variável, o registro ganha o @, regenerar antes de reiniciar, sem token na resposta', async (t) => {
  const raiz = await fixture(t); const { g, r } = conectar(raiz);
  const d = await r;
  assert.equal(env(raiz), `${ENV}TELEGRAM_BOT_TOKEN_FINANCAS=${TOKEN}\n`);
  assert.deepEqual(lerAgentes(raiz).financas.telegram, { usuario: 'financas_k3f9_bot', id: 123456789 });
  assert.ok(!registro(raiz).includes(TOKEN));
  assert.deepEqual(g.ordem, ['regenerar', 'reiniciar']);
  assert.deepEqual(d, { telegram: { usuario: 'financas_k3f9_bot' }, mexidos: [relativo.agentes] });
  assert.ok(!JSON.stringify(d).includes(TOKEN));
});

test('conectar de novo troca a linha do token no lugar, sem repetir nem mexer nas outras', async (t) => {
  const raiz = await fixture(t);
  await writeFile(join(raiz, '.env'), `TELEGRAM_BOT_TOKEN_FINANCAS=${OUTRO}\n${ENV}`);
  await conectar(raiz).r;
  assert.equal(env(raiz), `TELEGRAM_BOT_TOKEN_FINANCAS=${TOKEN}\n${ENV}`);
});

test('gateway recusou: .env e registro voltam byte a byte, a config é gerada de novo e nada reinicia', async (t) => {
  const raiz = await fixture(t), envAntes = env(raiz), regAntes = registro(raiz);
  let n = 0; const ordem = [];
  const regenerar = async () => { n++; if (n === 1) throw new Error(`recusou ${TOKEN}`); };
  await assert.rejects(conectarTelegram({ raiz, id: 'financas', token: TOKEN, regenerar, reiniciar: async () => { ordem.push('reiniciar'); }, buscar: telegramFalso(), env: {} }),
    (e) => e.status === 500 && e.message === 'O gateway recusou; nada foi salvo.');
  assert.equal(env(raiz), envAntes); assert.equal(registro(raiz), regAntes);
  assert.equal(n, 2); assert.deepEqual(ordem, []);
});

test('gateway recusou com o token já no .env: a linha antiga volta', async (t) => {
  const raiz = await fixture(t);
  await writeFile(join(raiz, '.env'), `${ENV}TELEGRAM_BOT_TOKEN_FINANCAS=${OUTRO}\n`);
  const antes = env(raiz);
  await assert.rejects(conectarTelegram({ raiz, id: 'financas', token: TOKEN, regenerar: async () => { throw new Error('não'); }, reiniciar: async () => [], buscar: telegramFalso(), env: {} }), (e) => e.status === 500);
  assert.equal(env(raiz), antes);
});

test('token recusado ou fora do formato: 400 com a frase, .env intacto; rede fora: 502; o token nunca vai no erro', async (t) => {
  const raiz = await fixture(t), antes = env(raiz), regAntes = registro(raiz);
  const ruim = '111111111:ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ';
  for (const token of [ruim, 'abc', '', undefined, 123]) {
    const g = gateway();
    await assert.rejects(conectarTelegram({ raiz, id: 'financas', token, ...g, buscar: telegramFalso(), env: {} }),
      (e) => e.status === 400 && e.message === 'Esse token não funcionou. Copie de novo a mensagem do BotFather.' && !e.message.includes(ruim), String(token));
    assert.deepEqual(g.ordem, []);
  }
  // Rede fora, 429 ou 5xx: não dá para conferir; nunca vira token recusado.
  for (const buscar of [telegramFalso({ rede: true }), telegramFalso({ status: 429 }), telegramFalso({ status: 503 })]) {
    await assert.rejects(conectarTelegram({ raiz, id: 'financas', token: TOKEN, ...gateway(), buscar, env: {} }),
      (e) => e.status === 502 && e.message === 'Não consegui falar com o Telegram agora. Tente de novo em instantes.');
  }
  assert.equal(env(raiz), antes); assert.equal(registro(raiz), regAntes);
});

test('o mesmo bot já num agente: 409 com o nome; o bot da Revy: 409', async (t) => {
  const raiz = await fixture(t);
  await conectarTelegram({ raiz, id: 'agenda', token: OUTRO, ...gateway(), buscar: telegramFalso(), env: {} });
  const antes = env(raiz);
  await assert.rejects(conectarTelegram({ raiz, id: 'financas', token: OUTRO, ...gateway(), buscar: telegramFalso(), env: {} }),
    (e) => e.status === 409 && e.message === 'Esse bot já está ligado a Agenda.');
  await assert.rejects(conectarTelegram({ raiz, id: 'financas', token: REVY, ...gateway(), buscar: telegramFalso(), env: {} }),
    (e) => e.status === 409 && e.message === 'Esse bot já está ligado a Revy.');
  // O token da Revy pode estar só no ambiente do processo.
  await writeFile(join(raiz, '.env'), 'OUTRA=1\n');
  await assert.rejects(conectarTelegram({ raiz, id: 'financas', token: REVY, ...gateway(), buscar: telegramFalso(), env: { TELEGRAM_BOT_TOKEN: REVY } }),
    (e) => e.status === 409 && e.message === 'Esse bot já está ligado a Revy.');
  assert.equal(lerAgentes(raiz).financas.telegram, undefined);
  assert.ok(antes.includes(`TELEGRAM_BOT_TOKEN_AGENDA=${OUTRO}`));
});

test('módulo desligado: 409; agente que não existe: 404; id torto: 400', async (t) => {
  const desligado = await fixture(t, { ligado: false });
  await assert.rejects(conectar(desligado).r, (e) => e.status === 409);
  const raiz = await fixture(t);
  await assert.rejects(conectar(raiz, { id: 'nao-existe' }).r, (e) => e.status === 404);
  await assert.rejects(conectar(raiz, { id: '../x' }).r, (e) => e.status === 400);
  assert.equal(env(raiz), ENV);
});

test('gateway não subiu de novo: conectado, com aviso', async (t) => {
  const raiz = await fixture(t);
  const d = await conectarTelegram({ raiz, id: 'financas', token: TOKEN, regenerar: async () => {}, reiniciar: async () => [{ nome: 'gateway', subiu: false }], buscar: telegramFalso(), env: {} });
  assert.equal(d.aviso, 'Conectado, mas o gateway não subiu de novo. Confira o painel de serviços.');
  assert.deepEqual(lerAgentes(raiz).financas.telegram.usuario, 'financas_k3f9_bot');
});

test('desconectar: o bloco sai, regenera, a variável sai do .env e o gateway reinicia', async (t) => {
  const raiz = await fixture(t); await conectar(raiz).r;
  const ordem = [];
  const regenerar = async () => { ordem.push(['regenerar', lerAgentes(raiz).financas.telegram === undefined, 'TELEGRAM_BOT_TOKEN_FINANCAS' in lerVariaveis(raiz)]); };
  const reiniciar = async () => { ordem.push(['reiniciar', 'TELEGRAM_BOT_TOKEN_FINANCAS' in lerVariaveis(raiz)]); return [{ subiu: true }]; };
  const d = await desconectarTelegram({ raiz, id: 'financas', regenerar, reiniciar });
  assert.deepEqual(ordem, [['regenerar', true, true], ['reiniciar', false]]);
  assert.equal(env(raiz), ENV);
  assert.equal(lerAgentes(raiz).financas.telegram, undefined);
  assert.deepEqual(d, { telegram: null, mexidos: [relativo.agentes] });
});

test('desconectar sem bot ligado: nada muda e o gateway não reinicia', async (t) => {
  const raiz = await fixture(t), regAntes = registro(raiz), g = gateway();
  assert.deepEqual(await desconectarTelegram({ raiz, id: 'financas', ...g }), { telegram: null, mexidos: [relativo.agentes] });
  assert.deepEqual(g.ordem, []); assert.equal(registro(raiz), regAntes); assert.equal(env(raiz), ENV);
});

test('desconectar com o gateway recusando: o bloco volta e a variável fica', async (t) => {
  const raiz = await fixture(t); await conectar(raiz).r;
  const envAntes = env(raiz), regAntes = registro(raiz); let n = 0, reiniciou = false;
  await assert.rejects(desconectarTelegram({ raiz, id: 'financas', regenerar: async () => { if (++n === 1) throw new Error('não'); }, reiniciar: async () => { reiniciou = true; } }), (e) => e.status === 500);
  assert.equal(env(raiz), envAntes); assert.equal(registro(raiz), regAntes); assert.equal(n, 2); assert.equal(reiniciou, false);
});

test('apagar o agente com bot: a variável sai só depois de regenerar passar e o gateway reinicia; se regenerar falha, fica tudo', async (t) => {
  const raiz = await fixture(t); await conectar(raiz).r;
  const ordem = [];
  const reiniciar = async () => { ordem.push(['reiniciar', 'TELEGRAM_BOT_TOKEN_FINANCAS' in lerVariaveis(raiz)]); return [{ nome: 'gateway', subiu: true }]; };
  await assert.rejects(aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: async () => { throw new Error('não'); }, reiniciar }), (e) => e.status === 500);
  assert.equal(lerVariaveis(raiz).TELEGRAM_BOT_TOKEN_FINANCAS, TOKEN); assert.deepEqual(ordem, []);
  const r = await aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: async () => { ordem.push(['regenerar', lerVariaveis(raiz).TELEGRAM_BOT_TOKEN_FINANCAS === TOKEN]); }, reiniciar });
  assert.deepEqual(ordem, [['regenerar', true], ['reiniciar', false]]);
  assert.equal(r.aviso, undefined);
  assert.equal(env(raiz), ENV);
});

test('apagar o agente com bot e o gateway sem subir (ou o reinício lançando): apaga mesmo assim, com aviso', async (t) => {
  const AVISO = 'Apagado, mas o gateway não subiu de novo. Confira o painel de serviços.';
  for (const reiniciar of [async () => [{ nome: 'gateway', subiu: false }], async () => { throw new Error('systemctl'); }]) {
    const raiz = await fixture(t); await conectar(raiz).r;
    const r = await aplicarAgente({ raiz, acao: 'apagar', id: 'financas', regenerar: async () => {}, reiniciar });
    assert.equal(r.aviso, AVISO); assert.equal(lerAgentes(raiz).financas, undefined); assert.equal(env(raiz), ENV);
  }
});

test('apagar agente sem bot não reinicia o gateway', async (t) => {
  const raiz = await fixture(t); let reiniciou = false;
  const r = await aplicarAgente({ raiz, acao: 'apagar', id: 'agenda', regenerar: async () => {}, reiniciar: async () => { reiniciou = true; } });
  assert.equal(reiniciou, false); assert.equal(r.aviso, undefined); assert.equal(env(raiz), ENV);
});

test('POST /api/agentes/apagar com bot reinicia o gateway pelo servidor', async (t) => {
  const raiz = await fixture(t); await conectar(raiz).r;
  const { g, entrar, post, rebaixar } = await subir(t, raiz);
  const dono = await entrar('dono', 'senha-do-dono-123'); await rebaixar();
  const r = await post(dono, '/api/agentes/apagar', { id: 'financas' });
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(g.ordem, ['regenerar', ['reiniciar', ['gateway']]]);
  assert.equal(env(raiz), ENV);
});

test('estadoTelegram: bot, link, quem usa e o getMe guardado por 5 min; sem bot, a sugestão', async (t) => {
  const raiz = await fixture(t);
  const sem = await estadoTelegram({ raiz, id: 'financas', buscar: telegramFalso(), agora: 0 });
  assert.equal(sem.bot, null); assert.equal(sem.conectado, false);
  assert.match(sem.sugestao.usuario, /^financas_[a-z0-9]{4}_bot$/); assert.equal(sem.sugestao.nome, 'Finanças');
  // Quem fala com o agente já aparece no bloco "Quem fala com ele": o estado do Telegram não repete a lista.
  assert.equal(Object.hasOwn(sem, 'quem'), false);
  await conectar(raiz).r;
  const buscar = telegramFalso();
  const e = await estadoTelegram({ raiz, id: 'financas', buscar, agora: 1000 });
  assert.deepEqual(e.bot, { usuario: 'financas_k3f9_bot', link: 'https://t.me/financas_k3f9_bot' });
  assert.equal(e.conectado, true); assert.equal(e.sugestao, null);
  assert.ok(!JSON.stringify(e).includes(TOKEN));
  await estadoTelegram({ raiz, id: 'financas', buscar, agora: 1000 + 4 * 60_000 });
  assert.equal(buscar.n, 1);
  await estadoTelegram({ raiz, id: 'financas', buscar, agora: 1000 + 5 * 60_000 });
  assert.equal(buscar.n, 2);
  // Token que deixou de valer: conectado false, sem o token em lugar nenhum.
  await writeFile(join(raiz, '.env'), 'TELEGRAM_BOT_TOKEN_FINANCAS=111111111:ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ\n');
  const caiu = await estadoTelegram({ raiz, id: 'financas', buscar, agora: 1000 + 20 * 60_000 });
  assert.equal(caiu.conectado, false);
  await assert.rejects(estadoTelegram({ raiz, id: 'nao-existe', buscar, agora: 0 }), (e) => e.status === 404);
});

test('estadoTelegram: sem conseguir conferir (rede, 429, 5xx), conectado é null e nada fica guardado', async (t) => {
  const raiz = await fixture(t); await conectar(raiz).r;
  let agora = 0;
  for (const buscar of [telegramFalso({ rede: true }), telegramFalso({ status: 429 }), telegramFalso({ status: 502 })]) {
    agora += 1000;
    const e = await estadoTelegram({ raiz, id: 'financas', buscar, agora });
    assert.equal(e.conectado, null); assert.equal(e.bot.usuario, 'financas_k3f9_bot');
  }
  // O próximo pedido pergunta de novo (nada guardado) e, com o Telegram de volta, vê o bot.
  const volta = telegramFalso();
  assert.equal((await estadoTelegram({ raiz, id: 'financas', buscar: volta, agora: agora + 1 })).conectado, true);
  assert.equal(volta.n, 1);
  // 401: recusado de verdade.
  await writeFile(join(raiz, '.env'), 'TELEGRAM_BOT_TOKEN_FINANCAS=111111111:ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ\n');
  assert.equal((await estadoTelegram({ raiz, id: 'financas', buscar: telegramFalso(), agora: agora + 10 * 60_000 })).conectado, false);
});

// Servidor de verdade (criarServidor) com gateway e Telegram falsos.
async function subir(t, raiz) {
  // A senha só se define para dono: a ana entra como dona e perde o papel antes dos pedidos (subir devolve `rebaixar`).
  const pessoas = await readFile(arquivoPessoas(raiz), 'utf8'), comAna = JSON.parse(pessoas);
  comAna.ana.dono = true; await writeFile(arquivoPessoas(raiz), JSON.stringify(comAna));
  definirSenha(raiz, 'dono', 'senha-do-dono-123'); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const rebaixar = () => writeFile(arquivoPessoas(raiz), pessoas);
  const g = gateway(), buscar = telegramFalso();
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: g.regenerar, esperaPareamentoMs: 40, reiniciar: (nomes) => { g.ordem.push(['reiniciar', nomes]); return [{ nome: 'gateway', subiu: true }]; }, buscarTelegram: buscar, env: { TELEGRAM_BOT_TOKEN: REVY } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const cookie = (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0];
    const csrf = (await (await fetch(url + '/api/pessoas', { headers: { cookie } })).json()).csrf;
    return { cookie, csrf };
  };
  const post = (quem, rota, corpo, csrf = quem.csrf) => fetch(url + rota, { method: 'POST', headers: { cookie: quem.cookie, 'content-type': 'application/json', ...(csrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) });
  return { url, g, entrar, post, rebaixar, buscar };
}

test('estadoTelegram com o módulo desligado: 409 sem bot (a tela some); com um bot que ficou, o estado (para desconectar)', async (t) => {
  const raiz = await fixture(t);
  await conectar(raiz).r;
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos: {} }));
  const ficou = await estadoTelegram({ raiz, id: 'financas', buscar: telegramFalso(), agora: 0 });
  assert.equal(ficou.bot.usuario, 'financas_k3f9_bot');
  await assert.rejects(estadoTelegram({ raiz, id: 'agenda', buscar: telegramFalso(), agora: 0 }),
    (e) => e.status === 409 && e.message === 'Os bots de agente no Telegram não estão ligados neste servidor.');
});

test('rotas: quem perdeu o papel 401, sem CSRF 403; o dono conecta, lê o estado sem o token, pega o QR e desconecta', async (t) => {
  const raiz = await fixture(t); const { url, g, entrar, post, rebaixar } = await subir(t, raiz);
  const dono = await entrar('dono', 'senha-do-dono-123'), ana = await entrar('ana', 'senha-da-ana-123');
  await rebaixar();
  assert.equal((await fetch(url + '/api/agentes/telegram?id=financas', { headers: { cookie: ana.cookie } })).status, 401);
  assert.equal((await fetch(url + '/api/agentes/telegram/qr?id=financas', { headers: { cookie: ana.cookie } })).status, 401);
  assert.equal((await post(ana, '/api/agentes/telegram/conectar', { id: 'financas', token: TOKEN }, dono.csrf)).status, 401);
  assert.equal((await post(dono, '/api/agentes/telegram/conectar', { id: 'financas', token: TOKEN }, null)).status, 403);
  assert.equal((await post(dono, '/api/agentes/telegram/conectar', { id: 'financas', token: TOKEN }, 'errado')).status, 403);
  assert.equal(env(raiz), ENV);
  const revy = await post(dono, '/api/agentes/telegram/conectar', { id: 'financas', token: REVY });
  assert.equal(revy.status, 409); assert.ok(!(await revy.text()).includes(REVY));
  const r = await post(dono, '/api/agentes/telegram/conectar', { id: 'financas', token: TOKEN });
  const texto = await r.text();
  assert.equal(r.status, 200); assert.ok(!texto.includes(TOKEN));
  assert.deepEqual(JSON.parse(texto), { telegram: { usuario: 'financas_k3f9_bot' }, commit: 'ok' });
  assert.deepEqual(g.ordem, ['regenerar', ['reiniciar', ['gateway']]]);
  const e = await fetch(url + '/api/agentes/telegram?id=financas', { headers: { cookie: dono.cookie } });
  const corpo = await e.text();
  assert.equal(e.status, 200); assert.equal(e.headers.get('cache-control'), 'no-store'); assert.ok(!corpo.includes(TOKEN)); assert.ok(!corpo.includes('AAAAAAAAAA'));
  assert.deepEqual(JSON.parse(corpo).bot, { usuario: 'financas_k3f9_bot', link: 'https://t.me/financas_k3f9_bot' });
  assert.equal(JSON.parse(corpo).conectado, true);
  const lista = await (await fetch(url + '/api/agentes?id=financas', { headers: { cookie: dono.cookie } })).json();
  assert.deepEqual(lista.agentes[0].telegram, { usuario: 'financas_k3f9_bot' });
  const qr = await fetch(url + '/api/agentes/telegram/qr?id=financas', { headers: { cookie: dono.cookie } });
  assert.equal(qr.status, 200); assert.equal(qr.headers.get('content-type'), 'image/svg+xml'); assert.match(await qr.text(), /^<svg/);
  assert.equal((await fetch(url + '/api/agentes/telegram/qr?id=agenda', { headers: { cookie: dono.cookie } })).status, 404);
  const fora = await post(dono, '/api/agentes/telegram/desconectar', { id: 'financas' });
  assert.equal(fora.status, 200); assert.deepEqual(await fora.json(), { telegram: null, commit: 'ok' });
  assert.equal(env(raiz), ENV);
  assert.equal(JSON.parse(await readFile(arquivoAgentes(raiz), 'utf8')).agentes.financas.telegram, undefined);
});

// ---- A Revy: o bot principal (TELEGRAM_BOT_TOKEN), sem depender do módulo telegramAgentes ----

const ENV_SEM = '# comentário que fica\nOUTRA=1\n';
async function fixtureRevy(t, { env: texto = ENV, dono = { id: 1000000009 }, cliente = {} } = {}) {
  const raiz = await fixture(t, { ligado: false });
  await writeFile(join(raiz, '.env'), texto);
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify(cliente));
  const pessoas = JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8'));
  pessoas.dono = dono === null ? { dono: true } : { dono: true, telegram: dono };
  await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas));
  return raiz;
}
const conectarRevy = (raiz, extra = {}) => { const g = gateway(), ambiente = { TELEGRAM_BOT_TOKEN: 'velho', OUTRA: '1' }; return { g, ambiente, r: conectarTelegram({ raiz, id: 'revy', token: TOKEN, ...g, buscar: telegramFalso(), env: ambiente, ...extra }) }; };
const desconectarRevy = (raiz, extra = {}) => { const g = gateway(), ambiente = { TELEGRAM_BOT_TOKEN: REVY }; return { g, ambiente, r: desconectarTelegram({ raiz, id: 'revy', ...g, env: ambiente, ...extra }) }; };

test('Revy, estado: com token, o bot, conectado e a conta do dono; não depende do módulo dos bots de agente', async (t) => {
  const raiz = await fixtureRevy(t, { dono: { id: 1000000009, grupo: -1009900000001 } });
  const e = await estadoTelegram({ raiz, id: 'revy', buscar: telegramFalso(), agora: 0 });
  assert.deepEqual(e, { revy: true, configurado: true, bot: { usuario: 'revy_principal_bot', link: 'https://t.me/revy_principal_bot' }, conectado: true, falta: null, grupo: true, sugestao: null });
  assert.ok(!JSON.stringify(e).includes(REVY));
});

test('Revy, estado: sem token vem a sugestão de nome e @; com token e sem a conta do dono, falta "pessoa"', async (t) => {
  const sem = await fixtureRevy(t, { env: ENV_SEM });
  const e = await estadoTelegram({ raiz: sem, id: 'revy', buscar: telegramFalso(), agora: 0 });
  assert.deepEqual({ ...e, sugestao: null }, { revy: true, configurado: false, bot: null, conectado: false, falta: null, grupo: false, sugestao: null });
  assert.match(e.sugestao.usuario, /^revy_[a-z0-9]{4}_bot$/); assert.equal(e.sugestao.nome, 'Revy');
  const semConta = await fixtureRevy(t, { dono: null });
  const f = await estadoTelegram({ raiz: semConta, id: 'revy', buscar: telegramFalso(), agora: 0 });
  assert.equal(f.falta, 'pessoa'); assert.equal(f.configurado, true); assert.equal(f.grupo, false);
});

test('Revy, estado: token recusado vira conectado false; sem conseguir conferir, conectado e bot são null, e o próximo pedido pergunta de novo', async (t) => {
  const raiz = await fixtureRevy(t, { env: '# x\nTELEGRAM_BOT_TOKEN=999999999:ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ\n' });
  const recusado = await estadoTelegram({ raiz, id: 'revy', buscar: telegramFalso(), agora: 0 });
  assert.equal(recusado.configurado, true); assert.equal(recusado.conectado, false); assert.equal(recusado.bot, null);
  const ok = await fixtureRevy(t); const buscar = telegramFalso({ rede: true });
  const e = await estadoTelegram({ raiz: ok, id: 'revy', buscar, agora: 0 });
  assert.equal(e.conectado, null); assert.equal(e.bot, null); assert.equal(e.configurado, true);
  await estadoTelegram({ raiz: ok, id: 'revy', buscar, agora: 1 });
  assert.equal(buscar.n, 2);
});

test('Revy, estado: telegram em "ocultar" do cliente.json dá 409; conectar e parear também', async (t) => {
  const raiz = await fixtureRevy(t, { cliente: { ocultar: ['telegram'] } });
  await assert.rejects(estadoTelegram({ raiz, id: 'revy', buscar: telegramFalso(), agora: 0 }), (e) => e.status === 409);
  await assert.rejects(conectarRevy(raiz).r, (e) => e.status === 409);
  assert.equal(env(raiz), ENV);
});

test('agente, telegram em "ocultar": 409 como a Revy, mesmo com os bots de agente ligados; o bot que ficou ainda aparece para desconectar', async (t) => {
  const raiz = await fixture(t);
  await conectar(raiz).r;
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ ocultar: ['telegram'], modulos: { telegramAgentes: true } }));
  const antes = env(raiz), oculto = (e) => e.status === 409 && e.message === 'O Telegram está desligado neste servidor.';
  await assert.rejects(estadoTelegram({ raiz, id: 'agenda', buscar: telegramFalso(), agora: 0 }), oculto);
  await assert.rejects(conectarTelegram({ raiz, id: 'agenda', token: OUTRO, buscar: telegramFalso(), env: {}, regenerar: async () => {}, reiniciar: async () => {} }), oculto);
  assert.equal(env(raiz), antes);
  assert.equal((await estadoTelegram({ raiz, id: 'financas', buscar: telegramFalso(), agora: 0 })).bot.usuario, 'financas_k3f9_bot');
});

test('Revy, conectar: troca a linha no lugar, regenera antes de reiniciar, o ambiente do painel vê o valor novo, sem token na resposta e sem mexer em arquivo versionado', async (t) => {
  const raiz = await fixtureRevy(t); const antes = await readFile(arquivoPessoas(raiz), 'utf8');
  const { g, ambiente, r } = conectarRevy(raiz);
  const d = await r;
  assert.equal(env(raiz), `# comentário que fica\nTELEGRAM_BOT_TOKEN=${TOKEN}\nOUTRA=1\n`);
  assert.deepEqual(g.ordem, ['regenerar', 'reiniciar']);
  assert.deepEqual(d, { telegram: { usuario: 'financas_k3f9_bot' }, falta: null, mexidos: [] });
  assert.equal(ambiente.TELEGRAM_BOT_TOKEN, TOKEN);
  assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), antes);
  assert.ok(!JSON.stringify(d).includes(TOKEN));
});

test('Revy, conectar sem token antes e sem a conta do dono: a linha entra no fim e a resposta diz falta "pessoa"', async (t) => {
  const raiz = await fixtureRevy(t, { env: ENV_SEM, dono: null });
  const { r, ambiente } = conectarRevy(raiz, { env: { OUTRA: '1' } });
  const d = await r;
  assert.equal(env(raiz), `${ENV_SEM}TELEGRAM_BOT_TOKEN=${TOKEN}\n`);
  assert.equal(d.falta, 'pessoa');
  void ambiente;
});

test('Revy, conectar: gateway recusou, o .env volta byte a byte, o ambiente também, a config é gerada de novo e nada reinicia', async (t) => {
  for (const [texto, antigo] of [[ENV, REVY], [ENV_SEM, undefined]]) {
    const raiz = await fixtureRevy(t, { env: texto }); const ordem = [], ambiente = antigo ? { TELEGRAM_BOT_TOKEN: antigo } : {};
    let n = 0;
    await assert.rejects(conectarTelegram({ raiz, id: 'revy', token: TOKEN, buscar: telegramFalso(), env: ambiente, regenerar: async () => { ordem.push('regenerar'); if (!n++) throw new Error('recusou ' + TOKEN); }, reiniciar: async () => { ordem.push('reiniciar'); return []; } }), (e) => e.status === 500 && !e.message.includes(TOKEN));
    assert.equal(env(raiz), texto); assert.deepEqual(ordem, ['regenerar', 'regenerar']); assert.equal(ambiente.TELEGRAM_BOT_TOKEN, antigo);
  }
});

test('Revy, conectar: bot que um agente já usa dá 409 com o nome; token recusado 400; rede fora 502; nada muda', async (t) => {
  const raiz = await fixtureRevy(t, { cliente: { modulos: { telegramAgentes: true } } });
  await conectarTelegram({ raiz, id: 'financas', token: OUTRO, ...gateway(), buscar: telegramFalso(), env: {} });
  const depois = env(raiz);
  await assert.rejects(conectarRevy(raiz, { token: OUTRO }).r, (e) => e.status === 409 && /Finanças/.test(e.message) && !e.message.includes(OUTRO));
  await assert.rejects(conectarRevy(raiz, { token: '111111111:ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ' }).r, (e) => e.status === 400);
  await assert.rejects(conectarRevy(raiz, { token: 'lixo' }).r, (e) => e.status === 400);
  await assert.rejects(conectarRevy(raiz, { buscar: telegramFalso({ rede: true }) }).r, (e) => e.status === 502);
  assert.equal(env(raiz), depois);
});

test('Revy, conectar com o gateway sem subir: conectado, com aviso; o aviso não leva o token', async (t) => {
  const raiz = await fixtureRevy(t);
  const d = await conectarRevy(raiz, { reiniciar: async () => [{ nome: 'gateway', subiu: false }] }).r;
  assert.match(d.aviso, /^Conectado, mas o gateway não subiu/);
});

test('Revy, desconectar: a linha sai, regenera ANTES de reiniciar (a config não pode citar o token), o ambiente perde o valor e a conta do dono, o grupo e os tópicos ficam', async (t) => {
  const raiz = await fixtureRevy(t, { dono: { id: 1000000009, grupo: -1009900000001, topicos: { rotinas: 2, alertas: 3 } } }); const pessoas = await readFile(arquivoPessoas(raiz), 'utf8');
  const { g, ambiente, r } = desconectarRevy(raiz);
  assert.deepEqual(await r, { telegram: null, mexidos: [] });
  assert.equal(env(raiz), ENV_SEM); assert.deepEqual(g.ordem, ['regenerar', 'reiniciar']); assert.equal('TELEGRAM_BOT_TOKEN' in ambiente, false);
  assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), pessoas);
});

test('Revy, desconectar sem token: nada muda e o gateway não reinicia; com o gateway recusando, a linha volta', async (t) => {
  const sem = await fixtureRevy(t, { env: ENV_SEM }); const { g, r } = desconectarRevy(sem);
  assert.deepEqual(await r, { telegram: null, mexidos: [] }); assert.deepEqual(g.ordem, []); assert.equal(env(sem), ENV_SEM);
  const raiz = await fixtureRevy(t); const ordem = []; let n = 0; const ambiente = { TELEGRAM_BOT_TOKEN: REVY };
  await assert.rejects(desconectarTelegram({ raiz, id: 'revy', env: ambiente, regenerar: async () => { ordem.push('regenerar'); if (!n++) throw new Error('x'); }, reiniciar: async () => { ordem.push('reiniciar'); return []; } }), (e) => e.status === 500);
  assert.equal(env(raiz), ENV); assert.deepEqual(ordem, ['regenerar', 'regenerar']); assert.equal(ambiente.TELEGRAM_BOT_TOKEN, REVY);
});

test('Revy, desconectar funciona com telegram oculto (limpar o que ficou)', async (t) => {
  const raiz = await fixtureRevy(t, { cliente: { ocultar: ['telegram'] } });
  await desconectarRevy(raiz).r;
  assert.equal(env(raiz), ENV_SEM);
});

test('rotas da Revy: quem perdeu o papel 401, sem CSRF 403; o dono lê o estado, conecta (sem commit: o .env não é versionado), pareia pelo link/QR, e desconecta', async (t) => {
  const raiz = await fixtureRevy(t, { dono: null, env: ENV_SEM }); const { url, g, entrar, post, rebaixar, buscar } = await subir(t, raiz);
  const dono = await entrar('dono', 'senha-do-dono-123'), ana = await entrar('ana', 'senha-da-ana-123');
  await rebaixar();
  const pessoasAntes = await readFile(arquivoPessoas(raiz), 'utf8');
  const get = (rota, quem = dono) => fetch(url + rota, { headers: { cookie: quem.cookie } });
  // colaborador e CSRF
  for (const rota of ['/api/agentes/telegram?id=revy', '/api/agentes/telegram/qr?id=revy', '/api/agentes/telegram/parear/qr']) assert.equal((await get(rota, ana)).status, 401, rota);
  for (const rota of ['conectar', 'desconectar', 'parear', 'parear/esperar']) {
    assert.equal((await post(ana, '/api/agentes/telegram/' + rota, { id: 'revy', token: TOKEN }, dono.csrf)).status, 401, 'colaborador ' + rota);
    assert.equal((await post(dono, '/api/agentes/telegram/' + rota, { id: 'revy', token: TOKEN }, null)).status, 403, 'sem csrf ' + rota);
    assert.equal((await post(dono, '/api/agentes/telegram/' + rota, { id: 'revy', token: TOKEN }, 'errado')).status, 403, 'csrf errado ' + rota);
  }
  assert.equal((await fetch(url + '/api/agentes/telegram/parear', { headers: { cookie: dono.cookie } })).status, 405);
  assert.equal(env(raiz), ENV_SEM); assert.deepEqual(g.ordem, []);
  // sem bot ainda: a sugestão; QR sem bot e pareamento sem bot dão erro claro
  const vazio = await get('/api/agentes/telegram?id=revy'), v = await vazio.json();
  assert.equal(vazio.headers.get('cache-control'), 'no-store'); assert.equal(v.configurado, false); assert.match(v.sugestao.usuario, /^revy_/); assert.ok(v.csrf);
  assert.equal((await get('/api/agentes/telegram/qr?id=revy')).status, 404);
  assert.equal((await post(dono, '/api/agentes/telegram/parear', { id: 'revy' })).status, 400);
  assert.equal((await get('/api/agentes/telegram/parear/qr')).status, 404);
  // conectar: 200 sem commit, sem o token, a Revy passa a faltar a conta do dono
  const c = await post(dono, '/api/agentes/telegram/conectar', { id: 'revy', token: TOKEN }), texto = await c.text();
  assert.equal(c.status, 200); assert.ok(!texto.includes(TOKEN));
  assert.deepEqual(JSON.parse(texto), { telegram: { usuario: 'financas_k3f9_bot' }, falta: 'pessoa' });
  assert.deepEqual(g.ordem, ['regenerar', ['reiniciar', ['gateway']]]);
  const e = await (await get('/api/agentes/telegram?id=revy')).json();
  assert.equal(e.configurado, true); assert.equal(e.falta, 'pessoa'); assert.equal(e.bot.usuario, 'financas_k3f9_bot'); assert.equal(e.conectado, true);
  const qr = await get('/api/agentes/telegram/qr?id=revy');
  assert.equal(qr.status, 200); assert.equal(qr.headers.get('content-type'), 'image/svg+xml');
  // parear: link com código, QR só da sessão que pediu, esperando, depois a mensagem do dono
  // Agente que não existe: 404 (o pareamento vale pelo bot de qualquer agente, mas o agente precisa existir).
  assert.equal((await post(dono, '/api/agentes/telegram/parear', { id: 'outro' })).status, 404);
  const p = await post(dono, '/api/agentes/telegram/parear', { id: 'revy' }), pd = await p.json();
  assert.equal(p.status, 200); assert.equal(pd.validadeMs, 300000); assert.match(pd.link, /^https:\/\/t\.me\/financas_k3f9_bot\?start=[A-Za-z0-9_-]{43}$/);
  const qrp = await get('/api/agentes/telegram/parear/qr');
  assert.equal(qrp.status, 200); assert.equal(qrp.headers.get('content-type'), 'image/svg+xml'); assert.equal(qrp.headers.get('cache-control'), 'no-store');
  assert.equal((await get('/api/agentes/telegram/parear/qr', ana)).status, 401);
  assert.equal((await post(dono, '/api/agentes/telegram/parear', { id: 'revy' })).status, 200, 'a mesma sessão pode pedir outro código');
  const link = (await (await post(dono, '/api/agentes/telegram/parear', { id: 'revy' })).json()).link;
  buscar.fila.push({ update_id: 5, message: { text: 'oi', chat: { id: 1000000009, type: 'private' }, from: { id: 1000000009, is_bot: false } } });
  const espera = await post(dono, '/api/agentes/telegram/parear/esperar', { id: 'revy' });
  assert.deepEqual(await espera.json(), { estado: 'esperando' });
  assert.equal(await readFile(arquivoPessoas(raiz), 'utf8'), pessoasAntes);
  buscar.fila.push({ update_id: 6, message: { text: '/start ' + new URL(link).searchParams.get('start'), chat: { id: 1000000009, type: 'private' }, from: { id: 1000000009, is_bot: false } } });
  const g0 = g.ordem.length;
  const pronto = await (await post(dono, '/api/agentes/telegram/parear/esperar', { id: 'revy' })).json();
  assert.deepEqual(pronto, { estado: 'pronto', commit: 'ok' });
  assert.deepEqual(g.ordem.slice(g0), ['regenerar', ['reiniciar', ['gateway']]]);
  assert.equal(JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8')).dono.telegram.id, 1000000009);
  assert.equal((await (await get('/api/agentes/telegram?id=revy')).json()).falta, null);
  assert.equal((await get('/api/agentes/telegram/parear/qr')).status, 404);
  assert.deepEqual(await (await post(dono, '/api/agentes/telegram/parear/esperar', { id: 'revy' })).json(), { estado: 'expirou' });
  // desconectar: sem commit; a conta do dono fica
  const d = await post(dono, '/api/agentes/telegram/desconectar', { id: 'revy' });
  assert.equal(d.status, 200); assert.deepEqual(await d.json(), { telegram: null });
  assert.equal(env(raiz), ENV_SEM);
  assert.equal(JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8')).dono.telegram.id, 1000000009);
  const depois = await (await get('/api/agentes/telegram?id=revy')).json();
  assert.equal(depois.configurado, false); assert.equal(depois.bot, null);
});

test('rotas da Revy: telegram oculto dá 409 no estado, no QR, em conectar e em parear', async (t) => {
  const raiz = await fixtureRevy(t, { cliente: { ocultar: ['telegram'] } }); const { url, entrar, post, rebaixar } = await subir(t, raiz);
  const dono = await entrar('dono', 'senha-do-dono-123'); await rebaixar();
  for (const rota of ['/api/agentes/telegram?id=revy', '/api/agentes/telegram/qr?id=revy']) assert.equal((await fetch(url + rota, { headers: { cookie: dono.cookie } })).status, 409, rota);
  assert.equal((await post(dono, '/api/agentes/telegram/conectar', { id: 'revy', token: TOKEN })).status, 409);
  assert.equal((await post(dono, '/api/agentes/telegram/parear', { id: 'revy' })).status, 409);
});

// ---- Todo agente igual à Revy: o mesmo formato de estado e o pareamento pelo bot do próprio agente ----

test('estadoTelegram de agente: o mesmo formato da Revy; com bot e sem a conta do dono, falta "pessoa"', async (t) => {
  const raiz = await fixture(t);
  const sem = await estadoTelegram({ raiz, id: 'financas', buscar: telegramFalso(), agora: 0 });
  assert.deepEqual({ ...sem, sugestao: null }, { configurado: false, bot: null, conectado: false, falta: null, grupo: false, sugestao: null });
  await conectar(raiz).r;
  const com = await estadoTelegram({ raiz, id: 'financas', buscar: telegramFalso(), agora: 0 });
  assert.deepEqual(com, { configurado: true, bot: { usuario: 'financas_k3f9_bot', link: 'https://t.me/financas_k3f9_bot' }, conectado: true, falta: null, grupo: false, sugestao: null });
  const pessoas = JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8'));
  pessoas.dono = { dono: true };
  await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas));
  assert.equal((await estadoTelegram({ raiz, id: 'financas', buscar: telegramFalso(), agora: 0 })).falta, 'pessoa');
});

test('rotas de agente: sem a conta do dono, conectar diz falta "pessoa" e o pareamento corre pelo bot do agente', async (t) => {
  const raiz = await fixture(t);
  const pessoas = JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8'));
  pessoas.dono = { dono: true };
  await writeFile(arquivoPessoas(raiz), JSON.stringify(pessoas));
  await writeFile(join(raiz, '.env'), ENV_SEM);
  const { url, entrar, post, rebaixar, buscar } = await subir(t, raiz);
  const dono = await entrar('dono', 'senha-do-dono-123'); await rebaixar();
  const get = (rota) => fetch(url + rota, { headers: { cookie: dono.cookie } });
  // sem bot ainda: o pareamento do agente pede o bot dele
  const semBot = await post(dono, '/api/agentes/telegram/parear', { id: 'financas' });
  assert.equal(semBot.status, 400); assert.match((await semBot.json()).erro, /Conecte o bot de Finanças/);
  const c = await (await post(dono, '/api/agentes/telegram/conectar', { id: 'financas', token: TOKEN })).json();
  assert.equal(c.falta, 'pessoa');
  assert.equal((await (await get('/api/agentes/telegram?id=financas')).json()).falta, 'pessoa');
  const p = await (await post(dono, '/api/agentes/telegram/parear', { id: 'financas' })).json();
  assert.match(p.link, /^https:\/\/t\.me\/financas_k3f9_bot\?start=[A-Za-z0-9_-]{43}$/);
  // a espera de outro agente não lê este pareamento
  assert.deepEqual(await (await post(dono, '/api/agentes/telegram/parear/esperar', { id: 'agenda' })).json(), { estado: 'expirou' });
  buscar.fila.push({ update_id: 7, message: { text: '/start ' + new URL(p.link).searchParams.get('start'), chat: { id: 1000000009, type: 'private' }, from: { id: 1000000009, is_bot: false } } });
  const pronto = await (await post(dono, '/api/agentes/telegram/parear/esperar', { id: 'financas' })).json();
  assert.equal(pronto.estado, 'pronto');
  assert.equal(JSON.parse(await readFile(arquivoPessoas(raiz), 'utf8')).dono.telegram.id, 1000000009);
  assert.equal((await (await get('/api/agentes/telegram?id=financas')).json()).falta, null);
});
