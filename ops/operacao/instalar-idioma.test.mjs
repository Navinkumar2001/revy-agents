// O instalador em inglês: cada frase que ele escreve, pergunta ou lança tem inglês, com o valor dentro. E o idioma escolhido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { idiomaDoInstalador, noIdioma } from "./instalar-idioma.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const ARQUIVOS = ["instalar.mjs", "instalar-comum.mjs", "instalar-donos.mjs", "instalar-manutencao.mjs", "instalar-runtime.mjs", "instalar-workspace.mjs"];
const en = (x) => noIdioma("en", x);
const PT = /[ãõçáéíóúâêô]|\b(não|você|rode|pasta|serviços?|senha de|falta)\b/i;
// O `${...}` simples vira um valor; frase com outra dentro (condição) entra nos exemplos abaixo.
const frases = ARQUIVOS.flatMap((f) => [...readFileSync(join(aqui, f), "utf8").matchAll(/(?:new Error|log|erro|fiz|falhar|perguntar|ler)\((?:`((?:[^`$]|\$\{[^`{}]*\})*)`|"([^"]*)")\)/g)]
  .map((m) => ({ f, frase: (m[1] ?? m[2]).replace(/\$\{[^}]*\?[^}]*\}/g, "").replace(/\$\{[^}]*\}/g, "X1") })));

test("toda frase do instalador tem inglês", () => {
  assert.ok(frases.length > 60, String(frases.length));
  const faltam = frases.filter(({ frase }) => !/^X1[:.]|X1\.?X1|brainX1$|se for, X1$/.test(frase) && PT.test(frase) && en(frase) === frase);
  assert.deepEqual(faltam, []);
});

test("frases montadas em pedaços saem inteiras em inglês, com os valores no lugar", () => {
  for (const [pt, esperado] of [
    ["falta docker: Docker rodando: Docker Desktop no Windows e no macOS, Docker Engine no Linux", "missing docker: Docker running: Docker Desktop on Windows and macOS, Docker Engine on Linux"],
    ["o banco brain_ana é de outra instalação deste computador (workspace C:/b, motor C:/m). Não mexi em nada. Desinstale por lá", "the database brain_ana belongs to another installation on this computer (workspace C:/b, motor C:/m). Nothing was changed. Uninstall it from there"],
    ["não atualizei: offline. E não reiniciou: gateway, painel. Rode: node ops/operacao/servico.mjs reiniciar gateway painel", "not updated: offline. And did not restart: gateway, dashboard. Run: node ops/operacao/servico.mjs reiniciar gateway painel"],
    ["a atualização parou: npm ci falhou (EPERM), e sem ele o gateway e o painel podem não abrir. Os serviços foram religados. Depois rode node ops/operacao/instalar.mjs --atualizar de novo", "the update stopped: npm ci failed (EPERM), and without it the gateway and the dashboard may not open. The services are running again. Then run node ops/operacao/instalar.mjs --atualizar again"],
    ['os nomes em C:/b/config/cliente.json não são os desta instalação: perfil era "ana" e agora é "bia"; local era true e agora falta ou não vale. Não mexi em nada. Nesse arquivo, ponha "perfil": "ana", ponha "local": true e rode de novo', 'the names in C:/b/config/cliente.json are not this installation\'s: perfil was "ana" and is now "bia"; local was true and is now missing or invalid. Nothing was changed. In that file, set "perfil": "ana", set "local": true and run again'],
    ["não terminei: o volume x_dados não foi apagado: timeout; confira se o Docker está aberto", "couldn't finish: the volume x_dados was not deleted: timeout; check that Docker is open"],
    ["o sistema não deixou trocar a pasta C:/m/x (EPERM), mesmo esperando uns segundos. A causa provável é o antivírus examinando os arquivos novos, ou uma janela aberta na pasta (Explorer, terminal, editor). O OpenClaw de antes ficou em C:/m/velho e volta para o lugar na próxima rodada. Feche o que estiver usando a pasta e rode o comando de novo", "the system did not allow replacing the folder C:/m/x (EPERM), even after waiting a few seconds. The likely cause is the antivirus scanning the new files, or a window open on the folder (Explorer, terminal, editor). The previous OpenClaw is in C:/m/velho and goes back in place on the next run. Close whatever is using the folder and run the command again"],
    ["não apago C:/b: a pasta já tinha outras coisas antes da instalação. Nada foi apagado. Rode node x --desinstalar, sem o --apagar-dados, e depois apague à mão o que for do brain; o banco sai com docker rm -f a e docker volume rm b", "I won't delete C:/b: the folder already had other things before the installation. Nothing was deleted. Run node x --desinstalar, without --apagar-dados, and then delete by hand whatever belongs to the brain; the database is removed with docker rm -f a and docker volume rm b"],
    ["banco: não mexi no brain_ana, porque não dá para provar que é desta instalação; se for, pare com docker stop x", "database: left brain_ana alone, because there is no proof it is from this installation; if it is, stop it with docker stop x"],
    ["frase que ninguém traduziu", "frase que ninguém traduziu"],
  ]) assert.equal(en(pt), esperado);
  assert.equal(noIdioma("pt", "requisitos: ok"), "requisitos: ok");
});

test("o idioma: o do workspace que existe; na primeira vez REVY_IDIOMA, senão inglês", (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "inst-idioma-")); t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  assert.equal(idiomaDoInstalador(raiz, {}), "en");
  assert.equal(idiomaDoInstalador(raiz, { REVY_IDIOMA: "pt" }), "pt");
  mkdirSync(join(raiz, "config")); writeFileSync(join(raiz, "config", "cliente.json"), JSON.stringify({ idioma: "pt" }));
  assert.equal(idiomaDoInstalador(raiz, { REVY_IDIOMA: "en" }), "pt");
});

test("a chave do modelo pelo terminal: pedida e confirmada em inglês", () => {
  const en = (t) => noIdioma("en", t);
  assert.equal(en("Chave de DeepSeek (direto) (não aparece na tela): "), "DeepSeek (direct) key (it won't show on the screen): ");
  assert.equal(en("chave gravada no .env (OPENCODE_API_KEY); modelo padrão: x/y; gateway e painel reiniciados"), "key saved in .env (OPENCODE_API_KEY); default model: x/y; gateway and dashboard restarted");
  assert.equal(en("sem terminal: rode `node x chave deepseek` no seu terminal; a chave é pedida sem eco"), "no terminal: run `node x chave deepseek` in your terminal; the key is asked without showing it");
});
