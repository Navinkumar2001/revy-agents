// Regras do app de desktop que não dependem do Electron, para testar com node --test.

// Hosts de login que precisam abrir dentro da janela: o painel fica atrás do Cloudflare Access,
// e o Access pode mandar para o login do Google, da Microsoft ou do GitHub e voltar. O "Continuar com Google" do painel não passa por
// aqui: ele abre no navegador do computador (google.mjs).
const LOGIN = ["cloudflareaccess.com", "accounts.google.com", "login.microsoftonline.com", "github.com"];

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

// O que a pessoa digita vira a origem do painel ("meu.painel.com" -> "https://meu.painel.com").
// http só vale para o próprio computador; null quando não dá para usar.
export function normalizarEndereco(texto) {
  const bruto = String(texto ?? "").trim();
  if (!bruto) return null;
  const comEsquema = /^[a-z][a-z0-9+.-]*:\/\//i.test(bruto) ? bruto : `https://${bruto}`;
  let url;
  try { url = new URL(comEsquema); } catch { return null; }
  if (url.username || url.password) return null;
  if (url.protocol === "https:") return url.origin;
  if (url.protocol === "http:" && LOCAL.has(url.hostname)) return url.origin;
  return null;
}

// A primeira tela do painel, a mesma do app instalado pelo navegador (start_url do manifesto).
export function enderecoInicial(origem) {
  return `${origem}/conversa`;
}

// O idioma do app, só "pt" ou "en": o REVY_IDIOMA do ambiente, o guardado no config.json (a escolha da primeira tela) ou inglês.
// Até a 0.4.0 o app seguia o idioma do computador e não guardava nada: quem já o usava (a primeira tela grava modo ou endereço)
// segue como estava. `guardar`: o que falta no config.json. Grava já na primeira abertura, senão a segunda pareceria de antes.
export const ehIdioma = (idioma) => idioma === "pt" || idioma === "en";
export function idiomaDoApp({ ambiente, config, sistema }) {
  const guardar = ehIdioma(config.idioma) ? null : "modo" in config || "endereco" in config ? sistema : "en";
  return { idioma: ehIdioma(ambiente) ? ambiente : guardar ?? config.idioma, guardar };
}

// A escolha "English / Português" da primeira abertura: vale na hora (telas, menus e a pasta que vai nascer) e nas próximas vezes.
export function trocarIdioma(idioma, { usar, montarMenu, gravar }) {
  if (!ehIdioma(idioma)) return false;
  usar(idioma);
  montarMenu();
  gravar({ idioma });
  return true;
}

// A Configuração do painel (o assistente de um passo por vez): a primeira tela depois que o modo local liga, e o
// "Configuração…" do ícone. `passo` abre direto num passo (#github).
export function enderecoDasConfiguracoes(origem, passo = "") {
  return `${origem}/configuracoes${/^[a-z]+$/.test(passo) ? `#${passo}` : ""}`;
}

function dominioOuSub(host, dominio) {
  return host === dominio || host.endsWith(`.${dominio}`);
}

// Navegação na própria janela: o painel e o login ficam; o resto abre no navegador.
export function ficaNaJanela(alvo, origem) {
  let url;
  try { url = new URL(alvo); } catch { return false; }
  if (url.origin === origem) return true;
  if (url.protocol !== "https:") return false;
  return LOGIN.some((d) => dominioOuSub(url.hostname, d));
}

// Link que pede janela nova: do painel abre outra janela do app; de fora vai para o navegador.
export function destinoDeJanelaNova(alvo, origem) {
  let url;
  try { url = new URL(alvo); } catch { return "nada"; }
  if (url.origin === origem) return "app";
  if (url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:") return "navegador";
  return "nada";
}

// As duas regras acima em toda janela do app, também nas que o painel abre. Endereço que não é de site nem de email (ms-settings:,
// search-ms:, file:) não abre nada: o Windows o entregaria a um programa sem perguntar.
export function guardarNavegacao(conteudo, { origem, abrirFora, janelaNova = {} }) {
  conteudo.on("will-navigate", (e, alvo) => {
    const painel = origem();
    if (!painel || alvo.startsWith("file:") || ficaNaJanela(alvo, painel)) return;
    e.preventDefault();
    if (destinoDeJanelaNova(alvo, painel) === "navegador") abrirFora(alvo);
  });
  conteudo.setWindowOpenHandler(({ url }) => {
    const destino = destinoDeJanelaNova(url, origem() ?? "");
    if (destino === "navegador") abrirFora(url);
    return destino === "app" ? { action: "allow", overrideBrowserWindowOptions: janelaNova } : { action: "deny" };
  });
}

// Microfone, avisos e o resto que o navegador perguntaria: o Electron dá tudo a qualquer página se ninguém responde. Só o painel
// recebe, e nem ele abre programa do computador (openExternal).
export function permissaoDaPagina(permissao, { url, principal }, origem) {
  return permissao !== "openExternal" && principal === true && naOrigemDoPainel(url, origem);
}

// O Google recusa login em navegador embutido quando vê "Electron" no user agent.
export function agenteSemElectron(agente) {
  return String(agente).replace(/\s(Electron|revy-desktop|Revy)\/\S+/g, "");
}

// Onde o clique num aviso leva: só caminhos do próprio painel; o resto abre a primeira tela.
export function enderecoDoAviso(origem, caminho) {
  const c = String(caminho ?? "");
  if (!c.startsWith("/") || c.startsWith("//") || c.includes("\\")) return enderecoInicial(origem);
  const url = new URL(c, origem);
  return url.origin === origem ? url.href : enderecoInicial(origem);
}

// A conversa de um aviso de agente: o `abrir` do link do painel (/conversa?abrir=<id>). Outro aviso (pedido, proposta): null.
export function conversaDoAviso(aviso) {
  try {
    const u = new URL(String(aviso?.url ?? ""), "http://painel.invalid");
    const c = u.origin === "http://painel.invalid" && u.pathname === "/conversa" ? u.searchParams.get("abrir") : null;
    return c && /^[0-9a-f-]{8,64}$/i.test(c) ? c.toLowerCase() : null;
  } catch { return null; }
}

// O aviso do sistema fica calado com a janela na frente (a página já mostra) e também com a janela visível, mesmo sem foco,
// mostrando a conversa do aviso (`vendo`: o data-vendo que a Conversa marca na página). As outras conversas avisam.
export function calarAviso(aviso, { naFrente = false, vendo = null } = {}) {
  if (naFrente) return true;
  const c = conversaDoAviso(aviso);
  return Boolean(c && typeof vendo === "string" && c === vendo.toLowerCase());
}

// O ponto da busca de avisos: só o número que o servidor devolveu.
export function proximoPonto(atual, resposta) {
  const ultimo = String(resposta?.ultimo ?? "");
  return /^\d{1,18}$/.test(ultimo) ? ultimo : atual;
}

// "Abrir no navegador" do modo local: só o painel deste computador (http://127.0.0.1:<porta>), sem usuário, senha,
// caminho nem consulta na origem. Abre já conectado: o bilhete vai depois do #, que o navegador não manda a servidor nenhum.
export function enderecoNoNavegador(origem, bilhete) {
  const m = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/.exec(String(origem ?? ""));
  if (!m) return null;
  const porta = Number(m[1]);
  if (porta < 1 || porta > 65535 || String(porta) !== m[1]) return null;
  return `http://127.0.0.1:${porta}/entrar/bilhete#${bilhete}`;
}

// A página está no painel que o app abriu? Só a origem conta (caminho e consulta não).
export function naOrigemDoPainel(url, origem) {
  if (!origem) return false;
  try { return new URL(url).origin === origem; } catch { return false; }
}

// Quem pode perguntar pela atualização pronta e pedir para reiniciar: a janela principal do app (`remetente` é o
// webContents de quem mandou, `janela` o da janela), pelo quadro principal (iframe não), com o painel na origem que o
// app abriu. Login do Google ou outro site que passe pela janela não chega a reiniciar o app.
export function podeFalarDaAtualizacao({ remetente, janela, principal, url, origem }) {
  return Boolean(remetente) && remetente === janela && principal === true && naOrigemDoPainel(url, origem);
}

// O modo local (git, Postgres e OpenClaw dentro do app) existe no Windows e no Mac.
export const temModoLocal = (plataforma) => plataforma === "win32" || plataforma === "darwin";

// O que abrir ao ligar, pelo config.json: { local } liga o modo B; { painel } abre o painel; { tela } abre uma página
// do app. `limpar`: o config veio de um modo que esta plataforma não tem (o local no Linux), então ele volta à escolha do
// servidor, sem o endereço 127.0.0.1 de lá.
export function primeiraTela({ modo, endereco } = {}, plataforma) {
  if (modo === "local") return temModoLocal(plataforma) ? { local: true } : { tela: "primeira", limpar: true };
  if (endereco) return { painel: endereco };
  return { tela: modo === "remoto" || !temModoLocal(plataforma) ? "primeira" : "modo" };
}

// Menu do botão direito: o Electron não traz um. Entram só os itens que valem onde o clique caiu (os `editFlags` do
// Chromium): Recortar e Colar só em campo editável, Copiar só com texto selecionado. Sobre um link http(s) ou mailto,
// "Copiar link" vem primeiro. `papel` é o role de edição do Electron; `copiar` é o texto que vai para a área de transferência.
export function itensDoMenuDeContexto({ editFlags = {}, isEditable = false, selectionText = "", linkURL = "" } = {}) {
  const itens = [];
  const link = typeof linkURL === "string" && /^(https?:|mailto:)/i.test(linkURL) ? linkURL : null;
  if (link) itens.push({ rotulo: "Copiar link", copiar: link.replace(/^mailto:/i, "") });
  const selecao = typeof selectionText === "string" && selectionText.length > 0;
  const edicao = [];
  if (isEditable && editFlags.canCut && selecao) edicao.push({ rotulo: "Recortar", papel: "cut" });
  if (editFlags.canCopy && selecao) edicao.push({ rotulo: "Copiar", papel: "copy" });
  if (isEditable && editFlags.canPaste) edicao.push({ rotulo: "Colar", papel: "paste" });
  if (editFlags.canSelectAll) edicao.push({ rotulo: "Selecionar tudo", papel: "selectAll" });
  if (itens.length && edicao.length) itens.push({ separador: true });
  return [...itens, ...edicao];
}

// O menu da aplicação, escondido na barra (autoHideMenuBar): é ele que dá Ctrl+C, Ctrl+V, Ctrl+X, Ctrl+A e Ctrl+Z à janela
// (no Mac, sem o menu Editar os atalhos não chegam à página). Os mesmos menus do padrão do Electron, montados aqui para não
// depender de ele criar o padrão.
export function menuDaAplicacao(mac) {
  return [...(mac ? [{ role: "appMenu" }] : []), { role: "fileMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" }];
}
