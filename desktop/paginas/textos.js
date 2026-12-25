// Os textos do app, em português ou inglês: inglês até a pessoa escolher na primeira tela (idioma.js). A frase em
// português do código é a chave, como no painel; {0}, {1}… são os valores. Sem inglês na lista, a frase sai como veio.
// Script de página, sem import/export (o CSP só aceita arquivo daqui): as telas o carregam com <script> e leem o idioma do
// endereço (?idioma=en); o processo principal o importa e chama RevyTextos.usar(idioma).
(function (raiz) {
  "use strict";
  const EN = {
    // telas
    "Idioma": "Language",
    "Onde o Revy Agents vai rodar?": "Where will Revy Agents run?",
    "Dá para trocar depois.": "You can change this later.",
    "Neste computador": "On this computer",
    "sem servidor": "no server",
    "Tudo fica aqui, numa pasta sua. Ela funciona enquanto o computador estiver ligado.": "Everything stays here, in a folder of yours. It works while the computer is on.",
    "No meu servidor": "On my server",
    "Já tenho um painel do Revy Agents rodando num servidor (VPS) e quero abrir por aqui.": "I already have a Revy Agents dashboard running on a server (VPS) and want to open it here.",
    "Onde está o seu Revy Agents?": "Where is your Revy Agents?",
    "Cole o endereço do seu painel, o mesmo que você abre no navegador.": "Paste your dashboard's address, the same one you open in the browser.",
    "painel.suaempresa.com.br": "panel.yourcompany.com",
    "Abrir": "Open",
    "Vamos criar o seu Revy Agents": "Let's create your Revy Agents",
    "Leva uns minutos na primeira vez. Nada sai do seu computador sem você conectar.": "It takes a few minutes the first time. Nothing leaves your computer unless you connect it.",
    "Seu nome": "Your name",
    "Seu e-mail": "Your email",
    "Nome e e-mail assinam o histórico da sua pasta. Não criamos conta com eles.": "Your name and email sign your folder's history. We don't create an account with them.",
    "Pasta da Revy": "Revy folder",
    "Escolher…": "Choose…",
    "Onde ficam as memórias, projetos e arquivos dela. Use uma pasta vazia.": "Where its memories, projects and files are kept. Use an empty folder.",
    "O que o Revy Agents pode fazer neste computador": "What Revy Agents can do on this computer",
    "Padrão": "Standard",
    "Conversa, arquivos da pasta da Revy, internet e as contas que você conectar. Nada de comandos no computador.": "Chat, files in the Revy folder, the internet and the accounts you connect. No commands on the computer.",
    "Acesso completo": "Full access",
    "Para quem programa: liga o terminal e o agente Desenvolvedor. O agente pode ler, mudar e rodar qualquer coisa neste computador.": "For people who code: turns on the terminal and the Developer agent. The agent can read, change and run anything on this computer.",
    "Dá para trocar depois no ícone do Revy Agents perto do relógio.": "You can change this later from the Revy Agents icon near the clock.",
    "Voltar": "Back",
    "Criar o Revy Agents": "Create Revy Agents",
    "Não consegui abrir o painel": "Couldn't open the dashboard",
    "Confira a internet. Se ela está ok, o servidor pode estar reiniciando: tente de novo em um minuto.": "Check your internet. If it is fine, the server may be restarting: try again in a minute.",
    "Tentar de novo": "Try again",
    "Ligando o Revy Agents": "Starting Revy Agents",
    "Na primeira vez ela baixa o que precisa (uns minutos). Depois abre em segundos.": "The first time, it downloads what it needs (a few minutes). After that it opens in seconds.",
    "Preparando o Revy Agents": "Getting Revy Agents ready",
    "Preparando sua pasta": "Preparing your folder",
    "Preparando o motor da conversa": "Preparing the chat engine",
    "Baixando o motor das tarefas": "Downloading the task engine",
    "Preparando seus dados": "Preparing your data",
    "Algo parou no caminho": "Something stopped along the way",
    "Nada se perdeu. Dá para tentar de novo.": "Nothing was lost. You can try again.",
    "Pronto": "Ready",
    "Abrindo o painel.": "Opening the dashboard.",
    "Pronto. Abrindo o painel.": "Ready. Opening the dashboard.",
    "Falta menos de 1 min": "Less than 1 min left",
    "Falta cerca de 1 min": "About 1 min left",
    "Faltam cerca de {0} min": "About {0} min left",
    "Preparar o Desenvolvedor": "Set up the Developer",
    "O Desenvolvedor pega um pedido e entrega uma PR no seu GitHub: plano, código, testes e prints. Ele precisa de três coisas neste computador.": "The Developer takes a request and delivers a PR on your GitHub: plan, code, tests and screenshots. It needs three things on this computer.",
    "Primeiro, o Acesso completo": "First, Full access",
    "O Desenvolvedor roda comandos, testes e git neste computador. Ligue o Acesso completo no ícone do Revy Agents perto do relógio e volte aqui.": "The Developer runs commands, tests and git on this computer. Turn on Full access from the Revy Agents icon near the clock and come back here.",
    "1. Sua conta do GitHub": "1. Your GitHub account",
    "É onde ficam os seus projetos. O Revy Agents usa a sua conta, com o seu sim pelo código abaixo. Não precisa colar senha nem token.": "This is where your projects are. Revy Agents uses your account, with your permission through the code below. No need to paste a password or token.",
    "Não tem conta? Crie grátis em": "No account? Create one for free at",
    "Clique em Entrar no GitHub. O Revy Agents mostra um código de 8 caracteres.": "Click Sign in to GitHub. Revy Agents shows an 8-character code.",
    "Na página do GitHub que abrir, cole o código e clique em Authorize.": "On the GitHub page that opens, paste the code and click Authorize.",
    "Código": "Code",
    "Copiar": "Copy",
    "Abrir o GitHub": "Open GitHub",
    "Entrar no GitHub": "Sign in to GitHub",
    "Entrar com outra conta": "Sign in with another account",
    "2. Navegador para testar as telas": "2. Browser for testing screens",
    "Na etapa de QA, o Desenvolvedor abre a tela que mudou e tira prints. Ele usa um Chromium só dele, que fica na pasta de dados do Revy Agents (uns 700 MB no disco) e não mexe no seu navegador.": "During QA, the Developer opens the screen that changed and takes screenshots. It uses its own Chromium, kept in Revy Agents' data folder (about 700 MB on disk), and doesn't touch your browser.",
    "Baixar o navegador": "Download the browser",
    "3. Node e git": "3. Node and git",
    "O Revy Agents já traz Node, npm e git para rodar os testes dos seus projetos.": "Revy Agents already includes Node, npm and git to run your projects' tests.",
    "Projeto em outra linguagem (Python, Java, Go…)? Instale a ferramenta dela pelo site oficial e reinicie o Revy Agents. Sem ela, o Desenvolvedor avisa no card qual comando faltou.": "Project in another language (Python, Java, Go…)? Install its tools from the official site and restart Revy Agents. Without them, the Developer says on the card which command was missing.",
    "Esta tela fica no ícone do Revy Agents, em Preparar o Desenvolvedor.": "This screen is in the Revy Agents icon, under Set up the Developer.",
    "Abrir o Revy Agents": "Open Revy Agents",
    "pronto": "ready",
    "pronto · {0}": "ready · {0}",
    "falta": "missing",
    "Pronto. O QA usa este navegador.": "Ready. QA uses this browser.",
    "O Revy Agents já traz Node {0}, npm {1} e git {2} para rodar os testes dos seus projetos.": "Revy Agents already includes Node {0}, npm {1} and git {2} to run your projects' tests.",
    "Preparando (na primeira vez o Revy Agents baixa o GitHub CLI, uns 15 MB)…": "Preparing (the first time, Revy Agents downloads the GitHub CLI, about 15 MB)…",
    "Pronto. O Desenvolvedor já clona, envia e abre PR com a sua conta.": "Ready. The Developer can now clone, push and open PRs with your account.",
    "Cole o código na página do GitHub e autorize. Esta tela segue sozinha quando você terminar.": "Paste the code on the GitHub page and authorize. This screen continues by itself when you finish.",
    "Baixando…": "Downloading…",
    // andamento da primeira abertura
    "Conferindo a pasta da Revy": "Checking the Revy folder",
    "Criando a pasta da Revy": "Creating the Revy folder",
    "Só na primeira vez": "First time only",
    "Também só na primeira vez": "First time only, too",
    "Na primeira vez leva uns minutos": "The first time takes a few minutes",
    "Já está aqui": "Already here",
    "Abrindo seus dados": "Opening your data",
    "Arrumando seus dados": "Organizing your data",
    "Abrindo o painel": "Opening the dashboard",
    // menus
    "Recarregar": "Reload",
    "Configuração…": "Setup…",
    "Abrir no navegador": "Open in browser",
    "Abrir a pasta da Revy": "Open the Revy folder",
    "Acesso completo…": "Full access…",
    "Preparar o Desenvolvedor…": "Set up the Developer…",
    "Trocar de modo…": "Change mode…",
    "Trocar de modo": "Change mode",
    "Trocar de modo?": "Change mode?",
    "Trocar": "Change",
    "Os agentes que estão trabalhando neste computador param. As conversas e os arquivos ficam guardados aqui para quando você voltar.": "Agents working on this computer will stop. Chats and files stay saved here for when you come back.",
    "O app sai deste servidor e mostra a escolha de novo. Nada muda no servidor.": "The app leaves this server and shows the choice again. Nothing changes on the server.",
    "Trocar o servidor…": "Change server…",
    "Abrir quando o computador ligar": "Open when the computer starts",
    "Baixar a versão {0}…": "Download version {0}…",
    "Reiniciar para atualizar ({0})": "Restart to update ({0})",
    "Baixando a versão {0}…": "Downloading version {0}…",
    "Procurando atualização…": "Checking for updates…",
    "Procurar atualização": "Check for updates",
    "Sair": "Quit",
    "Copiar link": "Copy link",
    "Recortar": "Cut",
    "Colar": "Paste",
    "Selecionar tudo": "Select all",
    // avisos e caixas
    "Saiu a versão {0}. Baixe pelo botão no pé da barra.": "Version {0} is out. Download it with the button at the bottom of the sidebar.",
    "A versão {0} está pronta. Reinicie pelo botão no pé da barra.": "Version {0} is ready. Restart with the button at the bottom of the sidebar.",
    "O Revy Agents já está na versão mais nova ({0}).": "Revy Agents is already on the latest version ({0}).",
    "Não consegui procurar atualização agora. Confira a internet e tente de novo.": "Couldn't check for updates now. Check your internet and try again.",
    "Achei a versão {0}. Baixando; aviso quando estiver pronta.": "Found version {0}. Downloading; I'll let you know when it is ready.",
    "Atualização": "Update",
    "Não deu para trocar a versão do Revy Agents: {0}\n\nEle segue na versão atual. A versão nova está em {1}": "Couldn't update Revy Agents: {0}\n\nIt stays on the current version. The new one is at {1}",
    "O Revy Agents continua aberto": "Revy Agents is still open",
    "Ele fica aqui perto do relógio. Ctrl+Alt+R abre de volta.": "It stays here near the clock. Ctrl+Alt+R opens it again.",
    "Desligar o Acesso completo?": "Turn off Full access?",
    "Ligar o Acesso completo?": "Turn on Full access?",
    "O agente volta a trabalhar só com a pasta da Revy, a internet e as contas conectadas. O Desenvolvedor para de rodar.": "The agent goes back to working only with the Revy folder, the internet and the connected accounts. The Developer stops running.",
    "O agente pode ler, mudar e rodar qualquer coisa neste computador. Ligue só se você programa e quer o terminal e o agente Desenvolvedor.": "The agent can read, change and run anything on this computer. Turn it on only if you code and want the terminal and the Developer agent.",
    "Mover para Aplicativos": "Move to Applications",
    "Mover a Revy para Aplicativos?": "Move Revy to Applications?",
    "Ela está aberta de uma cópia temporária. Em Aplicativos ela se atualiza sozinha.": "It is running from a temporary copy. In Applications it updates itself.",
    "Mover e abrir de novo": "Move and reopen",
    "Agora não": "Not now",
    "Não deu para mover. Feche a Revy e arraste o ícone dela para Aplicativos.": "Couldn't move it. Quit Revy and drag its icon to Applications.",
    "a Revy está incompleta; baixe e instale de novo": "Revy is incomplete; download and install it again",
    "Desligar": "Turn off",
    "Ligar": "Turn on",
    "Cancelar": "Cancel",
    "Não deu para trocar: {0}": "Couldn't change it: {0}",
    // erros que a pessoa lê
    "Esse endereço não serve. Use o do seu painel, com https.": "That address doesn't work. Use your dashboard's, with https.",
    "Não deu para entrar: {0}": "Couldn't sign in: {0}",
    "Não deu para baixar: {0}": "Couldn't download: {0}",
    "Diga seu nome: ele vai nos registros do Revy Agents.": "Enter your name: it goes in Revy Agents' records.",
    "Confira o e-mail.": "Check the email.",
    "Escolha uma pasta do computador.": "Choose a folder on the computer.",
    "Essa pasta já tem outras coisas. Escolha uma pasta vazia (ou a de um Revy Agents que já existia).": "That folder already has other things in it. Choose an empty folder (or one from an existing Revy Agents).",
    "A porta {0} do painel está ocupada por outro programa ({1}, pid {2}). Feche esse programa e tente de novo.": "The dashboard's port {0} is in use by another program ({1}, pid {2}). Close that program and try again.",
    "A porta {0} do painel não ficou livre.": "The dashboard's port {0} did not become free.",
    "sem nome": "no name",
    "o painel não respondeu em 90 s; veja {0}": "the dashboard didn't answer in 90 s; see {0}",
    "o painel respondeu {0}": "the dashboard answered {0}",
    "ligar cancelado: o modo local foi desligado": "start cancelled: local mode was turned off",
    "o passo {0} parou ({1}): {2}": "step {0} stopped ({1}): {2}",
    "o banco não foi criado (initdb {0}): {1}": "the database wasn't created (initdb {0}): {1}",
    "o banco não subiu (pg_ctl {0}); veja {1}": "the database didn't start (pg_ctl {0}); see {1}",
    "o Claude Code não foi baixado: {0}": "Claude Code wasn't downloaded: {0}",
    "sem detalhe": "no details",
    "o GitHub respondeu {0} ao baixar o gh": "GitHub answered {0} while downloading gh",
    "o gh baixado não confere (sha256); tente de novo": "the downloaded gh doesn't match (sha256); try again",
    "não deu para abrir o zip do gh": "couldn't open the gh zip",
    "o login do GitHub não terminou": "the GitHub sign-in didn't finish",
    "entrou, mas o git não ficou ligado ao GitHub: {0}": "signed in, but git wasn't connected to GitHub: {0}",
    "o navegador não foi baixado": "the browser wasn't downloaded",
    "não deu para preparar a versão nova: {0}": "couldn't prepare the new version: {0}",
    "não deu para tirar a versão atual do lugar: {0}": "couldn't move the current version: {0}",
    "não deu para pôr a versão nova; a atual voltou: {0}": "couldn't put the new version in place; the current one is back: {0}",
    "nada baixado": "nothing downloaded",
  };

  const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const padroes = Object.keys(EN).filter((c) => c.includes("{0}")).sort((a, b) => b.length - a.length)
    .map((c) => [c, new RegExp(`^${c.split(/\{\d\}/).map(escapar).join("([\\s\\S]+?)")}$`)]);
  let idioma = "pt";

  /** "pt-BR" e afins são português; qualquer outra língua do sistema recebe inglês. */
  const idiomaDe = (locale) => (/^pt\b/i.test(String(locale ?? "")) ? "pt" : "en");
  const usar = (novo) => { idioma = novo === "en" ? "en" : "pt"; return idioma; };

  function traduzir(frase) {
    if (idioma !== "en" || typeof frase !== "string") return frase;
    if (Object.hasOwn(EN, frase)) return EN[frase];
    for (const [chave, regex] of padroes) {
      const m = regex.exec(frase);
      if (m) return EN[chave].replace(/\{(\d)\}/g, (_, i) => traduzir(m[Number(i) + 1])); // o valor também pode ser uma frase nossa
    }
    return frase;
  }

  // A tela inteira: os textos, os rótulos para leitor de tela e os exemplos dos campos. Chamada de novo, põe a tela no idioma
  // de agora: o português de cada nó (e de cada atributo) fica guardado na primeira vez.
  const originais = new WeakMap();
  const original = (dono, qual, agora) => {
    if (!originais.has(dono)) originais.set(dono, {});
    return (originais.get(dono)[qual] ??= agora);
  };
  function traduzirPagina(doc) {
    doc.documentElement.lang = idioma === "en" ? "en" : "pt-BR";
    const nos = doc.createTreeWalker(doc.body, 4 /* SHOW_TEXT */);
    while (nos.nextNode()) {
      const no = nos.currentNode;
      if (!no.data.trim() || ["SCRIPT", "STYLE"].includes(no.parentElement.tagName)) continue;
      const frase = original(no, "texto", no.data), texto = frase.trim();
      no.data = frase.replace(texto, () => traduzir(texto));
    }
    for (const atributo of ["aria-label", "placeholder"]) for (const el of doc.querySelectorAll(`[${atributo}]`)) el.setAttribute(atributo, traduzir(original(el, atributo, el.getAttribute(atributo))));
  }
  // Uma frase que chega depois (o erro de um campo): sai no idioma de agora e troca junto com a tela.
  function escrever(el, frase) {
    el.textContent = frase;
    if (!el.firstChild) return;
    original(el.firstChild, "texto", frase);
    el.firstChild.data = traduzir(frase);
  }

  raiz.RevyTextos = { EN, idiomaDe, usar, atual: () => idioma, traduzir, traduzirPagina, escrever };
  if (raiz.document) {
    usar(new URLSearchParams(raiz.location.search).get("idioma"));
    traduzirPagina(raiz.document);
  }
})(globalThis);
