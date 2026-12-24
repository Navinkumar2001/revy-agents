// O que o service worker (sw.js) guarda, separado do push para dar para testar fora do navegador (sw-cache.test.mjs roda
// este arquivo num contexto com `self`, `caches` e `fetch` de mentira). Script clássico: o sw.js o carrega por importScripts.
//
// Três caches, todos com a versão no nome (trocar `painel-v1` apaga os velhos no activate):
// - painel-v1-paginas: o HTML das páginas do painel. Abre do guardado na hora e busca o novo por trás (stale-while-
//   revalidate); recarregar vai à rede. Só guarda resposta 200; 302 (sessão acabou), 401 e 403 apagam as páginas e os dados guardados.
// - painel-v1-arquivos: JS, CSS, imagem e fonte com `?v=`. O endereço muda quando o conteúdo muda, então o guardado vale
//   para sempre (cache-first). Só guarda o que o servidor mandou guardar (immutable), e até três versões por arquivo.
// - painel-v1-dados-<sessão>: as leituras de /api que a página pede por pegar-rapido.mjs. Quem mexe nele é a página;
//   aqui ele só é apagado (no /entrar, no /sair e quando a sessão cai).
(function (escopo) {
  const VERSAO = 'painel-v1';
  const PAGINAS_CACHE = `${VERSAO}-paginas`, ARQUIVOS = `${VERSAO}-arquivos`, DADOS = `${VERSAO}-dados-`;
  // As páginas do painel (PAGINAS em site/servidor/server.mjs; sw-cache.test.mjs confere que as listas batem).
  const PAGINAS = ['/', '/mapa', '/conexoes', '/configuracoes', '/ajustes', '/perfil', '/memoria', '/projetos', '/pessoas', '/skill', '/conversa', '/vps', '/whatsapp', '/rotinas', '/quadro', '/prospeccao', '/agentes/novo', '/agente'];
  const VERSIONADO = /^[0-9a-f]{12}$/;
  const VERSOES_POR_ARQUIVO = 3;

  // O que fazer com um pedido: 'pagina', 'arquivo', 'saida' (entrar ou sair: apaga o guardado) ou null (deixa passar).
  function tipo(pedido, origem) {
    const url = new URL(pedido.url);
    if (url.origin !== origem) return null;
    if (pedido.mode === 'navigate' && (url.pathname === '/entrar' || url.pathname === '/sair')) return 'saida';
    if (pedido.method !== 'GET') return null;
    if (pedido.mode === 'navigate') return PAGINAS.includes(url.pathname) ? 'pagina' : null;
    if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return null;
    return VERSIONADO.test(url.searchParams.get('v') ?? '') ? 'arquivo' : null;
  }

  // Apaga as páginas e os dados guardados (fica só o que tem `?v=`, que não tem dado de ninguém).
  async function esquecer(caches) {
    for (const nome of await caches.keys()) if (nome === PAGINAS_CACHE || nome.startsWith(DADOS)) await caches.delete(nome);
  }

  // Resposta que pode virar a página guardada: 200 do próprio painel, sem redirecionamento no caminho.
  const boaPagina = (r) => r && r.status === 200 && r.type === 'basic' && !r.redirected;

  async function pagina(pedido, { caches, fetch, depois }) {
    const cache = await caches.open(PAGINAS_CACHE);
    const guardada = await cache.match(pedido.url);
    const rede = fetch(pedido);
    // A cópia sai antes de o navegador ler o corpo; guardar (ou esquecer) corre por trás, sem atrasar a página.
    depois(rede.then((r) => {
      if (boaPagina(r)) return cache.put(pedido.url, r.clone());
      if (r.type === 'opaqueredirect' || [401, 403].includes(r.status)) return esquecer(caches);
    }).catch(() => {}));
    // Quem recarrega (F5, puxar a tela) quer a de agora: depois de um deploy, a guardada ainda é a velha.
    if (guardada && ['reload', 'no-cache'].includes(pedido.cache)) return rede.catch(() => guardada);
    // Com guardado, abre ele: o novo vale na próxima visita. Sem rede, fica o guardado.
    if (!guardada || await scriptsGuardados(guardada.clone(), pedido.url, caches)) return guardada ?? rede;
    // Guardada de antes de deploys que já tiraram algum script dela do guardado: o servidor mandaria o de agora no endereço
    // velho, e a página juntaria módulos de duas versões (21 dez 2026: dois trilho.js, e a Conversa perdeu a lista e a
    // mensagem). Vale a rede; o guardado só sem ela.
    return rede.catch(() => guardada);
  }

  // Todo <script src> e todo módulo adiantado (<link rel="modulepreload">, que o servidor escreve com o grafo inteiro) com
  // `?v=` da página está no guardado de arquivos? (CSS e imagem velhos não juntam dois módulos.) A lista do guardado vem
  // de uma vez: perguntar um por um seriam dezenas de idas ao disco antes de a página abrir.
  async function scriptsGuardados(pagina, base, caches) {
    let html;
    try { html = await pagina.text(); } catch { return false; }
    const guardados = new Set((await (await caches.open(ARQUIVOS)).keys()).map((k) => k.url));
    for (const [, endereco] of html.matchAll(/<(?:script\b[^>]*\bsrc|link rel="modulepreload" href)="([^"]+)"/g)) {
      let url;
      try { url = new URL(endereco, base); } catch { continue; }
      if (!VERSIONADO.test(url.searchParams.get('v') ?? '')) continue;
      if (!guardados.has(url.href)) return false;
    }
    return true;
  }

  async function arquivo(pedido, { caches, fetch }) {
    const cache = await caches.open(ARQUIVOS);
    const guardado = await cache.match(pedido.url);
    if (guardado) return guardado;
    const r = await fetch(pedido);
    if (r.ok && /immutable/.test(r.headers.get('cache-control') ?? '')) {
      const url = new URL(pedido.url);
      // Até VERSOES_POR_ARQUIVO versões de cada arquivo; a mais velha sai. Ficam algumas porque uma página guardada de
      // antes do deploy ainda cita a versão dela, e o módulo velho precisa abrir junto com o HTML velho.
      const copia = r.clone();
      const mesmas = (await cache.keys()).filter((k) => new URL(k.url).pathname === url.pathname && k.url !== pedido.url);
      for (const velho of mesmas.slice(0, Math.max(0, mesmas.length - (VERSOES_POR_ARQUIVO - 1)))) await cache.delete(velho);
      await cache.put(pedido.url, copia);
    }
    return r;
  }

  // Devolve a resposta (promessa) ou null quando o pedido segue direto para a rede. `depois(promessa)`: o waitUntil.
  // `origem`: a do painel (self.location.origin); pedido de outro site passa direto.
  function responder(pedido, { caches, fetch, origem, depois = () => {} }) {
    const t = tipo(pedido, origem);
    // Entrar ou sair: o guardado some antes de o pedido seguir, para a próxima pessoa não abrir nada da anterior.
    if (t === 'saida') return esquecer(caches).then(() => fetch(pedido));
    if (t === 'pagina') return pagina(pedido, { caches, fetch, depois });
    if (t === 'arquivo') return arquivo(pedido, { caches, fetch });
    return null;
  }

  // No activate: caches de outra versão saem.
  async function ativar(caches) {
    for (const nome of await caches.keys()) if (nome.startsWith('painel-') && !nome.startsWith(`${VERSAO}-`)) await caches.delete(nome);
  }

  escopo.painelCache = { VERSAO, PAGINAS, PAGINAS_CACHE, ARQUIVOS, DADOS, tipo, responder, ativar, esquecer };
})(self);
