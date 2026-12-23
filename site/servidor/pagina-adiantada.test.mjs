// O <head> que adianta os módulos e as leituras (pagina-adiantada.mjs). O uso de cada link pelo navegador, e que ele não
// repete pedido, está em pagina-adiantada-layout.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { adiantar, entregaLeituraCedo, LEITURAS_CEDO, leiturasCedo } from './pagina-adiantada.mjs';
import { PAGINAS } from './server.mjs';

const versao = { fecho: (entradas, idioma) => (entradas.some((e) => e.endsWith('.css')) ? ['/tokens.css'] : [...(idioma ? [`/idiomas/${idioma}.mjs`] : []), ...entradas.map((e) => `/de${e}`)]) };
const HTML = '<head>\n<meta charset="utf-8">\n<title>X</title>\n<link rel="stylesheet" href="/casca.css">\n</head><script type="module" src="/trilho.js"></script><script src="/cedo.js"></script><script type="module" src="/tela.js"></script>';

test('os links entram antes do título: leituras, CSS e módulos, com os da tela antes dos da barra; nada inline', () => {
  const html = adiantar(HTML, { caminho: '/rotinas', consulta: '', idioma: 'en', versao, navegador: 'Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36' });
  const links = [...html.slice(0, html.indexOf('<title>')).matchAll(/<link rel="(\w+)"[^>]*href="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(links, ['preload /api/rotinas', 'preload /api/perfil', 'preload /api/agentes', 'preload /api/aprovacoes/pendentes', 'preload /tokens.css',
    'modulepreload /idiomas/en.mjs', 'modulepreload /de/tela.js', 'modulepreload /de/trilho.js']);
  assert.equal(html.replace(/<link rel="(?:preload|modulepreload)"[^>]*>\n/g, ''), HTML, 'só links a mais');
});

test('com o script da tela antes dos da barra, o que só a barra usa vem com prioridade baixa; com ele no fim, tudo igual', () => {
  const grafo = { '/tela.js': ['/comum.mjs'], '/trilho.js': ['/comum.mjs', '/so-da-barra.mjs'] };
  const v = { fecho: (entradas) => [...new Set(entradas.flatMap((e) => grafo[e] ?? []))] };
  const tela = '<script type="module" src="/tela.js"></script>', barra = '<script type="module" src="/trilho.js"></script>';
  const baixos = (corpo) => [...adiantar(`<title>X</title>${corpo}`, { caminho: '/', consulta: '', idioma: 'pt', versao: v }).matchAll(/href="([^"]+)" fetchpriority="low"/g)].map((m) => m[1]);
  assert.deepEqual(baixos(tela + barra), ['/so-da-barra.mjs']);
  assert.deepEqual(baixos(barra + tela), [], 'a tela espera a barra: nada fica para trás');
});

test('Safari, Chrome do iPhone e Firefox recebem os módulos, sem as leituras que pediriam de novo', () => {
  const html = adiantar(HTML, { caminho: '/', consulta: '', idioma: 'pt', versao, navegador: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/26.6 Safari/605.1.15' });
  assert.ok(html.includes('rel="modulepreload"') && !html.includes('as="fetch"'));
  assert.equal(entregaLeituraCedo('Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/159.0 Mobile/15E148 Safari/604.1'), false);
  assert.equal(entregaLeituraCedo('Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0'), false);
  assert.equal(entregaLeituraCedo(undefined), false);
});

test('o endereço da página só entra na leitura quando tem a forma esperada', () => {
  assert.ok(leiturasCedo('/quadro', '?agente=dev').includes('/api/esteira/cards?agente=dev'));
  assert.ok(leiturasCedo('/quadro', '').includes('/api/esteira/cards'));
  for (const ruim of ['"><script>alert(1)</script>', 'a b', '../x', 'A'.repeat(60)]) {
    for (const [c, nome] of [['/quadro', 'agente'], ['/agente', 'id'], ['/conversa', 'agente'], ['/conversa', 'abrir']]) {
      const lista = leiturasCedo(c, `?${nome}=${encodeURIComponent(ruim)}`);
      assert.ok(lista.every((u) => /^\/api\/[a-z/-]+$/.test(u)), `${c} ${ruim}: ${lista}`);
    }
  }
  assert.ok(!leiturasCedo('/quadro', '?agente=A%20B').includes('/api/esteira/cards'), 'a página pede com o agente do endereço, não o quadro inteiro');
});

test('conversa: a lista é a do agente do endereço; ?abrir= pede a conversa; ?de= deixa o /api/agente para a página', () => {
  const de = (q) => leiturasCedo('/conversa', q), id = '00000000-0000-4000-8000-000000000001';
  assert.ok(de('').includes('/api/conversas') && de('').includes('/api/agente'));
  assert.ok(de('?agente=dev').includes('/api/conversas?agente=dev') && !de('?agente=dev').includes('/api/conversas'));
  assert.ok(!de('?agente=revy').some((u) => u.startsWith('/api/conversas')));
  assert.ok(de(`?abrir=${id}`).includes(`/api/conversas?id=${id}`) && !de(`?abrir=${id}`).includes('/api/conversas'));
  assert.ok(!de('?de=mapa').includes('/api/agente'));
});

test('sem repetido, só /api, e só página que existe', () => {
  for (const c of Object.keys(LEITURAS_CEDO)) {
    assert.ok(c in PAGINAS, c);
    const l = leiturasCedo(c, '?agente=dev&id=dev');
    assert.equal(new Set(l).size, l.length, c);
    assert.ok(l.every((u) => u.startsWith('/api/')), c);
  }
});
