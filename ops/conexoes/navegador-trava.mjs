// O navegador dos agentes não abre o painel: nele a pessoa está com a sessão aberta, e um clique do agente aprovaria a
// própria ação, ligaria uma permissão ou trocaria uma senha. Vale em todo modo (Chrome da pessoa pela extensão, Chromium do
// serviço, do app, da VPS e do QA) e nos dois motores.
//
// O --blocked-origins do Playwright casa a origem exata e não olha redirecionamento. Este arquivo entra pelo --init-page e
// roda dentro do MCP, em cada aba, antes da primeira ação nela:
//   - pedido para um endereço do painel é cortado (página, iframe, fetch, imagem, nova aba), por porta e domínio, em qualquer
//     host: 127.0.0.1, localhost, IP da rede, nome que aponta para cá;
//   - o que chega por redirecionamento, ou por uma porta que ninguém previu (túnel do SSH), é reconhecido pela marca que o
//     servidor do painel põe em toda resposta (MARCA). A origem entra na lista e a aba vai para about:blank;
//   - o script de cada página faz a mesma conferência antes do primeiro script dela, o que cobre o que veio do cache.
// Erro aqui faz toda ação de navegador falhar (o Playwright não deixa a aba pronta): fecha, não abre.
export const MARCA = "revy-painel";
const temMarca = (cabecalho) => new RegExp(`(^|[,\\s])${MARCA}(?=$|[;,\\s])`).test(String(cabecalho ?? ""));
const LOCAL = /^(localhost|.*\.localhost|127\..*|0\.0\.0\.0|\[::\]|\[::1\]|\[::ffff:.*\])$/;

// `origens`: a lista do --blocked-origins ("http://127.0.0.1:8787;https://painel.exemplo.com"). Porta própria do painel
// bloqueia em qualquer host; 80 e 443 são da internet inteira, então ali só vale o host da lista ou o desta máquina.
export function criarLista(origens = "") {
  const portas = new Set(), hosts = new Set(), exatas = new Set();
  for (const o of String(origens).split(";").filter(Boolean)) {
    let u; try { u = new URL(o); } catch { continue; }
    if (LOCAL.test(u.hostname)) portas.add(u.port || (u.protocol === "https:" ? "443" : "80")); else hosts.add(u.hostname);
  }
  return {
    portas: [...portas], hosts: [...hosts],
    juntar: (url) => { try { exatas.add(new URL(url).origin); } catch { /* sem origem */ } },
    bloqueia(url) {
      let u; try { u = new URL(url); } catch { return false; }
      if (!/^(https?|wss?):$/.test(u.protocol)) return false;
      const porta = u.port || (/^(https|wss):$/.test(u.protocol) ? "443" : "80"), host = u.hostname.replace(/\.$/, "");
      return hosts.has(host) || exatas.has(u.origin) || (portas.has(porta) && (!["80", "443"].includes(porta) || LOCAL.test(host)));
    },
  };
}

// Roda na página, antes dos scripts dela (e de novo nas que já estavam abertas). Devolve se a página é do painel.
function naPagina({ portas, hosts, marca }) {
  const porta = location.port || (location.protocol === "https:" ? "443" : "80");
  const marcada = performance.getEntriesByType("navigation").some((n) => (n.serverTiming ?? []).some((s) => s.name === marca));
  const eDoPainel = /^https?:$/.test(location.protocol) && (marcada || hosts.includes(location.hostname) || (portas.includes(porta) && !["80", "443"].includes(porta)));
  if (eDoPainel) { window.stop(); location.replace("about:blank"); }
  return eDoPainel;
}

const prontos = new WeakMap();
// O navegador do QA nasce limpo, sem a sessão de ninguém, e precisa abrir a cópia do painel que o card sobe para testar o próprio
// Revy. Ali valem as portas e o domínio do painel de verdade, e a marca não. Quem liga é configMcpDoQa, no processo do MCP.
export const VARIAVEL_LIMPO = "BRAIN_NAVEGADOR_LIMPO";
const marcaQueVale = (env = process.env) => (env[VARIAVEL_LIMPO] === "1" ? null : MARCA);

async function prepararContexto(context, lista) {
  const marca = marcaQueVale(), dados = { portas: lista.portas, hosts: lista.hosts, marca };
  await context.route((url) => lista.bloqueia(url.href), (rota) => rota.abort("blockedbyclient"));
  await context.addInitScript(naPagina, dados);
  const fugir = (page) => page.goto("about:blank").catch(() => {});
  // O pedido que veio de redirecionamento não passa pela rota acima: aqui a aba sai antes de a resposta chegar.
  context.on("request", (r) => { if (r.isNavigationRequest() && lista.bloqueia(r.url())) paginaDe(r, fugir); });
  context.on("response", (r) => {
    if (!marca || !temMarca(r.headers()["server-timing"])) return;
    lista.juntar(r.url());
    if (r.request().isNavigationRequest()) paginaDe(r.request(), fugir);
  });
}
// frame() lança enquanto a navegação ainda não tem aba.
const paginaDe = (pedido, fazer) => { try { void fazer(pedido.frame().page()); } catch { /* a página cuida: naPagina */ } };

// O --blocked-origins vai na linha do MCP em todo modo; sem ele, as portas padrão.
export function origensDaLinha(argv = process.argv) {
  const i = argv.indexOf("--blocked-origins");
  return i > 0 && argv[i + 1] ? argv[i + 1] : "http://127.0.0.1:8787;http://127.0.0.1:18789;http://127.0.0.1:6080";
}

export default async function travar({ page }, { lista = null } = {}) {
  const context = page.context();
  if (!prontos.has(context)) {
    const l = lista ?? criarLista(origensDaLinha());
    prontos.set(context, { lista: l, pronto: prepararContexto(context, l) });
  }
  const { lista: l, pronto } = prontos.get(context);
  await pronto;
  // A aba que já estava aberta no painel, ou que abriu antes de a trava chegar nela.
  const url = page.url();
  if (!/^https?:/.test(url)) return;
  const dados = { portas: l.portas, hosts: l.hosts, marca: marcaQueVale() };
  if (l.bloqueia(url) || await page.evaluate(naPagina, dados).catch(() => false)) { l.juntar(url); await sair(page); }
}

// Tira a aba do painel. Outra saída (`fugir`, ou o script da página) pode estar em curso: as duas navegações se cancelam, e o erro
// de uma não pode deixar o navegador inteiro sem funcionar. O que vale é onde a aba parou; se ainda não saiu, ela é fechada.
async function sair(page) {
  for (let i = 0; i < 5; i++) {
    await page.goto("about:blank").catch(() => {});
    if (page.isClosed() || !/^https?:/.test(page.url())) return;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  await page.close();
}
