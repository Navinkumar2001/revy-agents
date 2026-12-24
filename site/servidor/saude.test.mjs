import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { snapshot } from './estado.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';

const AGORA = Date.parse('2026-10-10T15:00:00Z');
const MIN = 60 * 1000;
const TG = { TELEGRAM_BOT_TOKEN: '1:SEGREDO_TOKEN', OPENCODE_API_KEY: 'SEGREDO_CHAVE' };
const EMAIL = { ...TG, ALERTA_PARA: 'gustavo@exemplo.com', ALERTA_SMTP_HOST: 'smtp.exemplo.com', ALERTA_SMTP_USUARIO: 'agente@exemplo.com', ALERTA_SMTP_SENHA: 'SEGREDO_SENHA' };

// Pasta com git e a última rodada das rotinas `haMin` minutos atrás (null: nunca rodaram).
function raiz(t, haMin = 3) {
  const r = mkdtempSync(join(tmpdir(), 'saude-'));
  t.after(() => rmSync(r, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  execFileSync('git', ['init', '-q', r]);
  mkdirSync(dirname(arquivoPessoas(r)), { recursive: true });
  if (haMin !== null) writeFileSync(join(r, '.git/brain-crons-estado.json'), JSON.stringify({ ultimaRodada: AGORA - haMin * MIN }));
  return r;
}

const pronto = async () => ({ json: async () => ({ ready: true, failing: [] }) });
const falhando = (...nomes) => async () => ({ json: async () => ({ ready: false, failing: nomes }) });
const caido = async () => { throw new Error('ECONNREFUSED 127.0.0.1:18789'); };

async function saude(t, { haMin, buscar = pronto, ambiente = EMAIL } = {}) {
  return (await snapshot({ raiz: raiz(t, haMin), agora: AGORA, buscar, ambiente })).saude;
}
const item = (s, id) => s.itens.find(i => i.id === id);
const resumoDe = s => s.itens.map(i => [i.id, i.estado, i.texto]);

test('saúde: tudo funcionando', async t => {
  const s = await saude(t);
  assert.equal(s.estado, 'ok');
  assert.equal(s.resumo, 'Tudo funcionando');
  assert.deepEqual(s.itens.map(i => [i.id, i.nome]), [['agente', 'Agente'], ['telegram', 'Telegram'], ['rotinas', 'Rotinas automáticas'], ['avisos', 'Avisos']]);
  assert.deepEqual(resumoDe(s), [
    ['agente', 'ok', 'Respondendo'],
    ['telegram', 'ok', 'Sem falha detectada'],
    ['rotinas', 'ok', 'Última verificação há 3 min'],
    ['avisos', 'ok', 'Ligados'],
  ]);
  assert.equal(item(await saude(t, { haMin: 0 }), 'rotinas').texto, 'Última verificação há menos de 1 min');
});

test('saúde: agente fora do ar deixa o Telegram sem informação', async t => {
  const s = await saude(t, { buscar: caido });
  assert.deepEqual(resumoDe(s).slice(0, 2), [
    ['agente', 'problema', 'Fora do ar. Se não voltar em alguns minutos, reinicie o Revy Agents.'],
    ['telegram', 'sem-informacao', 'Sem informação'],
  ]);
  assert.equal(s.estado, 'problema');
  assert.equal(s.resumo, 'Atenção: 1 problema');
  assert.equal(item(s, 'rotinas').estado, 'ok');
});

test('saúde: Telegram sem conexão com o agente respondendo', async t => {
  const s = await saude(t, { buscar: falhando('telegram') });
  assert.deepEqual(resumoDe(s).slice(0, 2), [
    ['agente', 'ok', 'Respondendo'],
    ['telegram', 'problema', 'Sem conexão com o Telegram. Confira o bot em Configurações.'],
  ]);
  assert.equal(s.resumo, 'Atenção: 1 problema');
});

test('saúde: agente iniciando ou com outra parte falhando fica em atenção', async t => {
  for (const buscar of [falhando(), falhando('startup-sidecars')]) {
    const s = await saude(t, { buscar });
    assert.deepEqual(resumoDe(s).slice(0, 2), [
      ['agente', 'atencao', 'Iniciando ou instável. Se continuar assim, reinicie o Revy Agents.'],
      ['telegram', 'sem-informacao', 'Sem informação'],
    ]);
    assert.equal(s.estado, 'atencao');
    assert.equal(s.resumo, 'Atenção: 1 problema');
  }
  const os2 = await saude(t, { buscar: falhando('startup-sidecars', 'telegram') });
  assert.equal(item(os2, 'agente').estado, 'atencao');
  assert.equal(item(os2, 'telegram').estado, 'problema');
  assert.equal(os2.estado, 'problema');
  assert.equal(os2.resumo, 'Atenção: 2 problemas');
});

test('saúde: rotinas paradas mostram desde quando, no horário de São Paulo', async t => {
  const s = await saude(t, { haMin: 45 });
  assert.deepEqual(resumoDe(s)[2], ['rotinas', 'problema', 'Paradas desde 10/10, 11:15. Reinicie o Revy Agents.']);
  assert.equal(s.resumo, 'Atenção: 1 problema');
});

test('saúde: rotinas que nunca rodaram', async t => {
  const s = await saude(t, { haMin: null });
  assert.deepEqual(resumoDe(s)[2], ['rotinas', 'atencao', 'Ainda não foram ligadas.']);
  assert.equal(s.estado, 'atencao');
  // Pasta sem git: não há onde ler a última rodada, e isso não derruba o snapshot.
  const semGit = mkdtempSync(join(tmpdir(), 'saude-sem-git-'));
  t.after(() => rmSync(semGit, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  const e = await snapshot({ raiz: semGit, agora: AGORA, buscar: pronto, ambiente: EMAIL });
  assert.equal(item(e.saude, 'rotinas').texto, 'Ainda não foram ligadas.');
});

test('saúde: avisos não configurados (sem email e sem grupo do Telegram)', async t => {
  for (const ambiente of [TG, { ...EMAIL, ALERTA_SMTP_SENHA: ' ' }]) {
    const s = await saude(t, { ambiente });
    assert.deepEqual(resumoDe(s)[3], ['avisos', 'sem-informacao', 'Não configurados. São opcionais e chegam pelo Telegram ou por e-mail.']);
    assert.equal(s.resumo, 'Tudo funcionando');
  }
});

test('saúde: os avisos ficam ligados com o grupo do Telegram, mesmo sem email', async t => {
  const r = raiz(t);
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true, telegram: { id: 1, grupo: -100, topicos: { alertas: 7 } } } }));
  const s = (await snapshot({ raiz: r, agora: AGORA, buscar: pronto, ambiente: TG })).saude;
  assert.deepEqual(resumoDe(s)[3], ['avisos', 'ok', 'Ligados']);
  // Telegram sem o tópico alertas e sem email: nada chega.
  writeFileSync(arquivoPessoas(r), JSON.stringify({ gustavo: { dono: true, telegram: { id: 1, grupo: -100 } } }));
  const sem = (await snapshot({ raiz: r, agora: AGORA, buscar: pronto, ambiente: TG })).saude;
  assert.deepEqual(resumoDe(sem)[3], ['avisos', 'sem-informacao', 'Não configurados. São opcionais e chegam pelo Telegram ou por e-mail.']);
});

test('saúde: consulta que quebra de qualquer jeito vira problema, nunca exceção', async t => {
  const quebrados = [
    () => { throw new TypeError('SEGREDO_SINCRONO'); },
    async () => ({ json: async () => { throw new SyntaxError('SEGREDO_JSON'); } }),
    async () => ({ json: async () => null }),
    async () => null,
  ];
  for (const buscar of quebrados) {
    const s = await saude(t, { buscar });
    assert.equal(item(s, 'agente').estado, 'problema');
    assert.equal(item(s, 'telegram').estado, 'sem-informacao');
    assert.ok(!JSON.stringify(s).includes('SEGREDO'));
  }
});

test('saúde: nenhum termo técnico chega à tela, em nenhum estado', async t => {
  const cenarios = [
    {},
    { buscar: caido },
    { buscar: falhando('telegram') },
    { buscar: falhando('startup-sidecars') },
    { buscar: falhando() },
    { haMin: 45 },
    { haMin: null },
    { ambiente: {} },
    { buscar: caido, haMin: 45, ambiente: {} },
  ];
  for (const cenario of cenarios) {
    const s = await saude(t, cenario);
    const texto = JSON.stringify(s).toLowerCase();
    for (const termo of ['readyz', 'gateway', 'sidecar', 'timer', '127.0.0.1', 'alerta_', 'cron', 'smtp', 'http', '18789', 'econnrefused', 'exemplo.com', 'segredo', 'detalhe', '.json', '.git'])
      assert.ok(!texto.includes(termo), `${termo} em ${texto}`);
    assert.equal(s.itens.length, 4);
    for (const i of s.itens) {
      assert.deepEqual(Object.keys(i), ['id', 'nome', 'estado', 'texto']);
      assert.ok(['ok', 'atencao', 'problema', 'sem-informacao'].includes(i.estado));
    }
  }
});

test('saúde: o servidor repassa a consulta injetada e entrega o bloco em /api/estado', async t => {
  const { criarServidor } = await import('./server.mjs');
  const chamadas = [];
  const s = criarServidor({ raiz: raiz(t), senha: 'uma-senha', agora: () => AGORA, env: TG, buscar: async url => { chamadas.push(url); return pronto(); } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'uma-senha' }) });
  const headers = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const estado = await (await fetch(url + '/api/estado', { headers })).json();
  assert.equal(chamadas.length, 1);
  assert.equal(estado.saude.itens[0].texto, 'Respondendo');
  // Saúde é aba do Monitor, em Ajustes, logo depois de Consumo.
  assert.equal((await fetch(url + '/ajustes', { headers })).status, 200);
  const monitor = readFileSync(new URL('../publico/ajustes-monitor.mjs', import.meta.url), 'utf8');
  assert.match(monitor, /const ABAS = \[\['consumo', [^\]]+\], \['saude'/);
});

test('saúde: Telegram sem token é opcional e não conta como problema', async t => {
  const s = await saude(t, { ambiente: { ...EMAIL, TELEGRAM_BOT_TOKEN: ' ' } });
  assert.deepEqual(resumoDe(s)[1], ['telegram', 'sem-informacao', 'Não configurado. É opcional.']);
  assert.equal(s.resumo, 'Tudo funcionando');
});

test('saúde: instalação nova, sem modelo nem canais: só o modelo é pendência, e nada manda o dono avisar o dono', async t => {
  const s = await saude(t, { ambiente: {} });
  assert.deepEqual(resumoDe(s)[0], ['agente', 'atencao', 'Falta a chave do OpenCode: o Telegram e as rotinas não respondem sem ela.']);
  assert.equal(s.resumo, 'Atenção: 1 problema');
  for (const cenario of [{ ambiente: {} }, { buscar: caido }, { buscar: falhando('telegram') }, { haMin: 45 }]) assert.doesNotMatch(JSON.stringify(await saude(t, cenario)), /avise o dono/i);
});

test('com o estado do Telegram conferido pelo painel, o item afirma o que foi lido', async () => {
  const { snapshot } = await import('./estado.mjs');
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const raiz = mkdtempSync(join(tmpdir(), 'saude-canal-'));
  mkdirSync(dirname(arquivoPessoas(raiz)), { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true, telegram: { id: 1 } } }));
  const pronto = async () => ({ json: async () => ({ ready: true, failing: [] }) });
  const item = async (telegram, buscar = pronto) => (await snapshot({ raiz, buscar, ambiente: TG, telegram })).saude.itens.find(i => i.id === 'telegram');
  assert.deepEqual(await item({ conectado: true, bot: 'gustavo_bot', ultimoEnvio: null }), { id: 'telegram', nome: 'Telegram', estado: 'ok', texto: 'Conectado' });
  assert.deepEqual(await item({ conectado: true, bot: 'gustavo_bot', ultimoEnvio: '2026-10-10T14:00:00Z' }), { id: 'telegram', nome: 'Telegram', estado: 'ok', texto: 'Conectado. Último aviso enviado em 10/10, 11:00' });
  assert.deepEqual(await item({ conectado: false, bot: null, ultimoEnvio: null }), { id: 'telegram', nome: 'Telegram', estado: 'problema', texto: 'Sem resposta do Telegram. Confira o bot em Configurações.' });
  assert.equal((await item(undefined)).texto, 'Sem falha detectada');
  // Agente fora do ar manda: o que o painel leu antes não vale mais.
  assert.equal((await item({ conectado: true, bot: 'x', ultimoEnvio: null }, async () => { throw new Error('fora'); })).texto, 'Sem informação');
});

test('saúde: Telegram conectado mas sem o ID do dono cadastrado fica em atenção', async () => {
  const raizSemId = mkdtempSync(join(tmpdir(), 'saude-sem-id-'));
  mkdirSync(dirname(arquivoPessoas(raizSemId)), { recursive: true });
  writeFileSync(arquivoPessoas(raizSemId), JSON.stringify({ gustavo: { dono: true } }));
  const i = (await snapshot({ raiz: raizSemId, buscar: pronto, ambiente: TG, telegram: { conectado: true, bot: 'gustavo_bot', ultimoEnvio: null } })).saude.itens.find(x => x.id === 'telegram');
  assert.equal(i.estado, 'atencao');
  assert.equal(i.texto, 'Conectado, mas falta parear o Telegram do dono em Configurações.');
  rmSync(raizSemId, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 });
});

// ---- Canal WhatsApp na Saúde (peça 3 da fase 2) ----

// Raiz de `raiz()` com o módulo e as pessoas pedidos: o predicado (whatsappAtivo) sai desse conteúdo.
function raizZap(t, { modulos = {}, pessoas = { ana: { dono: true, numero: '+5551900000001' } } } = {}) {
  const r = raiz(t);
  writeFileSync(arquivoPessoas(r), JSON.stringify(pessoas));
  writeFileSync(join(r, 'config', 'cliente.json'), JSON.stringify({ modulos }));
  return r;
}
const ATIVO = { modulos: { whatsapp: true } };
const zap = (r, { canalWhatsapp, buscar = pronto } = {}) => snapshot({ raiz: r, agora: AGORA, buscar, ambiente: EMAIL, canalWhatsapp }).then(e => item(e.saude, 'canal-whatsapp'));

test('saúde: sem o canal ativo a lista é a de hoje, mesmo com estado do canal na mão', async t => {
  const chavesHoje = ['agente', 'telegram', 'rotinas', 'avisos'];
  for (const cfg of [{}, { modulos: { whatsapp: true }, pessoas: { ana: { dono: true } } }, { modulos: {} }]) {
    const e = await snapshot({ raiz: raizZap(t, cfg), agora: AGORA, buscar: pronto, ambiente: EMAIL, canalWhatsapp: 'desconectado' });
    assert.deepEqual(e.saude.itens.map(i => i.id), chavesHoje);
    assert.equal(e.saude.estado, 'ok');
  }
});

test('saúde: com o canal ativo, a linha WhatsApp da Revy vem depois do Telegram e traz o texto do estado lido', async t => {
  const { TEXTOS } = await import('./canal-whatsapp.mjs');
  const r = raizZap(t, ATIVO);
  const e = await snapshot({ raiz: r, agora: AGORA, buscar: pronto, ambiente: EMAIL, canalWhatsapp: 'desconectado' });
  assert.deepEqual(e.saude.itens.map(i => i.id), ['agente', 'telegram', 'canal-whatsapp', 'rotinas', 'avisos']);
  assert.deepEqual(item(e.saude, 'canal-whatsapp'), { id: 'canal-whatsapp', nome: 'WhatsApp da Revy', estado: 'problema', texto: TEXTOS.desconectado.texto });
  assert.equal(e.saude.estado, 'problema');
  assert.deepEqual(await zap(r, { canalWhatsapp: 'conectado' }), { id: 'canal-whatsapp', nome: 'WhatsApp da Revy', estado: 'ok', texto: TEXTOS.conectado.texto });
  assert.deepEqual((await zap(r, { canalWhatsapp: 'reconectando' })).estado, 'atencao');
  assert.equal((await zap(r, { canalWhatsapp: 'indisponivel' })).texto, TEXTOS.indisponivel.texto);
  // Sem leitura (ainda não conferiu, ou deu erro): vale só a ausência de falha.
  assert.deepEqual(await zap(r, {}), { id: 'canal-whatsapp', nome: 'WhatsApp da Revy', estado: 'ok', texto: 'Sem falha detectada' });
});

test('saúde: o canal falhando no agente manda sobre o que foi lido; agente fora do ar deixa sem informação', async t => {
  const r = raizZap(t, ATIVO);
  const falha = await zap(r, { canalWhatsapp: 'conectado', buscar: falhando('whatsapp') });
  assert.deepEqual(falha, { id: 'canal-whatsapp', nome: 'WhatsApp da Revy', estado: 'problema', texto: 'Desconectado. É preciso ler o QR code de novo.' });
  assert.deepEqual(await zap(r, { canalWhatsapp: 'conectado', buscar: caido }), { id: 'canal-whatsapp', nome: 'WhatsApp da Revy', estado: 'sem-informacao', texto: 'Sem informação' });
  // Outra parte do agente instável: não dá para afirmar nada do canal, nem o que foi lido antes.
  assert.equal((await zap(r, { canalWhatsapp: 'conectado', buscar: falhando('telegram') })).estado, 'sem-informacao');
  // A falha do próprio canal não deixa o Telegram sem informação por engano: o Telegram segue a regra de hoje.
  assert.equal((await snapshot({ raiz: r, agora: AGORA, buscar: falhando('whatsapp'), ambiente: EMAIL })).saude.itens.find(i => i.id === 'telegram').estado, 'sem-informacao');
});

// Servidor com o canal falso: conta as leituras do gateway e deixa o relógio na mão.
async function painelZap(t, cfg, { conferirWhatsapp = true } = {}) {
  const { criarServidor } = await import('./server.mjs');
  let agora = AGORA, lidas = 0, estado = 'conectado';
  const canalWhatsapp = { estado: async () => { lidas++; return { estado }; } };
  const s = criarServidor({ raiz: raizZap(t, cfg), senha: 'uma-senha', agora: () => agora, buscar: pronto, canalWhatsapp, conferirWhatsapp });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrada = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'dono', senha: 'uma-senha' }) });
  const headers = { cookie: entrada.headers.get('set-cookie').split(';')[0] };
  const ler = async () => (await fetch(url + '/api/estado', { headers })).json();
  const quieto = () => new Promise(r => setTimeout(r, 30));
  return { ler, quieto, lidas: () => lidas, passar: ms => { agora += ms; }, mudar: e => { estado = e; } };
}

test('saúde no servidor: sem o canal ativo o gateway não é lido e a linha não existe', async t => {
  for (const cfg of [{}, { modulos: { whatsapp: true }, pessoas: { ana: { dono: true } } }]) {
    const p = await painelZap(t, cfg);
    const e = await p.ler(); await p.quieto(); await p.ler();
    assert.equal(p.lidas(), 0);
    assert.deepEqual(e.saude.itens.map(i => i.id), ['agente', 'telegram', 'rotinas', 'avisos']);
  }
});

test('saúde no servidor: com o canal ativo lê o gateway no máximo uma vez por minuto, e só com conferirWhatsapp', async t => {
  const { TEXTOS } = await import('./canal-whatsapp.mjs');
  const p = await painelZap(t, ATIVO);
  const primeira = await p.ler(); await p.quieto();
  assert.equal(item(primeira.saude, 'canal-whatsapp').texto, 'Sem falha detectada');
  const segunda = await p.ler(); await p.quieto(); await p.ler();
  assert.equal(item(segunda.saude, 'canal-whatsapp').texto, TEXTOS.conectado.texto);
  assert.equal(p.lidas(), 1);
  p.passar(61_000); p.mudar('desconectado');
  await p.ler(); await p.quieto();
  assert.equal(p.lidas(), 2);
  assert.equal(item((await p.ler()).saude, 'canal-whatsapp').estado, 'problema');
  const sem = await painelZap(t, ATIVO, { conferirWhatsapp: false });
  await sem.ler(); await sem.quieto(); await sem.ler();
  assert.equal(sem.lidas(), 0);
});

function comCliente(t, conteudo) {
  const r = raiz(t);
  mkdirSync(join(r, 'config'), { recursive: true });
  writeFileSync(join(r, 'config', 'cliente.json'), typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo));
  return r;
}
const saudeDe = async r => (await snapshot({ raiz: r, agora: AGORA, buscar: pronto, ambiente: EMAIL })).saude;

test('saúde: config do cliente ilegível vira problema no topo, com o arquivo', async t => {
  const s = await saudeDe(comCliente(t, '{ quebrado'));
  assert.deepEqual(s.itens[0], { id: 'config', nome: 'Configuração', estado: 'problema', texto: 'A config do cliente (config/cliente.json) não abre: tudo voltou ao padrão e a trava dos repos só leitura está desligada. Avise o dono.' });
  assert.equal(s.estado, 'problema');
  assert.equal(s.resumo, 'Atenção: a trava dos repos só leitura está desligada');
});

test('saúde: campo repos inválido aparece com destaque; outro campo só em atenção', async t => {
  const s = await saudeDe(comCliente(t, { nome: 7, repos: { donos: ['--'] } }));
  assert.deepEqual(s.itens[0], { id: 'config', nome: 'Configuração', estado: 'problema', texto: 'A config do cliente (config/cliente.json) tem um erro no campo repos: a trava dos repos só leitura está desligada. Também com erro: nome. Avise o dono.' });
  assert.equal(s.resumo, 'Atenção: a trava dos repos só leitura está desligada');
  const leve = await saudeDe(comCliente(t, { canalMotor: 'dev' }));
  assert.deepEqual(leve.itens[0], { id: 'config', nome: 'Configuração', estado: 'atencao', texto: 'A config do cliente (config/cliente.json) tem um erro no campo canalMotor: ele voltou ao padrão. Avise o dono.' });
  assert.equal(leve.resumo, 'Atenção: 1 problema');
});

test('saúde: config do cliente certa não mostra o item', async t => {
  const s = await saudeDe(comCliente(t, { nome: 'Escritório', repos: { soLeitura: ['empresa/app'] } }));
  assert.equal(item(s, 'config'), undefined);
  assert.equal(s.estado, 'ok');
});
