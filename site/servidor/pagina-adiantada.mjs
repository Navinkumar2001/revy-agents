// O <head> pede de uma vez o que a página buscaria em cascata. De longe cada ida e volta custa ~280 ms: o HTML citava o
// quadro.js, que importava o idioma.mjs, que importava o en.mjs, e só então saía o pedido dos cards (4,2 s na primeira
// abertura, em 23 dez 2026). Aqui o servidor, que já conhece o grafo dos módulos (versao-estatica.mjs), escreve:
// - <link rel="modulepreload"> dos módulos importados pelos scripts da página, mais os textos do idioma da pessoa;
// - <link rel="preload"> do CSS puxado por @import;
// - <link rel="preload" as="fetch"> das leituras de /api que a página SEMPRE faz ao abrir (LEITURAS_CEDO). O navegador
//   entrega a resposta ao primeiro fetch da página para o mesmo endereço (o status e o csrf passam como vieram, e nada
//   fica guardado: a resposta é no-store), então é um pedido só, com a mesma sessão e as mesmas recusas. Só para o
//   Chrome e quem usa o motor dele: o Safari baixa o preload no-store e pede tudo de novo (WebKit 26.6, 23 dez 2026).
// São só links: a CSP (`script-src 'self'`) segue sem nada inline.

// A forma que cada tela aceita no endereço. O que não casa não entra no HTML: a página pede do jeito dela, como sempre.
const AGENTE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const CONVERSA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A barra lateral e o sino, em toda página (trilho.js, notificacoes.js). O andamento fica fora: a barra não o lê com a
// página oculta, e o pré-carregamento do mouse num link abre a página assim.
const DE_TODA_PAGINA = ['/api/perfil', '/api/agentes', '/api/aprovacoes/pendentes'];
// Só entra o que a página pede SEMPRE ao abrir, com qualquer papel: pedido adiantado e não usado é ida à toa e aviso no
// console (pagina-adiantada-layout.test.mjs abre cada página e confere os dois lados).
export const LEITURAS_CEDO = {
  '/': () => ['/api/agentes', '/api/aprovacoes/pendentes', '/api/esteira/esperando', '/api/agente'],
  '/mapa': () => ['/api/estado'],
  '/memoria': () => ['/api/perfil/memoria'],
  '/projetos': () => ['/api/projetos', '/api/skills/lista'],
  '/pessoas': () => ['/api/pessoas', '/api/estado'],
  '/rotinas': () => ['/api/rotinas'],
  // Só a abertura sem filtro: com filtro no endereço a página monta a leitura dela.
  '/monitor': (q) => {
    const aba = q.get('aba') ?? '';
    if (['consumo', 'saude', 'atividade'].includes(aba)) return ['/api/estado'];
    return !q.size ? ['/api/monitor?periodo=7'] : q.size === 1 && aba === 'erros' ? ['/api/monitor/erros?periodo=7'] : [];
  },
  '/configuracoes': () => ['/api/configuracoes'],
  '/agentes/novo': () => ['/api/agentes/opcoes'],
  '/vps': () => ['/api/tela/estado'],
  '/whatsapp': () => ['/api/whatsapp/estado'],
  '/quadro': (q) => {
    const bruto = q.get('agente') ?? '';
    if (!bruto) return ['/api/esteira/cards', '/api/esteira/vps'];
    return AGENTE.test(bruto) ? [`/api/esteira/cards?agente=${bruto}`, '/api/esteira/vps', `/api/agentes?id=${bruto}`] : ['/api/esteira/vps'];
  },
  '/agente': (q) => {
    const id = q.get('id') ?? '';
    return AGENTE.test(id) ? [`/api/agentes?id=${id}`, '/api/agentes/opcoes', '/api/rotinas', '/api/pessoas', `/api/agentes/telegram?id=${id}`, `/api/canal-whatsapp?agente=${id}`, `/api/canal-whatsapp/andamento?agente=${id}`] : [];
  },
  '/conversa': (q) => {
    const agente = q.get('agente') ?? '', abrir = q.get('abrir') ?? '';
    const lista = AGENTE.test(agente) && agente !== 'revy' ? [`/api/conversas?agente=${agente}`] : agente || abrir ? [] : ['/api/conversas'];
    return [
      ...(q.get('de') ? [] : ['/api/agente']), // com ?de= a página manda a tela de origem junto
      '/api/agentes', ...(CONVERSA.test(abrir) ? [`/api/conversas?id=${abrir}`] : []), ...lista,
      '/api/agente/andamento', '/api/skills/lista', '/api/projetos',
    ];
  },
};

export function leiturasCedo(caminho, consulta = '') {
  const daPagina = LEITURAS_CEDO[caminho]?.(new URLSearchParams(consulta)) ?? [];
  return [...new Set([...daPagina, ...DE_TODA_PAGINA])];
}

// Chrome, Edge e o app de desktop. O Chrome do iPhone é WebKit e se apresenta como CriOS.
export const entregaLeituraCedo = (navegador) => /Chrome\/\d/.test(String(navegador ?? ''));

const MODULO = /<script\b(?=[^>]*\btype="module")[^>]*\bsrc="(\/[^"?]+)"/g;
const CSS = /<link\b(?=[^>]*\brel="stylesheet")[^>]*\bhref="(\/[^"?]+)"/g;
const citados = (html, re) => [...html.matchAll(re)].map((m) => m[1]);

// `html`: a página pronta, com a barra, ainda sem `?v=` (quem marca é o versao.marcar, depois).
export function adiantar(html, { caminho, consulta, idioma, versao, navegador }) {
  const onde = html.indexOf('<title>');
  if (onde < 0) return html;
  // O script da tela vem antes dos da barra no HTML e roda sem esperar por eles: o que só a barra usa cede a vez (importa numa
  // rede HTTP/1.1, com seis pedidos por vez). Tela com o script no fim da página roda depois da barra: aí tudo vale igual.
  const daBarra = ['/notificacoes.js', '/trilho.js', '/limites-cartao.mjs'];
  const scripts = citados(html, MODULO), daTela = scripts.filter((s) => !daBarra.includes(s));
  const primeiros = versao.fecho(daTela, idioma), todos = versao.fecho([...daTela, ...daBarra.filter((s) => scripts.includes(s))], idioma);
  const telaAntes = scripts.findIndex((s) => daBarra.includes(s)) >= daTela.length;
  const baixa = (sim) => (sim && telaAntes ? ' fetchpriority="low"' : '');
  const leituras = entregaLeituraCedo(navegador) ? leiturasCedo(caminho, consulta) : [];
  const linhas = [
    ...leituras.map((u) => `<link rel="preload" as="fetch" href="${u}" crossorigin="anonymous">`),
    ...versao.fecho(citados(html, CSS)).filter((e) => e.endsWith('.css')).map((e) => `<link rel="preload" as="style" href="${e}">`),
    ...todos.map((e) => `<link rel="modulepreload" href="${e}"${baixa(!primeiros.includes(e))}>`),
  ];
  return `${html.slice(0, onde)}${linhas.join('\n')}\n${html.slice(onde)}`;
}
