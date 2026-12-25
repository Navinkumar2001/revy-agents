import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizarEndereco, enderecoInicial, enderecoDasConfiguracoes, ficaNaJanela, destinoDeJanelaNova, guardarNavegacao, permissaoDaPagina, agenteSemElectron, idiomaDoApp, trocarIdioma, enderecoDoAviso, calarAviso, conversaDoAviso, proximoPonto, enderecoNoNavegador, naOrigemDoPainel, podeFalarDaAtualizacao, primeiraTela, temModoLocal, itensDoMenuDeContexto, menuDaAplicacao } from "./logica.mjs";

test("endereço digitado vira a origem do painel, só https fora do computador", () => {
  assert.equal(normalizarEndereco("painel.exemplo.com.br"), "https://painel.exemplo.com.br");
  assert.equal(normalizarEndereco("  https://painel.exemplo.com.br/conversa?agente=x  "), "https://painel.exemplo.com.br");
  assert.equal(normalizarEndereco("http://127.0.0.1:8787"), "http://127.0.0.1:8787");
  assert.equal(normalizarEndereco("http://localhost:8787/"), "http://localhost:8787");
  assert.equal(normalizarEndereco("http://painel.exemplo.com.br"), null);
  assert.equal(normalizarEndereco("https://eu:senha@painel.exemplo.com.br"), null);
  assert.equal(normalizarEndereco("file:///C:/x"), null);
  assert.equal(normalizarEndereco("javascript:alert(1)"), null);
  assert.equal(normalizarEndereco(""), null);
  assert.equal(normalizarEndereco("não é endereço"), null);
});

test("a primeira tela é a conversa", () => {
  assert.equal(enderecoInicial("https://painel.exemplo.com.br"), "https://painel.exemplo.com.br/conversa");
});

test("painel e login ficam na janela; o resto vai para o navegador", () => {
  const origem = "https://painel.exemplo.com.br";
  assert.equal(ficaNaJanela("https://painel.exemplo.com.br/quadro", origem), true);
  assert.equal(ficaNaJanela("https://equipe-x.cloudflareaccess.com/cdn-cgi/access/login/painel", origem), true);
  assert.equal(ficaNaJanela("https://accounts.google.com/o/oauth2/auth", origem), true);
  assert.equal(ficaNaJanela("https://github.com/login/oauth/authorize", origem), true);
  assert.equal(ficaNaJanela("https://outro.exemplo.com.br/", origem), false);
  assert.equal(ficaNaJanela("https://cloudflareaccess.com.golpe.io/", origem), false);
  assert.equal(ficaNaJanela("https://painel.exemplo.com.br.golpe.io/", origem), false);
  assert.equal(ficaNaJanela("http://accounts.google.com/", origem), false);
  assert.equal(ficaNaJanela("lixo", origem), false);
});

test("janela nova: do painel fica no app, de fora abre no navegador, o resto não abre", () => {
  const origem = "https://painel.exemplo.com.br";
  assert.equal(destinoDeJanelaNova("https://painel.exemplo.com.br/design.html", origem), "app");
  assert.equal(destinoDeJanelaNova("https://github.com/x/y/pull/1", origem), "navegador");
  assert.equal(destinoDeJanelaNova("mailto:a@b.c", origem), "navegador");
  assert.equal(destinoDeJanelaNova("file:///C:/Windows/system32/calc.exe", origem), "nada");
  assert.equal(destinoDeJanelaNova("ms-settings:privacy", origem), "nada");
});

test("toda janela do app: página de fora vai para o navegador, e endereço de programa do computador não abre", () => {
  const origem = "https://painel.exemplo.com.br", fora = [], ouvintes = {};
  let novaJanela;
  guardarNavegacao({ on: (nome, fn) => { ouvintes[nome] = fn; }, setWindowOpenHandler: (fn) => { novaJanela = fn; } }, { origem: () => origem, abrirFora: (u) => fora.push(u), janelaNova: { x: 1 } });
  const navegar = (alvo) => { let barrou = false; ouvintes["will-navigate"]({ preventDefault: () => { barrou = true; } }, alvo); return barrou; };
  assert.equal(navegar(`${origem}/quadro`), false);
  assert.equal(navegar("https://accounts.google.com/o/oauth2/auth"), false);
  assert.equal(navegar("https://outro.exemplo.com.br/"), true);
  for (const alvo of ["ms-settings:privacy", "search-ms:query=x", "vscode://file/c:/x"]) assert.equal(navegar(alvo), true, alvo);
  assert.deepEqual(fora, ["https://outro.exemplo.com.br/"]);
  assert.deepEqual(novaJanela({ url: `${origem}/design.html` }), { action: "allow", overrideBrowserWindowOptions: { x: 1 } });
  assert.deepEqual(novaJanela({ url: "ms-settings:privacy" }), { action: "deny" });
  assert.equal(fora.length, 1);
});

test("microfone e avisos só para o painel; programa do computador para ninguém", () => {
  const origem = "http://127.0.0.1:8787", painel = { url: `${origem}/conversa`, principal: true };
  assert.equal(permissaoDaPagina("media", painel, origem), true);
  assert.equal(permissaoDaPagina("notifications", painel, origem), true);
  assert.equal(permissaoDaPagina("openExternal", painel, origem), false);
  assert.equal(permissaoDaPagina("media", { ...painel, principal: false }, origem), false);
  assert.equal(permissaoDaPagina("media", { url: "https://github.com/x", principal: true }, origem), false);
  assert.equal(permissaoDaPagina("media", painel, null), false);
});

test("o user agent sai sem a marca do Electron", () => {
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Revy/0.1.0 Chrome/142.0.0.0 Electron/45.8.2 Safari/537.36";
  assert.equal(agenteSemElectron(ua), "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36");
});

test("clique no aviso abre só caminho do painel", () => {
  const origem = "https://painel.exemplo.com.br";
  assert.equal(enderecoDoAviso(origem, "/conversa?abrir=c1"), "https://painel.exemplo.com.br/conversa?abrir=c1");
  assert.equal(enderecoDoAviso(origem, "/mapa?fila"), "https://painel.exemplo.com.br/mapa?fila");
  assert.equal(enderecoDoAviso(origem, "//golpe.io/x"), "https://painel.exemplo.com.br/conversa");
  assert.equal(enderecoDoAviso(origem, "/\\golpe.io"), "https://painel.exemplo.com.br/conversa");
  assert.equal(enderecoDoAviso(origem, "https://golpe.io/"), "https://painel.exemplo.com.br/conversa");
  assert.equal(enderecoDoAviso(origem, undefined), "https://painel.exemplo.com.br/conversa");
});

test("aviso do sistema: calado com a janela na frente ou mostrando a conversa dele; as outras conversas avisam", () => {
  const c = "00000000-0000-4000-8000-000000000077", outra = "00000000-0000-4000-8000-000000000078";
  const aviso = { titulo: "Faísca", corpo: "Respondeu. Toque para ler.", url: `/conversa?abrir=${c}` };
  assert.equal(conversaDoAviso(aviso), c);
  assert.equal(conversaDoAviso({ url: "/mapa?fila" }), null, "pedido e proposta não têm conversa");
  assert.equal(conversaDoAviso({ url: "https://golpe.io/conversa?abrir=" + c }), null, "só caminho do painel");
  assert.equal(calarAviso(aviso, { naFrente: true }), true);
  assert.equal(calarAviso(aviso, { vendo: c.toUpperCase() }), true, "janela visível sem foco, com a mesma conversa na tela");
  assert.equal(calarAviso(aviso, { vendo: outra }), false);
  assert.equal(calarAviso(aviso, { vendo: null }), false, "janela escondida ou outra tela");
  assert.equal(calarAviso({ url: "/mapa?fila" }, { vendo: c }), false);
});

test("ponto da busca de avisos só anda com número do servidor", () => {
  assert.equal(proximoPonto(null, { ultimo: "12" }), "12");
  assert.equal(proximoPonto("12", { ultimo: "x" }), "12");
  assert.equal(proximoPonto("12", null), "12");
});

test("abrir no navegador: só o painel local, com a porta, sem nada além da origem", () => {
  assert.equal(enderecoNoNavegador("http://127.0.0.1:8787", "b1"), "http://127.0.0.1:8787/entrar/bilhete#b1");
  assert.equal(enderecoNoNavegador("http://127.0.0.1:41234", "b2"), "http://127.0.0.1:41234/entrar/bilhete#b2");
  assert.equal(enderecoNoNavegador("http://127.0.0.1"), null);
  assert.equal(enderecoNoNavegador("http://127.0.0.1:0"), null);
  assert.equal(enderecoNoNavegador("http://127.0.0.1:70000"), null);
  assert.equal(enderecoNoNavegador("http://127.0.0.1:08787"), null);
  assert.equal(enderecoNoNavegador("http://localhost:8787"), null);
  assert.equal(enderecoNoNavegador("https://127.0.0.1:8787"), null);
  assert.equal(enderecoNoNavegador("https://painel.exemplo.com.br"), null);
  assert.equal(enderecoNoNavegador("http://eu:senha@127.0.0.1:8787"), null);
  assert.equal(enderecoNoNavegador("http://127.0.0.1:8787/conversa?sessao=x"), null);
  assert.equal(enderecoNoNavegador("http://127.0.0.1:8787.evil.com"), null);
  assert.equal(enderecoNoNavegador(null), null);
  assert.equal(enderecoNoNavegador(undefined), null);
});

test("na origem do painel: só a mesma origem, com qualquer caminho", () => {
  assert.equal(naOrigemDoPainel("https://painel.exemplo.com.br/conversa?x=1", "https://painel.exemplo.com.br"), true);
  assert.equal(naOrigemDoPainel("http://127.0.0.1:8787/", "http://127.0.0.1:8787"), true);
  assert.equal(naOrigemDoPainel("https://painel.exemplo.com.br.evil.com/", "https://painel.exemplo.com.br"), false);
  assert.equal(naOrigemDoPainel("http://painel.exemplo.com.br/", "https://painel.exemplo.com.br"), false);
  assert.equal(naOrigemDoPainel("https://accounts.google.com/", "https://painel.exemplo.com.br"), false);
  assert.equal(naOrigemDoPainel("file:///C:/app/paginas/erro.html", "https://painel.exemplo.com.br"), false);
  assert.equal(naOrigemDoPainel("https://painel.exemplo.com.br/", null), false);
  assert.equal(naOrigemDoPainel("lixo", "https://painel.exemplo.com.br"), false);
});

test("atualização pelo IPC: só a janela principal, no quadro principal, na origem do painel", () => {
  const janela = { id: 1 }, outra = { id: 2 }, origem = "https://painel.exemplo.com.br";
  const base = { remetente: janela, janela, principal: true, url: `${origem}/conversa`, origem };
  assert.equal(podeFalarDaAtualizacao(base), true);
  assert.equal(podeFalarDaAtualizacao({ ...base, remetente: outra }), false, "outra janela do app");
  assert.equal(podeFalarDaAtualizacao({ ...base, remetente: undefined, janela: undefined }), false, "sem janela");
  assert.equal(podeFalarDaAtualizacao({ ...base, principal: false }), false, "iframe");
  assert.equal(podeFalarDaAtualizacao({ ...base, url: "https://accounts.google.com/signin" }), false, "login de fora");
  assert.equal(podeFalarDaAtualizacao({ ...base, origem: null }), false, "sem painel configurado");
});

test("primeira tela: no Windows e no Mac, a escolha do modo; quem já usava um servidor segue nele", () => {
  assert.equal(temModoLocal("win32"), true);
  assert.equal(temModoLocal("darwin"), true);
  assert.equal(temModoLocal("linux"), false);
  assert.deepEqual(primeiraTela({}, "win32"), { tela: "modo" });
  assert.deepEqual(primeiraTela({ modo: "remoto" }, "win32"), { tela: "primeira" });
  assert.deepEqual(primeiraTela({ modo: "local", endereco: "http://127.0.0.1:8787" }, "win32"), { local: true });
  assert.deepEqual(primeiraTela({ endereco: "https://painel.exemplo.com" }, "win32"), { painel: "https://painel.exemplo.com" });
  assert.deepEqual(primeiraTela({}, "darwin"), { tela: "modo" });
  // As versões de antes no Mac não gravavam o modo: só o endereço, ou nulo depois do "Trocar o servidor…".
  assert.deepEqual(primeiraTela({ endereco: "https://painel.exemplo.com" }, "darwin"), { painel: "https://painel.exemplo.com" });
  assert.deepEqual(primeiraTela({ modo: null, endereco: "https://painel.exemplo.com" }, "darwin"), { painel: "https://painel.exemplo.com" });
  assert.deepEqual(primeiraTela({ modo: null }, "darwin"), { tela: "modo" });
  assert.deepEqual(primeiraTela({ modo: "local", endereco: "http://127.0.0.1:8787" }, "darwin"), { local: true });
  assert.deepEqual(primeiraTela({ modo: "local", endereco: "http://127.0.0.1:8787" }, "linux"), { tela: "primeira", limpar: true });
  assert.deepEqual(primeiraTela({ modo: "remoto", endereco: "https://painel.exemplo.com" }, "darwin"), { painel: "https://painel.exemplo.com" });
});

test("idioma: REVY_IDIOMA do ambiente, o guardado, inglês; o que não é pt nem en é pulado", () => {
  assert.deepEqual(idiomaDoApp({ ambiente: "pt", config: { idioma: "en", modo: "local" }, sistema: "en" }), { idioma: "pt", guardar: null });
  assert.deepEqual(idiomaDoApp({ config: { idioma: "pt", modo: "local" }, sistema: "en" }), { idioma: "pt", guardar: null });
  assert.deepEqual(idiomaDoApp({ config: { idioma: "en", endereco: "https://painel.exemplo.com" }, sistema: "pt" }), { idioma: "en", guardar: null });
  assert.deepEqual(idiomaDoApp({ ambiente: "fr", config: { idioma: "fr" }, sistema: "pt" }), { idioma: "en", guardar: "en" });
});

test("idioma: instalação nova abre em inglês, também num computador em português, e continua assim depois de escolher o modo", () => {
  const { idioma, guardar } = idiomaDoApp({ config: {}, sistema: "pt" });
  assert.deepEqual([idioma, guardar], ["en", "en"]);
  assert.equal(idiomaDoApp({ config: { idioma: guardar, modo: "remoto" }, sistema: "pt" }).idioma, "en");
  assert.deepEqual(idiomaDoApp({ ambiente: "pt", config: {}, sistema: "pt" }), { idioma: "pt", guardar: "en" }); // o ambiente não vira escolha
});

test("idioma: quem já usava o app antes de haver a escolha fica no do computador, e isso é guardado", () => {
  for (const config of [{ modo: "local", workspace: "C:\\Revy" }, { modo: "remoto", endereco: "https://painel.exemplo.com" }, { endereco: "https://painel.exemplo.com" }, { modo: null, endereco: null }]) {
    assert.deepEqual(idiomaDoApp({ config, sistema: "pt" }), { idioma: "pt", guardar: "pt" });
    assert.deepEqual(idiomaDoApp({ config, sistema: "en" }), { idioma: "en", guardar: "en" });
  }
});

test("trocar o idioma: vale antes de o menu ser refeito e fica no config.json; outro valor não muda nada", () => {
  const feito = [];
  const acoes = { usar: (i) => feito.push(["usar", i]), montarMenu: () => feito.push(["menu"]), gravar: (c) => feito.push(["gravar", c]) };
  for (const ruim of ["fr", "EN", "", null, undefined, ["en"], { idioma: "en" }]) assert.equal(trocarIdioma(ruim, acoes), false);
  assert.deepEqual(feito, []);
  assert.equal(trocarIdioma("en", acoes), true);
  assert.deepEqual(feito, [["usar", "en"], ["menu"], ["gravar", { idioma: "en" }]]);
});

test("depois de ligar o modo local o app abre a Configuração do painel; o passo só entra se for um nome simples", () => {
  assert.equal(enderecoDasConfiguracoes("http://127.0.0.1:8787"), "http://127.0.0.1:8787/configuracoes");
  assert.equal(enderecoDasConfiguracoes("http://127.0.0.1:8787", "github"), "http://127.0.0.1:8787/configuracoes#github");
  assert.equal(enderecoDasConfiguracoes("http://127.0.0.1:8787", "x#y"), "http://127.0.0.1:8787/configuracoes");
});

test("menu do botão direito: só o que vale onde o clique caiu", () => {
  const tudo = { canCut: true, canCopy: true, canPaste: true, canSelectAll: true };
  // Texto selecionado numa bolha do chat (não editável): Copiar e Selecionar tudo; nada de Recortar nem Colar.
  assert.deepEqual(itensDoMenuDeContexto({ editFlags: tudo, isEditable: false, selectionText: "oi" }).map((i) => i.papel), ["copy", "selectAll"]);
  // Campo de texto com seleção: os quatro.
  assert.deepEqual(itensDoMenuDeContexto({ editFlags: tudo, isEditable: true, selectionText: "oi" }).map((i) => i.papel), ["cut", "copy", "paste", "selectAll"]);
  // Campo de texto sem seleção: Colar e Selecionar tudo.
  assert.deepEqual(itensDoMenuDeContexto({ editFlags: tudo, isEditable: true, selectionText: "" }).map((i) => i.papel), ["paste", "selectAll"]);
  // O Chromium diz que não dá: o item não entra.
  assert.deepEqual(itensDoMenuDeContexto({ editFlags: { canSelectAll: true }, isEditable: false, selectionText: "oi" }).map((i) => i.papel), ["selectAll"]);
  assert.deepEqual(itensDoMenuDeContexto({}), []);
});

test("menu do botão direito: Copiar link sobre link http(s) ou mailto, nunca javascript:", () => {
  const itens = itensDoMenuDeContexto({ editFlags: { canSelectAll: true }, linkURL: "https://exemplo.com/a" });
  assert.deepEqual(itens[0], { rotulo: "Copiar link", copiar: "https://exemplo.com/a" });
  assert.deepEqual(itens[1], { separador: true });
  assert.equal(itens[2].papel, "selectAll");
  assert.equal(itensDoMenuDeContexto({ linkURL: "mailto:a@b.com" })[0].copiar, "a@b.com");
  assert.deepEqual(itensDoMenuDeContexto({ linkURL: "javascript:alert(1)" }), []);
  assert.deepEqual(itensDoMenuDeContexto({ linkURL: "file:///C:/x" }), []);
});

test("menu da aplicação: o Editar sempre está lá (atalhos de copiar e colar), e o do app só no Mac", () => {
  assert.ok(menuDaAplicacao(false).some((m) => m.role === "editMenu"));
  assert.ok(menuDaAplicacao(true).some((m) => m.role === "editMenu"));
  assert.equal(menuDaAplicacao(true)[0].role, "appMenu");
  assert.ok(!menuDaAplicacao(false).some((m) => m.role === "appMenu"));
});

// A aba "Neste computador" dos Ajustes manda só o nome da ação: nada que a página diga vira caminho ou endereço, e o Acesso completo
// não está na lista. Trocar de modo pergunta antes, pela bandeja e pelos Ajustes.
test("a ponte de Neste computador confere quem pede e só aceita as quatro ações", () => {
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8"), preload = readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
  assert.match(main, /ipcMain\.handle\("revy:este-computador", \(e\) => \{\s+if \(!daAtualizacao\(e\)\) return null;/);
  assert.match(main, /ipcMain\.handle\("revy:este-computador-fazer", \(e, acao\) => \(daAtualizacao\(e\) && Object\.hasOwn\(DO_COMPUTADOR, acao\) \? DO_COMPUTADOR\[acao\]\(\) : false\)\);/);
  const lista = main.match(/const DO_COMPUTADOR = \{([\s\S]*?)\n\};/)[1];
  assert.deepEqual([...lista.matchAll(/^ {2}(\w+): \(\) =>/gm)].map((m) => m[1]), ["modo", "pasta", "navegador", "atualizacao"]);
  for (const canal of ["revy:este-computador", "revy:este-computador-fazer"]) assert.ok(preload.includes(`"${canal}"`));
  assert.match(main, /label: "Trocar de modo…", click: \(\) => trocarModo\(\)/);
  assert.equal([...main.matchAll(/sairDoLocal\(\)/g)].length, 2, "a troca só acontece depois da pergunta");
});
