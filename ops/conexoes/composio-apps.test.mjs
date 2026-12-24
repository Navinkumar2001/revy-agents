import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pastaConexoes } from '../comum/caminhos.mjs';
import { extrairDaPagina, montarCatalogo, traduzirCategoria, lerApps, appDoCatalogo, lerCache, VALIDADE, PAGINA } from './composio-apps.mjs';

// Página no formato do Next: os dados vão em pedaços de texto JSON dentro de self.__next_f.push([1,"..."]).
const toolkit = (slug, nome, cat, gerenciado = true, extra = {}) => ({ id: 1, documentId: 'x' + slug, name: nome, slug, short_description: `${nome} is a tool. It does things.\nSecond line.`, logo_url: `https://logos.composio.dev/api/${slug}`, categories: [cat], is_live: true, is_composio_managed: gerenciado, authentication_methods: [{ id: 1, method_type: 'oauth2' }], ...extra });
function pagina(lista) {
  const dados = JSON.stringify({ toolkits: lista });
  const meio = Math.floor(dados.length / 2); // um objeto partido entre dois pedaços, como na página de verdade
  return `<html><script>self.__next_f.push([1,${JSON.stringify(dados.slice(0, meio))}])</script><script>self.__next_f.push([1,${JSON.stringify(dados.slice(meio))}])</script></html>`;
}
const VINTE = Array.from({ length: 22 }, (_, i) => toolkit(`app${String.fromCharCode(97 + i)}x`, `App ${i}`, 'data & analytics'));

test('extrairDaPagina: lê os toolkits, mesmo partidos entre pedaços; ignora fora do ar e slug estranho', () => {
  const html = pagina([toolkit('slack', 'Slack', 'collaboration & communication'), toolkit('velho', 'Velho', 'crm', true, { is_live: false }), toolkit('Mau-Slug', 'X', 'crm'), toolkit('chave', 'Chave {com} "aspas"', 'crm', false)]);
  const l = extrairDaPagina(html);
  assert.deepEqual(l.map(a => a.slug), ['slack', 'chave']);
  assert.deepEqual(l[0], { slug: 'slack', nome: 'Slack', descricao: 'Slack is a tool. It does things.', categorias: ['collaboration & communication'], gerenciado: true });
  assert.equal(l[1].nome, 'Chave {com} "aspas"');
  assert.equal(l[1].gerenciado, false);
  assert.deepEqual(extrairDaPagina('<html>nada</html>'), []);
});

test('traduzirCategoria: nomes da Composio em português; desconhecida vira Outros', () => {
  assert.equal(traduzirCategoria('productivity & project management'), 'Produtividade');
  assert.equal(traduzirCategoria('Document & File Management'), 'Documentos');
  assert.equal(traduzirCategoria('crm'), 'CRM e vendas');
  assert.equal(traduzirCategoria('social media'), 'Redes sociais');
  assert.equal(traduzirCategoria('direct mail automation'), 'Outros');
  assert.equal(traduzirCategoria(undefined), 'Outros');
});

test('montarCatalogo: só um clique ou conhecido, nome e frase em português, categorias na ordem e populares primeiro', () => {
  const brutos = [
    { slug: 'zzapp', nome: 'zz app', descricao: 'Zz is new. More.', categorias: ['collaboration & communication'], gerenciado: true },
    { slug: 'slack', nome: 'Slack', descricao: 'Slack is…', categorias: ['collaboration & communication'], gerenciado: true },
    { slug: 'gmail', nome: 'Gmail', descricao: '', categorias: ['collaboration & communication'], gerenciado: true },
    { slug: 'pipedrive', nome: 'Pipedrive', descricao: '', categorias: ['crm'], gerenciado: false }, // conhecido do motor
    { slug: 'obscuro', nome: 'Obscuro', descricao: '', categorias: ['crm'], gerenciado: false }, // pede credencial própria
    { slug: 'googlesuper', nome: 'Google Super', descricao: '', categorias: ['document & file management'], gerenciado: true },
    { slug: 'share_point', nome: 'Share point', descricao: '', categorias: ['collaboration & communication'], gerenciado: true },
    { slug: 'novo_x', nome: 'novo x', descricao: '', categorias: ['wi-fi management'], gerenciado: true },
  ];
  const c = montarCatalogo(brutos);
  // Documentos e CRM têm um app só nesta lista: vão para Outros, no fim (Pipedrive, popular, na frente).
  assert.deepEqual(c.map(a => a.id), ['gmail', 'slack', 'zzapp', 'pipedrive', 'novo_x', 'share_point']);
  assert.deepEqual(c[0], { id: 'gmail', nome: 'Gmail', categoria: 'Comunicação', descricao: 'Lê, procura e responde e-mails' });
  // App novo, sem linha em português: categoria traduzida, primeira frase em inglês e nome arrumado.
  assert.deepEqual(c[2], { id: 'zzapp', nome: 'Zz App', categoria: 'Comunicação', descricao: 'Zz is new' });
  // A lista em português corrige nome e categoria da Composio.
  assert.equal(c.at(-1).nome, 'SharePoint');
  assert.deepEqual(c.slice(3).map(a => a.categoria), ['Outros', 'Outros', 'Outros']);
  // Com três ou mais, a categoria fica.
  const tres = montarCatalogo(['hubspot', 'salesforce', 'attio'].map(slug => ({ slug, nome: slug, categorias: ['crm'], gerenciado: true })));
  assert.deepEqual(tres.map(a => a.categoria), ['CRM e vendas', 'CRM e vendas', 'CRM e vendas']);
});

test('lerApps: cache do dia responde sem rede; vencido responde o velho e renova; sem nada e sem rede, a lista reserva', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'apps-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  let agora = 1_000_000, pedidos = 0, html = pagina([toolkit('slack', 'Slack', 'collaboration & communication'), ...VINTE]);
  const buscar = async (url) => { pedidos++; assert.equal(url, PAGINA); return { ok: true, text: async () => html }; };
  const sem = async () => { throw new Error('sem rede'); };

  // Sem cache e sem rede: a lista reserva (em português), sem gravar nada.
  const reserva = await lerApps({ raiz, agora: () => agora, buscar: sem });
  assert.equal(reserva.em, null);
  assert.ok(reserva.apps.some(a => a.id === 'gmail' && a.categoria === 'Comunicação'));
  assert.equal(lerCache(raiz), null);

  // Primeira leitura com rede: baixa, grava e responde.
  const a = await lerApps({ raiz, agora: () => agora, buscar });
  assert.equal(pedidos, 1); assert.equal(a.em, agora);
  assert.ok(a.apps.some(x => x.id === 'slack'));
  assert.equal(lerCache(raiz).apps.length, 23);
  // Dentro do dia: não vai à rede.
  agora += VALIDADE - 1;
  await lerApps({ raiz, agora: () => agora, buscar });
  assert.equal(pedidos, 1);
  // Vencido: responde o que tinha e renova em segundo plano.
  agora += 2; html = pagina([toolkit('notion', 'Notion', 'productivity & project management'), ...VINTE]);
  const velho = await lerApps({ raiz, agora: () => agora, buscar });
  assert.ok(velho.apps.some(x => x.id === 'slack'));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(pedidos, 2);
  assert.ok((await lerApps({ raiz, agora: () => agora, buscar })).apps.some(x => x.id === 'notion'));
  // Página que mudou de formato não apaga o que já havia.
  agora += VALIDADE + 1; html = '<html>outro formato</html>';
  await lerApps({ raiz, agora: () => agora, buscar });
  await new Promise(r => setTimeout(r, 20));
  assert.ok(lerCache(raiz).apps.some(x => x.slug === 'notion'));
});

test('appDoCatalogo: só id da lista que a tela mostra; sem cache, vale a reserva', async t => {
  const raiz = await mkdtemp(join(tmpdir(), 'apps-')); t.after(() => rm(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.equal(appDoCatalogo(raiz, 'gmail').nome, 'Gmail');
  assert.equal(appDoCatalogo(raiz, 'fathom').nome, 'Fathom');
  assert.equal(appDoCatalogo(raiz, 'nao_existe'), null);
  assert.equal(appDoCatalogo(raiz, '../../etc'), null);
  assert.equal(appDoCatalogo(raiz, 42), null);
  await mkdir(pastaConexoes(raiz), { recursive: true });
  await writeFile(join(pastaConexoes(raiz), 'composio-apps.json'), JSON.stringify({ em: 1, apps: [{ slug: 'so_este', nome: 'Só Este', descricao: '', categorias: ['crm'], gerenciado: true }] }));
  assert.equal(appDoCatalogo(raiz, 'so_este').nome, 'Só Este');
  assert.equal(appDoCatalogo(raiz, 'gmail'), null);
});
