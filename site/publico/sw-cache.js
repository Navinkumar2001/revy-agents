// O que o service worker (sw.js) guarda, separado do push para dar para testar fora do navegador (sw-cache.test.mjs roda
// este arquivo num contexto com `self`, `caches` e `fetch` de mentira). Script clássico: o sw.js o carrega por importScripts.
//
// Quatro caches, todos com a versão no nome (trocar `painel-v1` apaga os velhos no activate):
// - painel-v1-paginas: o HTML das páginas do painel. Abre do guardado na hora e busca o novo por trás (stale-while-
//   revalidate) enquanto a versão dele é a que o servidor confirmou há pouco; depois de um deploy (ou sem confirmação
//   recente) vale a rede, para a página não abrir velha e recarregar em seguida. Recarregar vai à rede. Só guarda resposta 200; 302 (sessão acabou), 401 e 403 apagam as páginas e os dados guardados.
// - painel-v1-arquivos: JS, CSS, imagem e fonte com `?v=`. O endereço muda quando o conteúdo muda, então o guardado vale
//   para sempre (cache-first). Só guarda o que o servidor mandou guardar (immutable), e até três versões por arquivo.
// - painel-v1-versao: a última versão do painel que o servidor disse (a página pergunta a cada poucos segundos e avisa o
//   worker; todo HTML que vem da rede também diz) e quando. Numa versão nova, as telas da barra e os arquivos delas são
//   buscados por trás, para o próximo clique abrir a nova na hora.
// - painel-v1-dados-<sessão>: as leituras de /api que a página pede por pegar-rapido.mjs. Quem mexe nele é a página;
//   aqui ele só é apagado (no /entrar, no /sair e quando a sessão cai).
(function (escopo) {
  const VERSAO = 'painel-v1';
  const PAGINAS_CACHE = `${VERSAO}-paginas`, ARQUIVOS = `${VERSAO}-arquivos`, DADOS = `${VERSAO}-dados-`;
  // As páginas do painel (PAGINAS em site/servidor/server.mjs; sw-cache.test.mjs confere que as listas batem).
  const PAGINAS = ['/', '/mapa', '/conexoes', '/configuracoes', '/ajustes', '/perfil', '/memoria', '/projetos', '/pessoas', '/skill', '/conversa', '/vps', '/whatsapp', '/rotinas', '/monitor', '/quadro', '/prospeccao', '/agentes/novo', '/agente'];
  const VERSIONADO = /^[0-9a-f]{12}$/;
  const VERSOES_POR_ARQUIVO = 3;
  const CONFIRMACAO = `${VERSAO}-versao`, CHAVE_CONFIRMADA = '/__versao-confirmada';
  // A página pergunta a versão a cada 10 s (pilula-atualizacao.mjs): duas perguntas perdidas e a confirmação vence.
  const VALE_MS = 25_000;
  // Rede lenta demais: abre o guardado (que ainda é uma versão inteira) em vez de deixar a tela parada.
  const ESPERA_MAXIMA_MS = 4000;
  const MAX_PAGINAS = 20;
  // A versão do painel com que a página saiu (trilho.html, posta pelo servidor).
  const versaoDaPagina = (html) => /data-versao="([0-9a-f]{12})"/.exec(html)?.[1] ?? null;
  // Os `?v=` que a página pede para abrir: scripts e módulos adiantados; com o CSS junto, o que renovar busca por trás.
  const SCRIPTS = /<(?:script\b[^>]*\bsrc|link rel="modulepreload" href)="([^"]+)"/g;
  const TUDO = /<(?:script\b[^>]*\bsrc|link rel="(?:modulepreload|stylesheet)" href|link rel="preload" as="style" href)="([^"]+)"/g;
  function arquivosDaPagina(html, base, re) {
    const saida = new Set();
    for (const [, endereco] of html.matchAll(re)) {
      let url;
      try { url = new URL(endereco, base); } catch { continue; }
      if (VERSIONADO.test(url.searchParams.get('v') ?? '')) saida.add(url.href);
    }
    return saida;
  }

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

  async function confirmada(caches) {
    try { return await (await (await caches.open(CONFIRMACAO)).match(CHAVE_CONFIRMADA))?.json() ?? null; } catch { return null; }
  }
  async function confirmar(versao, { caches, agora }) {
    await (await caches.open(CONFIRMACAO)).put(CHAVE_CONFIRMADA, new Response(JSON.stringify({ versao, quando: agora() }), { headers: { 'content-type': 'application/json' } }));
  }

  // O guardado pode abrir na hora? Precisa dos scripts dele no guardado e, se a página diz a versão, de ela ser a que o
  // servidor confirmou há pouco.
  async function deAgora(html, base, { caches, agora }) {
    if (!await scriptsGuardados(html, base, caches)) return false;
    const versao = versaoDaPagina(html);
    if (!versao) return true;
    const c = await confirmada(caches);
    return c?.versao === versao && agora() - c.quando < VALE_MS;
  }

  async function pagina(pedido, ctx) {
    const { caches, fetch, depois, esperar } = ctx;
    const cache = await caches.open(PAGINAS_CACHE);
    const guardada = await cache.match(pedido.url);
    const rede = fetch(pedido);
    // A cópia sai antes de o navegador ler o corpo; guardar (ou esquecer) corre por trás, sem atrasar a página.
    depois(rede.then(async (r) => {
      if (boaPagina(r)) {
        const nova = r.clone(), texto = r.clone().text();
        await cache.put(pedido.url, nova);
        const versao = versaoDaPagina(await texto);
        if (versao) await confirmar(versao, ctx);
        return;
      }
      if (r.type === 'opaqueredirect' || [401, 403].includes(r.status)) return esquecer(caches);
    }).catch(() => {}));
    if (!guardada) return rede;
    // Quem recarrega (F5, puxar a tela) quer a de agora: depois de um deploy, a guardada ainda é a velha.
    if (['reload', 'no-cache'].includes(pedido.cache)) return rede.catch(() => guardada);
    const html = await guardada.clone().text().catch(() => null);
    // Com guardado de agora, abre ele: o que a rede trouxer vale na próxima visita.
    if (html !== null && await deAgora(html, pedido.url, ctx)) return guardada;
    // Guardada de antes de um deploy (abrir ela faria a página recarregar em seguida) ou de antes de deploys que já tiraram
    // algum script dela do guardado: o servidor mandaria o de agora no endereço velho, e a página juntaria módulos de duas
    // versões (21 dez 2026: dois trilho.js, e a Conversa perdeu a lista e a mensagem). Vale a rede; o guardado só sem ela,
    // ou com ela lenta demais e a versão velha inteira no guardado.
    const daRede = rede.then((r) => (r.status >= 500 ? guardada : r), () => guardada);
    if (html === null || !await scriptsGuardados(html, pedido.url, caches)) return daRede;
    return Promise.race([daRede, new Promise((ok) => esperar(() => ok(guardada), ESPERA_MAXIMA_MS))]);
  }

  // Versão nova no ar (ou tela ainda não visitada): busca por trás o HTML e os arquivos `?v=` dele, para o próximo clique
  // abrir do guardado. Os arquivos entram antes do HTML: a página só é guardada com tudo dela. Página velha que ninguém
  // pediu sai.
  async function renovar(versao, paginas, ctx) {
    const { caches, fetch, origem } = ctx;
    const cache = await caches.open(PAGINAS_CACHE);
    const queridas = new Set(paginas.map((p) => new URL(p, origem)).filter((u) => u.origin === origem && PAGINAS.includes(u.pathname)).map((u) => u.href).slice(0, MAX_PAGINAS));
    const versaoGuardada = async (url) => { const r = await cache.match(url); return r ? versaoDaPagina(await r.text()) : undefined; };
    for (const { url } of await cache.keys()) {
      const v = await versaoGuardada(url);
      if (v && v !== versao && !queridas.has(url)) await cache.delete(url);
    }
    const calmo = { ...ctx, fetch: (pedido, o) => fetch(pedido, { ...o, priority: 'low' }) };
    for (const url of queridas) {
      if (await versaoGuardada(url) === versao) continue;
      const r = await calmo.fetch(url, { headers: { accept: 'text/html' }, credentials: 'same-origin' });
      if (r.redirected) return; // a sessão acabou
      if (!boaPagina(r)) continue;
      const html = await r.clone().text();
      // De dois em dois e com prioridade baixa: de uma vez, tomava as conexões da tela que a pessoa está abrindo.
      const faltam = [...arquivosDaPagina(html, url, TUDO)];
      await Promise.all([0, 1].map(async () => { while (faltam.length) await arquivo(faltam.shift(), calmo); }));
      await cache.put(url, r);
    }
  }

  // O que a página avisa (pilula-atualizacao.mjs): a versão que o servidor acabou de dizer e, às vezes, as telas da barra.
  let renovando = Promise.resolve();
  async function receber(dados, { agora = () => Date.now(), ...resto }) {
    if (dados?.tipo !== 'painel-versao' || !VERSIONADO.test(dados.versao ?? '')) return;
    const ctx = { ...resto, agora };
    await confirmar(dados.versao, ctx);
    if (!Array.isArray(dados.paginas)) return;
    renovando = renovando.then(() => renovar(dados.versao, dados.paginas, ctx)).catch(() => {});
    await renovando;
  }

  // Todo <script src> e todo módulo adiantado (<link rel="modulepreload">, que o servidor escreve com o grafo inteiro) com
  // `?v=` da página está no guardado de arquivos? (CSS e imagem velhos não juntam dois módulos.) A lista do guardado vem
  // de uma vez: perguntar um por um seriam dezenas de idas ao disco antes de a página abrir.
  async function scriptsGuardados(html, base, caches) {
    const guardados = new Set((await (await caches.open(ARQUIVOS)).keys()).map((k) => k.url));
    for (const url of arquivosDaPagina(html, base, SCRIPTS)) if (!guardados.has(url)) return false;
    return true;
  }

  // `pedido`: o Request da página, ou o endereço (renovar).
  async function arquivo(pedido, { caches, fetch }) {
    const endereco = pedido.url ?? pedido;
    const cache = await caches.open(ARQUIVOS);
    const guardado = await cache.match(endereco);
    if (guardado) return guardado;
    const r = await fetch(pedido);
    if (r.ok && /immutable/.test(r.headers.get('cache-control') ?? '')) {
      const url = new URL(endereco);
      // Até VERSOES_POR_ARQUIVO versões de cada arquivo; a mais velha sai. Ficam algumas porque uma página guardada de
      // antes do deploy ainda cita a versão dela, e o módulo velho precisa abrir junto com o HTML velho.
      const copia = r.clone();
      const mesmas = (await cache.keys()).filter((k) => new URL(k.url).pathname === url.pathname && k.url !== endereco);
      for (const velho of mesmas.slice(0, Math.max(0, mesmas.length - (VERSOES_POR_ARQUIVO - 1)))) await cache.delete(velho);
      await cache.put(endereco, copia);
    }
    return r;
  }

  // Devolve a resposta (promessa) ou null quando o pedido segue direto para a rede. `depois(promessa)`: o waitUntil.
  // `origem`: a do painel (self.location.origin); pedido de outro site passa direto.
  function responder(pedido, { caches, fetch, origem, depois = () => {}, agora = () => Date.now(), esperar = (f, ms) => setTimeout(f, ms) }) {
    const t = tipo(pedido, origem);
    // Entrar ou sair: o guardado some antes de o pedido seguir, para a próxima pessoa não abrir nada da anterior.
    if (t === 'saida') return esquecer(caches).then(() => fetch(pedido));
    if (t === 'pagina') return pagina(pedido, { caches, fetch, depois, agora, esperar });
    if (t === 'arquivo') return arquivo(pedido, { caches, fetch });
    return null;
  }

  // No activate: caches de outra versão saem.
  async function ativar(caches) {
    for (const nome of await caches.keys()) if (nome.startsWith('painel-') && !nome.startsWith(`${VERSAO}-`)) await caches.delete(nome);
  }

  escopo.painelCache = { VERSAO, PAGINAS, PAGINAS_CACHE, ARQUIVOS, DADOS, CONFIRMACAO, VALE_MS, tipo, responder, receber, ativar, esquecer };
})(self);
