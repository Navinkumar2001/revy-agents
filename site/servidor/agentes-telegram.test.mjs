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
    const token = /\/bot([^/]+)\/getMe$/.exec(url)?.[1], bot = bots[token];
    const corpo = bot ? { ok: true, result: { ...bot, is_bot: true } } : { ok: false, error_code: 401, description: 'Unauthorized' };
    return { ok: Boolean(bot), status: bot ? 200 : 401, json: async () => corpo };
  };
  f.n = 0;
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

test('módulo desligado: 409; Revy: 400; agente que não existe: 404; id torto: 400', async (t) => {
  const desligado = await fixture(t, { ligado: false });
  await assert.rejects(conectar(desligado).r, (e) => e.status === 409);
  const raiz = await fixture(t);
  await assert.rejects(conectar(raiz, { id: 'revy' }).r, (e) => e.status === 400);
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
  await assert.rejects(estadoTelegram({ raiz, id: 'revy', buscar, agora: 0 }), (e) => e.status === 400);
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
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, regenerarConfig: g.regenerar, reiniciar: (nomes) => { g.ordem.push(['reiniciar', nomes]); return [{ nome: 'gateway', subiu: true }]; }, buscarTelegram: buscar, env: { TELEGRAM_BOT_TOKEN: REVY } });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const cookie = (await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) })).headers.get('set-cookie').split(';')[0];
    const csrf = (await (await fetch(url + '/api/pessoas', { headers: { cookie } })).json()).csrf;
    return { cookie, csrf };
  };
  const post = (quem, rota, corpo, csrf = quem.csrf) => fetch(url + rota, { method: 'POST', headers: { cookie: quem.cookie, 'content-type': 'application/json', ...(csrf && { 'x-painel-csrf': csrf }) }, body: JSON.stringify(corpo) });
  return { url, g, entrar, post, rebaixar };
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

test('rotas: colaborador 403, sem CSRF 403; o dono conecta, lê o estado sem o token, pega o QR e desconecta', async (t) => {
  const raiz = await fixture(t); const { url, g, entrar, post, rebaixar } = await subir(t, raiz);
  const dono = await entrar('dono', 'senha-do-dono-123'), ana = await entrar('ana', 'senha-da-ana-123');
  await rebaixar();
  assert.equal((await fetch(url + '/api/agentes/telegram?id=financas', { headers: { cookie: ana.cookie } })).status, 403);
  assert.equal((await fetch(url + '/api/agentes/telegram/qr?id=financas', { headers: { cookie: ana.cookie } })).status, 403);
  assert.equal((await post(ana, '/api/agentes/telegram/conectar', { id: 'financas', token: TOKEN }, dono.csrf)).status, 403);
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
