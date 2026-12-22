// O que o instalador escreve e pergunta no terminal, no idioma da instalação: o do workspace que já existe ou, na primeira
// vez, REVY_IDIOMA (pt ou en) e o do modelo (inglês). A frase em português do código é a chave, como no Docker e no painel;
// a tradução acontece só na saída, então quem chama `instalar()` por código continua recebendo o português.
import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { join } from "node:path";
import { lerCliente } from "../comum/cliente.mjs";
import { criarNoIdioma } from "../docker/idioma.mjs";
import { MODELO_WORKSPACE } from "./instalar-workspace.mjs";
import { lerEscondido } from "../comum/terminal.mjs";

const MOTIVO_VALE = "Nothing was changed.";
export const EN = {
  // andamento
  "requisitos: ok": "requirements: ok",
  "falta {0}: {1}": "missing {0}: {1}",
  "aviso: {0}": "warning: {0}",
  ".env: gerei {0}": ".env: generated {0}",
  ".env: nada a gerar": ".env: nothing to generate",
  "OpenClaw {0}: instalado em {1}": "OpenClaw {0}: installed in {1}",
  "OpenClaw {0}: em dia": "OpenClaw {0}: up to date",
  "a atualização de antes parou no meio: termino ela primeiro": "the previous update stopped halfway: finishing it first",
  "banco: subindo (na primeira vez baixa a imagem e leva alguns minutos)...": "database: starting (the first time it downloads the image and takes a few minutes)...",
  "banco: de pé e migrado": "database: running and migrated",
  "banco: migrado": "database: migrated",
  "modelo: nenhum conectado ainda": "model: none connected yet",
  "modelo: {0}": "model: {0}",
  "config do gateway: recusada; as últimas linhas:": "gateway config: refused; the last lines:",
  "config do gateway: válida": "gateway config: valid",
  "gateway.sh config validate falhou sem dizer nada ({0})": "gateway.sh config validate failed without saying anything ({0})",
  "serviços: gateway e painel reiniciados": "services: gateway and dashboard restarted",
  "serviços: parados durante a troca": "services: stopped during the change",
  "serviços: nenhum registrado, então nada foi parado nem religado. Para terminar a instalação e registrá-los, rode node ops/operacao/instalar.mjs": "services: none registered, so nothing was stopped or restarted. To finish the installation and register them, run node ops/operacao/instalar.mjs",
  "serviços: {0}": "services: {0}",
  "esperando o gateway ficar pronto (leva de 1 a 2 minutos)...": "waiting for the gateway to be ready (takes 1 to 2 minutes)...",
  "não ficou de pé: {0}; veja {1}": "did not start: {0}; see {1}",
  "pronto: painel em {0} (usuário {1})": "ready: dashboard at {0} (user {1})",
  "Conecte um modelo no passo DeepSeek ou no passo Claude de Configurações.": "Connect a model in the DeepSeek step or the Claude step of Settings.",
  "falta a senha: rode `node ops/operacao/instalar.mjs senha` no seu terminal e depois rode o instalar de novo": "the password is missing: run `node ops/operacao/instalar.mjs senha` in your terminal and then run the installer again",
  "senha de {0} gravada; agora rode o instalar de novo": "password for {0} saved; now run the installer again",
  "sem terminal: rode `node ops/operacao/instalar.mjs senha` no seu terminal; a senha é pedida sem eco": "no terminal: run `node ops/operacao/instalar.mjs senha` in your terminal; the password is asked without showing it",
  [`uso: node ops/operacao/instalar.mjs [--workspace <pasta>] [--dono <nome>]
     node ops/operacao/instalar.mjs senha
     node ops/operacao/instalar.mjs --atualizar
     node ops/operacao/instalar.mjs --desinstalar [--apagar-dados]`]: `usage: node ops/operacao/instalar.mjs [--workspace <folder>] [--dono <owner name>]   install
     node ops/operacao/instalar.mjs senha                                          set the password
     node ops/operacao/instalar.mjs --atualizar                                    update
     node ops/operacao/instalar.mjs --desinstalar [--apagar-dados]                 uninstall [and delete the data]`,
  "portas: gateway {0}, painel {1}, banco {2}": "ports: gateway {0}, dashboard {1}, database {2}",
  "dono: {0}": "owner: {0}",
  "workspace: apaguei {0}": "workspace: deleted {0}",
  "OpenClaw: apaguei {0}": "OpenClaw: deleted {0}",
  "WhatsApp pessoal: apaguei {0}": "Personal WhatsApp: deleted {0}",
  "serviços: removidos": "services: removed",
  "pronto: desinstalado": "done: uninstalled",
  "Node 24 (>= 24.16): instale pelo nodejs.org ou pelo nvm (o motor tem .nvmrc)": "Node 24 (>= 24.16): install it from nodejs.org or with nvm (the engine has .nvmrc)",
  "o npm que vem com o Node: reinstale o Node pelo nodejs.org": "the npm that comes with Node: reinstall Node from nodejs.org",
  "Git Bash: vem no Git for Windows (git-scm.com)": "Git Bash: comes with Git for Windows (git-scm.com)",
  "Docker rodando: Docker Desktop no Windows e no macOS, Docker Engine no Linux": "Docker running: Docker Desktop on Windows and macOS, Docker Engine on Linux",
  "rode loginctl enable-linger $USER (pode pedir sua senha)": "run loginctl enable-linger $USER (it may ask for your password)",
  "sem o Claude Code (claude), o Claude no Chat do painel não aparece": "without Claude Code (claude), Claude does not show up in the dashboard's chat",
  "confira que o Docker abre no login; senão o banco não volta depois de reiniciar o computador": "check that Docker opens at login; otherwise the database does not come back after restarting the computer",
  '{0} era {1} e agora é {2}': "{0} was {1} and is now {2}",
  '{0} era {1} e agora falta ou não vale': "{0} was {1} and is now missing or invalid",
  "vazio": "empty",
  'tire "{0}", {1}': 'remove "{0}", {1}',
  'tire "{0}"': 'remove "{0}"',
  'ponha "{0}": {1}, {2}': 'set "{0}": {1}, {2}',
  'ponha "{0}": {1}': 'set "{0}": {1}',
  // perguntas
  "Seu nome (vai nos commits): ": "Your name (goes in the commits): ",
  "Seu e-mail (vai nos commits): ": "Your email (goes in the commits): ",
  "Senha nova de {0} (mínimo {1} caracteres): ": "New password for {0} (at least {1} characters): ",
  "De novo: ": "Again: ",
  "as duas não batem; nada mudou": "the two don't match; nothing changed",
  "a senha precisa de pelo menos {0} caracteres": "the password needs at least {0} characters",
  "{0} não é dono em config/pessoas.json": "{0} is not an owner in config/pessoas.json",
  "Para apagar, digite apagar: ": "To delete, type apagar: ",
  "não digitou apagar: nada foi apagado": "you did not type apagar: nothing was deleted",
  "sem terminal: rode `{0}` no seu terminal; nada foi apagado": "no terminal: run `{0}` in your terminal; nothing was deleted",
  "cancelado: nada foi apagado": "cancelled: nothing was deleted",
  'falta nome e e-mail do git: rode git config --global user.name "Seu Nome" e git config --global user.email voce@exemplo.com e rode o instalar de novo com as mesmas opções: {0}': 'git name and email are missing: run git config --global user.name "Your Name" and git config --global user.email you@example.com and run the installer again with the same options: {0}',
  'falta nome e e-mail do git: rode git config --global user.name "Seu Nome" e git config --global user.email voce@exemplo.com e rode o instalar de novo': 'git name and email are missing: run git config --global user.name "Your Name" and git config --global user.email you@example.com and run the installer again',
  // pedaços que entram em outras frases
  "sem detalhe": "no details",
  "ausente": "missing",
  "painel": "dashboard",
  "gateway, painel": "gateway, dashboard",
  "banco": "database",
  "o workspace": "the workspace",
  "o motor": "the engine",
  "confira se o Docker está aberto": "check that Docker is open",
  "Desinstale por lá": "Uninstall it from there",
  "Use outra pasta de workspace (--workspace <pasta>)": "Use another workspace folder (--workspace <folder>)",
  "Ponha o motor em outra pasta": "Put the engine in another folder",
  "Apague à mão o que for do brain": "Delete by hand whatever belongs to the brain",
  'Use nomes próprios neste workspace: grave no config/cliente.json dele {0}, trocando "ana" por um nome só seu': 'Give this workspace its own names: put {0} in its config/cliente.json, replacing "ana" with a name of your own',
  'grave no config/cliente.json dele {0}, trocando "ana" por um nome só seu': 'put {0} in its config/cliente.json, replacing "ana" with a name of your own',
  "o serviço {0}": "the service {0}",
  "a pasta {0}": "the folder {0}",
  "o banco sai com {0}": "the database is removed with {0}",
  "o banco {0}": "the database {0}",
  "o banco": "the database",
  // recusas
  "nada instalado neste motor: rode node ops/operacao/instalar.mjs": "nothing installed in this engine: run node ops/operacao/instalar.mjs",
  '{0} não tem "local": true, e este instalador só faz instalação local. Não mexi em nada. {1}': `{0} does not have "local": true, and this installer only does local installations. ${MOTIVO_VALE} {1}`,
  "o OpenClaw deste motor está ausente, e o certo é {0}; os serviços estão registrados e podem estar usando a pasta. Não troquei nada: rode node ops/operacao/instalar.mjs --atualizar, que faz a troca e reinicia os serviços": "this engine's OpenClaw is missing and should be {0}; the services are registered and may be using the folder. Nothing was replaced: run node ops/operacao/instalar.mjs --atualizar, which replaces it and restarts the services",
  "o OpenClaw deste motor está na versão {0}, e o certo é {1}; os serviços estão registrados e podem estar usando a pasta. Não troquei nada: rode node ops/operacao/instalar.mjs --atualizar, que faz a troca e reinicia os serviços": "this engine's OpenClaw is on version {0} and should be {1}; the services are registered and may be using the folder. Nothing was replaced: run node ops/operacao/instalar.mjs --atualizar, which replaces it and restarts the services",
  "{0} pela metade": "{0} (incomplete)",
  "o docker não subiu o banco: {0}": "docker did not start the database: {0}",
  "o banco não respondeu em {0} s: veja {1}": "the database did not answer in {0} s: see {1}",
  "o banco não respondeu; {0}": "the database did not answer; {0}",
  "o volume {0} não foi apagado: {1}": "the volume {0} was not deleted: {1}",
  "o banco não foi parado: {0}": "the database was not stopped: {0}",
  "{0}; {1}": "{0}; {1}",
  "perfil inválido: {0}": "invalid profile: {0}",
  "{0} ({1}) e a pasta do OpenClaw ({2}) estão um dentro do outro: desinstalar apagaria os dois. Não mexi em nada. {3}": `{0} ({1}) and the OpenClaw folder ({2}) are one inside the other: uninstalling would delete both. ${MOTIVO_VALE} {3}`,
  "os nomes em {0} não são os desta instalação: {1}. Não mexi em nada. Nesse arquivo, {2} e {3}": `the names in {0} are not this installation's: {1}. ${MOTIVO_VALE} In that file, {2} and {3}`,
  "rode de novo; para trocar de nome, depois disso rode node ops/operacao/instalar.mjs --desinstalar": "run again; to change the names, after that run node ops/operacao/instalar.mjs --desinstalar",
  "rode de novo": "run again",
  "{0} é de outra instalação deste computador ({1}). Não mexi em nada. {2}": `{0} belongs to another installation on this computer ({1}). ${MOTIVO_VALE} {2}`,
  "{0} aponta para {1}, num disco que não responde: não dá para saber de quem é. Não mexi em nada. Ligue o disco e rode de novo": `{0} points to {1}, on a disk that does not answer: there is no way to know whose it is. ${MOTIVO_VALE} Connect the disk and run again`,
  "Esse motor usa este mesmo workspace: rode lá {0}, que deixa os dados no lugar": "That engine uses this same workspace: run {0} there, which leaves the data in place",
  "{0}. Ou, se não precisa mais daquele brain, rode {1} --apagar-dados na pasta do motor dele: isso apaga os dados dele, o workspace {2} e o banco": "{0}. Or, if you no longer need that brain, run {1} --apagar-dados in its engine folder: that deletes its data, the workspace {2} and the database",
  "{0} já existe, sem openclaw.json mas com outros arquivos: {1}": "{0} already exists, without openclaw.json but with other files: {1}",
  "{0} já existe e não é desta instalação: {1}": "{0} already exists and is not from this installation: {1}",
  'pode ser de outro OpenClaw seu. Não mexi em nada. Use outro "perfil" no config/cliente.json deste workspace ou, se essa pasta não serve mais, mude o nome dela': `it may belong to another OpenClaw of yours. ${MOTIVO_VALE} Use another "perfil" (profile) in this workspace's config/cliente.json or, if you no longer need that folder, rename it`,
  "o arquivo do serviço {0}, {1}, está estragado ou não deu para ler, e não dá para saber de quem é. Não mexi em nada. Se ele não serve mais, apague e rode de novo": `the file of the service {0}, {1}, is damaged or unreadable, and there is no way to know whose it is. ${MOTIVO_VALE} If you no longer need it, delete it and run again`,
  "o serviço {0} já existe e não é de um brain. Não mexi em nada. {1}": `the service {0} already exists and does not belong to a brain. ${MOTIVO_VALE} {1}`,
  "não deu para ver se já existe um banco {0}: {1}. Não mexi em nada; {2}": "couldn't check whether a database {0} already exists: {1}. Nothing was changed; {2}",
  "já existe um banco {0}, de uma instalação anterior, e este workspace não tem a senha dele. Não mexi em nada. Se você tem a senha, ponha BRAIN_DB_SENHA no .env deste workspace e rode de novo; se não precisa mais desses dados, apague com {1}": `there is already a database {0}, from an earlier installation, and this workspace does not have its password. ${MOTIVO_VALE} If you have the password, put BRAIN_DB_SENHA in this workspace's .env and run again; if you no longer need that data, delete it with {1}`,
  "docker rm -f {0} e docker volume rm {1}": "docker rm -f {0} and docker volume rm {1}",
  "{0} é o motor, a sua pasta pessoal, ou uma pasta que contém um deles ou está dentro do motor. Não mexi em nada. Escolha uma pasta vazia com --workspace": `{0} is the engine, your home folder, or a folder that contains one of them or is inside the engine. ${MOTIVO_VALE} Choose an empty folder with --workspace`,
  "{0} já tem outras coisas e não é o workspace desta instalação; não vou misturar o brain com elas (o git-sync commitaria e empurraria tudo). Não mexi em nada. Escolha uma pasta vazia com --workspace": `{0} already has other things in it and is not this installation's workspace; I won't mix the brain with them (git-sync would commit and push everything). ${MOTIVO_VALE} Choose an empty folder with --workspace`,
  "o workspace {0} está num disco que não responde: não mexi em nada. Ligue o disco e rode de novo": "the workspace {0} is on a disk that does not answer: nothing was changed. Connect the disk and run again",
  "o workspace {0} não está mais lá: não mexi em nada. Se você mudou a pasta de lugar, ponha de volta ali e rode de novo; se ela foi apagada de vez, rode node ops/operacao/instalar.mjs, que diz como seguir": "the workspace {0} is no longer there: nothing was changed. If you moved the folder, put it back and run again; if it was deleted for good, run node ops/operacao/instalar.mjs, which says how to continue",
  "config/cliente.json de {0} falta ou não diz quais são os serviços e o banco desta instalação: não mexi em nada. Conserte o arquivo; se ele sumiu, rode node ops/operacao/instalar.mjs, que o recria": "config/cliente.json in {0} is missing or does not say which services and database belong to this installation: nothing was changed. Fix the file; if it is gone, run node ops/operacao/instalar.mjs, which creates it again",
  "este comando para os serviços e está rodando de dentro de um deles ({0}): cairia junto, no meio. Não mexi em nada. Rode num terminal seu": `this command stops the services and is running inside one of them ({0}): it would go down too, halfway. ${MOTIVO_VALE} Run it in a terminal of your own`,
  "este workspace já tem dono ({0})": "this workspace already has an owner ({0})",
  "este motor já instala {0}, que não está mais lá. Se você mudou a pasta de lugar, ponha de volta ali e rode de novo sem --workspace; para instalar em outra, use outra cópia do motor, com nomes próprios no workspace dela: {1}": "this engine already installs {0}, which is no longer there. If you moved the folder, put it back and run again without --workspace; to install in another one, use another copy of the engine, with its own names in its workspace: {1}",
  "este motor já instala {0}. Para trocar, rode node ops/operacao/instalar.mjs --desinstalar --apagar-dados, que apaga esse workspace e o banco dele; ou use outra cópia do motor, com nomes próprios no workspace dela: {1}": "this engine already installs {0}. To change it, run node ops/operacao/instalar.mjs --desinstalar --apagar-dados, which deletes that workspace and its database; or use another copy of the engine, with its own names in its workspace: {1}",
  "BRAIN_DB_SENHA e BRAIN_DB_URL não batem; confira o .env": "BRAIN_DB_SENHA and BRAIN_DB_URL don't match; check .env",
  "BRAIN_DB_PORTA e BRAIN_DB_URL não batem; confira o .env": "BRAIN_DB_PORTA and BRAIN_DB_URL don't match; check .env",
  "git init falhou: {0}": "git init failed: {0}",
  "git add falhou: {0}": "git add failed: {0}",
  "git commit falhou: {0}": "git commit failed: {0}",
  // OpenClaw e npm
  "npm não encontrado ao lado do Node": "npm not found next to Node",
  "npm não instalou o OpenClaw {0}: {1}": "npm did not install OpenClaw {0}: {1}",
  "o sistema não deixou trocar a pasta {0} ({1}), mesmo esperando uns segundos. A causa provável é o antivírus examinando os arquivos novos, ou uma janela aberta na pasta (Explorer, terminal, editor). O OpenClaw de antes continua no lugar e funcionando. Feche o que estiver usando a pasta e rode o comando de novo": "the system did not allow replacing the folder {0} ({1}), even after waiting a few seconds. The likely cause is the antivirus scanning the new files, or a window open on the folder (Explorer, terminal, editor). The previous OpenClaw is still in place and working. Close whatever is using the folder and run the command again",
  "o sistema não deixou trocar a pasta {0} ({1}), mesmo esperando uns segundos. A causa provável é o antivírus examinando os arquivos novos, ou uma janela aberta na pasta (Explorer, terminal, editor). O OpenClaw de antes ficou em {2} e volta para o lugar na próxima rodada. Feche o que estiver usando a pasta e rode o comando de novo": "the system did not allow replacing the folder {0} ({1}), even after waiting a few seconds. The likely cause is the antivirus scanning the new files, or a window open on the folder (Explorer, terminal, editor). The previous OpenClaw is in {2} and goes back in place on the next run. Close whatever is using the folder and run the command again",
  "o sistema não deixou trocar a pasta {0} ({1}), mesmo esperando uns segundos. A causa provável é o antivírus examinando os arquivos novos, ou uma janela aberta na pasta (Explorer, terminal, editor). Feche o que estiver usando a pasta e rode o comando de novo": "the system did not allow replacing the folder {0} ({1}), even after waiting a few seconds. The likely cause is the antivirus scanning the new files, or a window open on the folder (Explorer, terminal, editor). Close whatever is using the folder and run the command again",
  "o pacote não deu o OpenClaw {0}: {1}": "the package did not provide OpenClaw {0}: {1}",
  "saiu com {0}": "exited with {0}",
  "veio a versão nenhuma": "no version came",
  "veio a versão {0}": "version {0} came",
  "falta node_modules/.bin/openclaw": "node_modules/.bin/openclaw is missing",
  // serviços
  "schtasks recusou {0} (código {1}): {2}": "schtasks refused {0} (code {1}): {2}",
  "launchctl recusou {0} (código {1}): {2}": "launchctl refused {0} (code {1}): {2}",
  "systemctl --user recusou {0} (código {1}): {2}": "systemctl --user refused {0} (code {1}): {2}",
  "não descobri o usuário (whoami falhou)": "couldn't find out the user (whoami failed)",
  "falta o .env na raiz: as tarefas vão falhar até ele existir": ".env is missing at the root: the tasks will fail until it exists",
  "Git Bash não encontrado: o gateway e os crons não rodam sem o Git for Windows": "Git Bash not found: the gateway and the crons don't run without Git for Windows",
  "o {0} não subiu agora; o agendador tenta de novo em um minuto": "{0} did not start now; the scheduler tries again in a minute",
  // atualizar
  "esta instalação foi desinstalada (--desinstalar), então não atualizei nada. O próximo passo é instalar de novo: rode node ops/operacao/instalar.mjs": "this installation was uninstalled (--desinstalar), so nothing was updated. The next step is to install again: run node ops/operacao/instalar.mjs",
  "motor: atualizado para a versão estável": "engine: updated to the stable version",
  "motor: já está na versão estável": "engine: already on the stable version",
  "git do workspace: tirei a trava que um serviço deixou ao parar ({0})": "workspace git: removed the lock a service left when it stopped ({0})",
  "npm ci falhou ({0}), e sem ele o gateway e o painel podem não abrir": "npm ci failed ({0}), and without it the gateway and the dashboard may not open",
  "não atualizei: {0}. Os serviços foram religados": "not updated: {0}. The services are running again",
  "não atualizei: {0}. E {1}": "not updated: {0}. And {1}",
  "não atualizei: {0}": "not updated: {0}",
  "não religou: {0}. Rode: {1}": "did not start again: {0}. Run: {1}",
  "não reiniciou: {0}. Rode: {1}": "did not restart: {0}. Run: {1}",
  "o motor está atualizado, mas {0}": "the engine is updated, but {0}",
  "se esta janela fechar antes do fim, rode node ops/operacao/instalar.mjs --atualizar de novo: ele termina a troca e liga os serviços": "if this window closes before the end, run node ops/operacao/instalar.mjs --atualizar again: it finishes the change and starts the services",
  "se esta janela fechar antes do fim, rode node ops/operacao/instalar.mjs --atualizar de novo: ele termina a troca": "if this window closes before the end, run node ops/operacao/instalar.mjs --atualizar again: it finishes the change",
  "o código novo já está no motor, mas a atualização parou: {0} Depois rode node ops/operacao/instalar.mjs --atualizar de novo": "the new code is already in the engine, but the update stopped: {0} Then run node ops/operacao/instalar.mjs --atualizar again",
  "a atualização parou: {0} Depois rode node ops/operacao/instalar.mjs --atualizar de novo": "the update stopped: {0} Then run node ops/operacao/instalar.mjs --atualizar again",
  "{0}. Os serviços foram religados.": "{0}. The services are running again.",
  "{0}. E não religou: {1}. Rode: {2}.": "{0}. And did not start again: {1}. Run: {2}.",
  "{0}. E não reiniciou: {1}. Rode: {2}.": "{0}. And did not restart: {1}. Run: {2}.",
  "o arquivo do serviço {0}, {1}, está estragado; para refazer, rode node ops/operacao/servico.mjs instalar": "the file of the service {0}, {1}, is damaged; to make it again, run node ops/operacao/servico.mjs instalar",
  "sem-remoto": "the stable version was not found",
  "espera-o-git-sync": "git refused the change (files edited in the engine?)",
  "pausado": "paused",
  // desinstalar
  "não apago {0}: é um link; tire o link e rode de novo": "I won't delete {0}: it is a link; remove the link and run again",
  "não apago {0}: o caminho não é absoluto": "I won't delete {0}: the path is not absolute",
  "não apago {0}: é o motor, a sua pasta pessoal, a raiz do disco ou uma pasta que contém um deles; apague à mão o que for do brain": "I won't delete {0}: it is the engine, your home folder, the root of the disk or a folder that contains one of them; delete by hand whatever belongs to the brain",
  "não apago {0}: a pasta já tinha outras coisas antes da instalação. Nada foi apagado. Rode {1}, sem o --apagar-dados, e depois apague à mão o que for do brain; o banco sai com {2}": "I won't delete {0}: the folder already had other things before the installation. Nothing was deleted. Run {1}, without --apagar-dados, and then delete by hand whatever belongs to the brain; the database is removed with {2}",
  "não apago {0}: a pasta já tinha outras coisas antes da instalação. Nada foi apagado. Rode {1}, sem o --apagar-dados, e depois apague à mão o que for do brain": "I won't delete {0}: the folder already had other things before the installation. Nothing was deleted. Run {1}, without --apagar-dados, and then delete by hand whatever belongs to the brain",
  "não apago {0}: não está anotado se a pasta tinha outras coisas antes da instalação. Nada foi apagado. Rode {1}, sem o --apagar-dados, e depois apague à mão o que for do brain; o banco sai com {2}": "I won't delete {0}: there is no record of whether the folder had other things before the installation. Nothing was deleted. Run {1}, without --apagar-dados, and then delete by hand whatever belongs to the brain; the database is removed with {2}",
  "não apago {0}: não está anotado se a pasta tinha outras coisas antes da instalação. Nada foi apagado. Rode {1}, sem o --apagar-dados, e depois apague à mão o que for do brain": "I won't delete {0}: there is no record of whether the folder had other things before the installation. Nothing was deleted. Run {1}, without --apagar-dados, and then delete by hand whatever belongs to the brain",
  "não removi {0}": "couldn't remove {0}",
  "não apaguei {0} por inteiro ({1}); feche o que estiver usando a pasta": "couldn't delete all of {0} ({1}); close whatever is using the folder",
  "falta só apagar {0}: rode {1}": "only {0} is left to delete: run {1}",
  "vai sumir: volume {0}": "will be deleted: volume {0}",
  "vai sumir: {0}": "will be deleted: {0}",
  "vai ficar: volume {0}": "will stay: volume {0}",
  "vai ficar: {0}": "will stay: {0}",
  "volume {0}: o Docker não respondeu; só apago se der para saber que é desta instalação": "volume {0}: Docker did not answer; I only delete it if I can tell it is from this installation",
  "sem perfil no cliente.json: não apaguei nada do OpenClaw": "no profile in cliente.json: nothing from OpenClaw was deleted",
  "OpenClaw: {0} já não existia": "OpenClaw: {0} was already gone",
  "OpenClaw: {0} ficou, porque não dá para provar que é desta instalação; se for, apague à mão": "OpenClaw: {0} stays, because there is no proof it is from this installation; if it is, delete it by hand",
  "banco: apaguei o volume {0}": "database: deleted the volume {0}",
  "banco: parado": "database: stopped",
  "banco: não mexi no {0}, porque não dá para provar que é desta instalação; se for, apague com {1}": "database: left {0} alone, because there is no proof it is from this installation; if it is, delete it with {1}",
  "banco: não mexi no {0}, porque não dá para provar que é desta instalação; se for, pare com {1}": "database: left {0} alone, because there is no proof it is from this installation; if it is, stop it with {1}",
  "ficaram: {0}, volume {1} e {2}; para apagar também: {3}": "kept: {0}, volume {1} and {2}; to delete them too: {3}",
  "não terminei: {0}": "couldn't finish: {0}",
  "já feito: {0}": "already done: {0}",
  "nenhum dado foi apagado": "no data was deleted",
  "resolva isso e rode {0} de novo: ele continua de onde parou": "fix that and run {0} again: it continues where it stopped",
};

export const noIdioma = criarNoIdioma(EN);

/** O idioma da instalação em `ws`; pasta que ainda não existe: REVY_IDIOMA, senão o do modelo. */
export function idiomaDoInstalador(ws, env = process.env) {
  try {
    if (existsSync(join(ws, "config", "cliente.json"))) return lerCliente(ws).idioma;
  } catch { /* cliente.json estragado: o erro dele sai adiante, no idioma pedido */ }
  const pedido = env.REVY_IDIOMA?.trim();
  return ["pt", "en"].includes(pedido) ? pedido : lerCliente(MODELO_WORKSPACE).idioma;
}

/** A saída e as perguntas do terminal no idioma pedido, para passar às funções do instalador. */
export function terminalNoIdioma(idioma) {
  const t = (texto) => noIdioma(idioma, texto);
  return {
    log: (linha) => console.log(t(linha)),
    erro: (linha) => console.error(t(linha)),
    ler: (texto) => lerEscondido(t(texto)),
    perguntar: async (texto) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try { return await rl.question(t(texto)); } finally { rl.close(); }
    },
  };
}
