// Barra lateral do painel (trilho.html encaixado por pagina()): o HTML entregue tem as seções de hoje, com as mesmas
// regras de quem vê o quê, o pé com limites e a pessoa, o menu da pessoa de hoje e o sino fora da barra.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarServidor } from './server.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';

const barra = (html) => html.match(/<aside class="sb"[\s\S]*?<\/aside>/)?.[0] ?? '';
const secoes = (html) => [...(barra(html).match(/<nav class="sb-secoes[\s\S]*?<\/nav>/)?.[0] ?? '').matchAll(/<a [^>]*data-s="([a-z]+)"/g)].map((m) => m[1]);
const menu = (html) => [...(html.match(/<div class="eu-menu[\s\S]*?<\/form>/)?.[0] ?? '').matchAll(/<a [^>]*data-s="([a-z]+)"/g)].map((m) => m[1]);

async function subir(t, { modulos = {}, ocultar } = {}) {
  const raiz = await mkdtemp(join(tmpdir(), 'barra-painel-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  await mkdir(join(raiz, 'config'), { recursive: true }); await mkdir(join(raiz, 'estado'), { recursive: true }); await writeFile(join(raiz, '.env'), '');
  await writeFile(join(raiz, 'config', 'cliente.json'), JSON.stringify({ modulos, ...(ocultar ? { ocultar } : {}) }));
  // Colaborador não tem senha: como em acesso-papel.test.mjs, a Ana entra como dona e perde o papel com a sessão aberta.
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: { dono: true } }));
  definirSenha(raiz, 'gustavo', 'senha-do-dono-123'); definirSenha(raiz, 'ana', 'senha-da-ana-123');
  const s = criarServidor({ raiz, senha: 'x', sincronizar: () => ({ status: 'ok' }), pausaSync: 0, env: {} });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  const url = `http://127.0.0.1:${s.address().port}`;
  const entrar = async (usuario, senha) => {
    const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario, senha }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    return (rota) => fetch(url + rota, { headers: { cookie } }).then((x) => x.text());
  };
  const dono = await entrar('gustavo', 'senha-do-dono-123'), ana = await entrar('ana', 'senha-da-ana-123');
  await writeFile(arquivoPessoas(raiz), JSON.stringify({ gustavo: { dono: true }, ana: {} }));
  return { dono, ana };
}

test('dono: a barra tem Equipe, Conexões e Mapa (Rotinas só com o módulo), Nova conversa, Agentes e o pé; sem busca nem Avisos', async (t) => {
  const { dono } = await subir(t);
  const html = await dono('/');
  const b = barra(html);
  assert.ok(b, 'a barra veio no HTML');
  assert.ok(!html.includes('<!--trilho-->'));
  assert.ok(!html.includes('class="trilho'), 'o trilho flutuante saiu');
  assert.ok(!/class="eu"/.test(html), 'o botão de avatar solto saiu');
  assert.deepEqual(secoes(html), ['equipe', 'conexoes', 'mapa']);
  assert.match(b, /data-s="equipe" aria-current="page"/);
  assert.match(b, /id="sb-nova"[^>]*>[\s\S]*Nova conversa[\s\S]*Ctrl K/);
  assert.match(b, /id="sb-recolher"/);
  assert.match(b, /class="sb-agentes"/);
  // O pé: os limites e a pessoa, que abre o menu de hoje.
  assert.match(b, /class="sb-pe"[\s\S]*id="limites"[\s\S]*id="eu-botao"[^>]*aria-controls="eu-menu"/);
  assert.doesNotMatch(b, /<input|type="search"|Buscar/);
  assert.doesNotMatch(b, /data-s="(conversa|avisos|skills|projetos|memoria)"|Avisos/);
  // O sino fica fora da barra, com a marcação de hoje, e o menu da pessoa também.
  assert.match(html, /<\/aside>[\s\S]*id="notif-botao"/);
  assert.doesNotMatch(b, /notif-botao|id="eu-menu"/);
  assert.deepEqual(menu(html), ['perfil', 'pessoas', 'memoria', 'skills', 'projetos', 'consumo', 'saude', 'erros', 'atividade', 'configuracoes', 'tela']);
});

test('dono com Rotinas ligado: Rotinas entra na barra e acende na página dela', async (t) => {
  const { dono } = await subir(t, { modulos: { rotinas: true } });
  assert.deepEqual(secoes(await dono('/')), ['equipe', 'conexoes', 'mapa', 'rotinas']);
  assert.match(barra(await dono('/rotinas')), /data-s="rotinas" aria-current="page"/);
});

test('colaborador: só Equipe e Mapa na barra, sem os itens só do dono no menu', async (t) => {
  const { ana } = await subir(t, { modulos: { rotinas: true } });
  const html = await ana('/mapa');
  assert.deepEqual(secoes(html), ['equipe', 'mapa']);
  assert.match(barra(html), /data-s="mapa" aria-current="page"/);
  assert.deepEqual(menu(html), ['perfil', 'pessoas', 'skills', 'projetos', 'consumo', 'saude', 'erros', 'atividade']);
});

test('tela em ocultar sai do menu; na conversa nenhuma seção fica acesa', async (t) => {
  const { dono } = await subir(t, { ocultar: ['whatsapp', 'tela'] });
  assert.ok(!menu(await dono('/')).includes('whatsapp'));
  assert.ok(!menu(await dono('/')).includes('tela'));
  const conversa = await dono('/conversa');
  assert.ok(barra(conversa));
  assert.doesNotMatch(barra(conversa), /aria-current="page"/);
});

test('conversa: sem a coluna de histórico; a lista de conversas vem para morar embaixo do agente aberto na barra', async (t) => {
  const { dono } = await subir(t);
  const html = await dono('/conversa');
  assert.match(barra(html), /class="sb-agentes"[\s\S]*id="sb-lista"/);
  assert.doesNotMatch(html, /class="cv-lado|id="alternar-hist"|id="fechar-hist"|id="cv-fundo"/);
  assert.match(html, /id="cv-hist" class="sb-convs-caixa" hidden>[\s\S]*id="historico"[\s\S]*id="hist-mais"/);
});
