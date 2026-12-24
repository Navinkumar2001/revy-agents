import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerCliente } from "../comum/cliente.mjs";
import { lerVariaveis } from "../comum/env-arquivo.mjs";
import { donoDe, lerPessoas } from "../pessoas/pessoa.mjs";
import { arquivoConexao } from "../comum/caminhos.mjs";
import { ambienteLocal } from "../comum/ambiente-local.mjs";
import { criarConta, criarContaComGoogle } from "../pessoas/conta.mjs";
import { noIdioma } from "./idioma.mjs";
import { definirSenha, lerSenhas, quemEntra } from "../pessoas/senha.mjs";
import { hashDaProva, normalizarCodigo } from "./entrar.mjs";
import { PEDIDOS_DO_APP } from "../operacao/servico.mjs";
import { idiomaDaInstalacao, ambienteDosServicos, atenderPedidos, criarSegredos, destinoDoBackup, dominioDosApps, enderecoPublico, ESPERAS_DO_CLAUDE_MS, instalarClaude, lerRegistro, ligarGitAoGithub, mudarTerminal, podarExtras, prepararWorkspace, primeiraEntrada, restaurar, SERVICOS_DO_CONTAINER } from "./entrada.mjs";

function pasta(t) {
  const base = mkdtempSync(join(tmpdir(), "docker-"));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }));
  return base;
}

test("primeira subida: workspace pronto, dono sem senha nenhuma, banco pela rede e chave de backup", async (t) => {
  const ws = join(pasta(t), "brain");
  assert.equal(await prepararWorkspace(ws, { env: { REVY_IDIOMA: "pt" }, senhaDoBanco: "abc123" }), "dono");
  assert.deepEqual(lerSenhas(ws), {});
  const env = lerVariaveis(ws), cliente = lerCliente(ws);
  assert.equal(env.BRAIN_DB_URL, "postgres://brain:abc123@banco:5432/brain");
  assert.equal(env.PAINEL_PORT, "8787");
  assert.equal(Buffer.from(env.BACKUP_CHAVE, "base64").length, 32);
  assert.equal(env.BACKUP_DESTINO, "/backups");
  assert.ok(env.OPENCLAW_GATEWAY_TOKEN);
  assert.equal(cliente.local, true);
  assert.equal(cliente.terminal, true);
  assert.deepEqual([...cliente.ocultar], ["whatsapp"]);
  assert.equal(cliente.modulos.rotinas, true, "a instalação nova tem Rotinas");
  assert.equal(cliente.modulos.telegramAgentes, true, "todo agente liga o próprio bot do Telegram");
  assert.equal(env.BRAIN_NAVEGADOR, "servico");
  assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: ws, encoding: "utf8" }), "");
});

test("o idioma: inglês sem pedido, o da REVY_IDIOMA na primeira subida, e depois o gravado", async (t) => {
  const en = join(pasta(t), "brain"), pt = join(pasta(t), "brain");
  await prepararWorkspace(en, { env: {}, senhaDoBanco: "abc123" });
  await prepararWorkspace(pt, { env: { REVY_IDIOMA: "pt" }, senhaDoBanco: "abc123" });
  assert.equal(donoDe(lerPessoas(en)), "owner", "a instalação em inglês não nasce com um usuário em português");
  assert.equal(donoDe(lerPessoas(pt)), "dono");
  assert.equal(lerCliente(en).idioma, "en");
  assert.equal(lerCliente(pt).idioma, "pt");
  assert.equal(idiomaDaInstalacao(pt, { REVY_IDIOMA: "en" }), "pt");
});

test("subir de novo não regenera nada; só a senha do banco acompanha a do volume", async (t) => {
  const ws = join(pasta(t), "brain");
  assert.equal(await prepararWorkspace(ws, { env: { REVY_DONO: "Ana Lima", REVY_EMAIL: "ana@exemplo.com.br", REVY_SENHA: "uma-senha-boa" }, senhaDoBanco: "abc123" }), "ana-lima");
  const antes = lerVariaveis(ws);
  assert.equal(await prepararWorkspace(ws, { env: { REVY_DONO: "Outro", REVY_SENHA: "outra-senha-boa" }, senhaDoBanco: "def456" }), "ana-lima");
  assert.equal(donoDe(lerPessoas(ws)), "ana-lima");
  assert.ok(quemEntra(ws, "ana-lima", "uma-senha-boa"));
  assert.ok(!quemEntra(ws, "ana-lima", "outra-senha-boa"));
  const depois = lerVariaveis(ws);
  assert.equal(depois.BRAIN_DB_URL, "postgres://brain:def456@banco:5432/brain");
  for (const nome of ["BACKUP_CHAVE", "OPENCLAW_GATEWAY_TOKEN"]) assert.equal(depois[nome], antes[nome], nome);
});

test("como se entra depois de subir: bilhete enquanto ninguém entrou, código com endereço na internet, e a senha de quem já tem", async (t) => {
  const ws = join(pasta(t), "brain"), agora = Date.parse("2026-12-24T12:00:00Z"), MIN = 60_000;
  const dono = await prepararWorkspace(ws, { env: {}, senhaDoBanco: "x" }), ver = (o) => primeiraEntrada(ws, { dono, agora, porta: "9000", ...o });
  const a = ver(), [, bilhete] = /^para entrar, abra: http:\/\/localhost:9000\/entrar\/bilhete#([\w-]{43})   \(vale uma vez, por 15 minutos; depois: docker compose exec -u root revy revy entrar\)$/.exec(a.linhas[0]);
  assert.deepEqual(a.provas, { REVY_BILHETE_INICIAL: `${hashDaProva(bilhete)}.${agora + 15 * MIN}` }); assert.equal(a.linhas.length, 1);
  assert.notDeepEqual(ver().provas, a.provas, "cada subida tem o seu");
  const b = ver({ dominio: "painel.exemplo.com" }), [, codigo] = /^crie a sua conta: https:\/\/painel\.exemplo\.com\/entrar\/criar#([0-9A-Z-]{14})   \(vale 24 horas; para outro: .* entrar --codigo\)$/.exec(b.linhas[0]);
  assert.deepEqual(b.provas, { REVY_CODIGO_INICIAL: `${hashDaProva(normalizarCodigo(codigo))}.${agora + 24 * 60 * MIN}` });
  // Alguém já entrou sem senha: nada de endereço novo no registro.
  mkdirSync(join(ws, "estado", "conexoes"), { recursive: true }); writeFileSync(arquivoConexao(ws, "sessoes-painel"), "{}");
  assert.deepEqual(ver(), { linhas: ["para entrar: docker compose exec -u root revy revy entrar"], provas: {} });
  criarConta(ws, dono, { usuario: "Ana@Exemplo.com", senha: "uma-senha-boa" });
  for (const o of [{}, { dominio: "painel.exemplo.com" }]) { const c = ver(o); assert.deepEqual(c.provas, {}); assert.equal(c.linhas[0], "usuário: ana@exemplo.com"); assert.match(c.linhas[1], /^senha: a que você já tem/); }
  writeFileSync(arquivoConexao(ws, "senhas"), "{quebrado"); assert.throws(() => ver({ dominio: "painel.exemplo.com" }), "arquivo ilegível não vira instalação sem dono");
});

test("conta criada com o Google: a linha não fala de senha, que não existe", async (t) => {
  const ws = join(pasta(t), "brain"), dono = await prepararWorkspace(ws, { env: {}, senhaDoBanco: "x" });
  criarContaComGoogle(ws, dono, { sub: "1234567890", email: "ana@exemplo.com" });
  assert.deepEqual(primeiraEntrada(ws, { dono, porta: "9000" }), { linhas: ["para entrar, use o Continuar com Google em http://localhost:9000   (sem ele: docker compose exec -u root revy revy entrar)"], provas: {} });
  assert.deepEqual(primeiraEntrada(ws, { dono, google: false }).linhas, ["para entrar: docker compose exec -u root revy revy entrar"], "com o Google desligado depois");
  const [linha] = primeiraEntrada(ws, { dono, dominio: "painel.exemplo.com" }).linhas; assert.match(linha, / em https:\/\/painel\.exemplo\.com   \(/);
  assert.match(noIdioma("en", linha), /^to sign in, use Continue with Google at https:\/\/painel\.exemplo\.com   \(without it: /);
});

test("instalação de antes, com a senha gerada: atualizar não muda como se entra", async (t) => {
  const ws = join(pasta(t), "brain"), dono = await prepararWorkspace(ws, { env: {}, senhaDoBanco: "x" });
  definirSenha(ws, dono, "gerada-na-0.3.9");
  assert.equal(await prepararWorkspace(ws, { env: {}, senhaDoBanco: "x" }), dono);
  assert.ok(quemEntra(ws, dono, "gerada-na-0.3.9")); assert.deepEqual(primeiraEntrada(ws, { dono }).provas, {});
});

test("só o painel recebe a prova, e o .env do workspace não consegue pôr outra", (t) => {
  const ws = pasta(t), provas = { REVY_BILHETE_INICIAL: "certo.1" }, env = (nome, p = provas) => ambienteDosServicos({ PATH: "/usr/bin" }, { ws, casa: "/casa", nome, provas: p });
  writeFileSync(join(ws, ".env"), "REVY_BILHETE_INICIAL=do-agente.9\nREVY_CODIGO_INICIAL=do-agente.9\nBRAIN_SUPERVISOR=desktop\n");
  for (const n of ["gateway", "timer", "backup", "navegador"]) assert.ok(!Object.keys(env(n)).some((k) => k.endsWith("_INICIAL")), n);
  const painel = ambienteLocal(ws, { ambiente: env("painel") });
  assert.deepEqual([painel.REVY_BILHETE_INICIAL, painel.REVY_CODIGO_INICIAL, painel.BRAIN_SUPERVISOR], ["certo.1", "", "docker"]);
  assert.equal(ambienteLocal(ws, { ambiente: env("painel", {}) }).REVY_BILHETE_INICIAL, "");
});

test("REVY_SENHA curta: diz o mínimo e não cria nada", async (t) => {
  const ws = join(pasta(t), "brain");
  await assert.rejects(prepararWorkspace(ws, { env: { REVY_SENHA: "curta" }, senhaDoBanco: "x" }), /REVY_SENHA.*10/);
  assert.equal(existsSync(ws), false);
});

test("na demo a dona é a da história, diga o que disser REVY_DONO", async (t) => {
  assert.equal(await prepararWorkspace(join(pasta(t), "brain"), { env: { REVY_DEMO: "1", REVY_DONO: "Ana" }, senhaDoBanco: "x" }), "marina");
});

// O erro de verdade de 22 dez 2026: o pacote grande caiu no meio, e o npm o deixou passar por ser opcional.
const CAIU = `npm error code 1
npm error path /home/revy/.local/share/claude-code/node_modules/@anthropic-ai/claude-code
npm error command failed
npm error command sh -c node -e "require('./install.cjs')"
npm error [postinstall] Native package not found in full, because the disk is full or the download was cut off. Install again.
npm error A complete log of this run can be found in: /home/revy/.npm/_logs/x-debug-0.log
`;
test("o Claude que não baixou inteiro é baixado de novo sozinho, com o motivo no registro", async (t) => {
  const casa = pasta(t), motor = pasta(t), linhas = [], esperas = [];
  writeFileSync(join(motor, "package.json"), JSON.stringify({ brain: { claudeCode: "1.2.3" } }));
  let vez = 0;
  const npm = async (args) => {
    if (++vez <= 5) return { status: 1, stderr: CAIU };
    const pacote = join(args[args.indexOf("--prefix") + 1], "node_modules", "@anthropic-ai", "claude-code");
    mkdirSync(pacote, { recursive: true });
    writeFileSync(join(pacote, "claude"), "");
    writeFileSync(join(pacote, "package.json"), JSON.stringify({ version: "1.2.3", bin: { claude: "claude" } }));
    return { status: 0, stderr: "" };
  };
  const instalar = () => instalarClaude({ casa, motor, log: (l) => linhas.push(l), npm, dormir: async (ms) => { esperas.push(ms); } });
  await instalar();
  assert.deepEqual(esperas, [...ESPERAS_DO_CLAUDE_MS, ESPERAS_DO_CLAUDE_MS.at(-1)], "espaça e não desiste");
  assert.match(linhas[1], /tento de novo sozinho em 10 s\. .*\(\[postinstall\] Native package not found in full/);
  assert.equal(linhas.at(-1), "Claude: pronto; entre na sua conta em Configurações");
  assert.ok(existsSync(join(casa, ".local", "bin", "claude")));
  await instalar();
  assert.equal(vez, 6, "já instalado: não baixa outra vez");
});

test("segredos: cria uma vez, legível para o Postgres, e não troca", (t) => {
  const p = pasta(t);
  criarSegredos(p);
  const senha = readFileSync(join(p, "banco"), "utf8");
  assert.match(senha, /^[0-9a-f]{48}$/);
  assert.equal(statSync(join(p, "banco")).mode & 0o777, 0o644);
  criarSegredos(p);
  assert.equal(readFileSync(join(p, "banco"), "utf8"), senha);
});

test("os serviços não recebem a senha do painel, e acham o Claude na casa", () => {
  const env = ambienteDosServicos({ PATH: "/usr/bin", REVY_SENHA: "segredo", REVY_PORTA: "8787" }, { ws: "/casa/brain", casa: "/casa" });
  assert.ok(!Object.values(env).includes("segredo"));
  assert.equal(env.PATH, "/casa/.local/bin:/usr/bin");
  assert.equal(env.BRAIN_SUPERVISOR, "docker");
  assert.equal(env.BRAIN_WORKSPACE, "/casa/brain");
});

test("o container roda os serviços do app e mais o backup, que confere se já tem o de hoje", () => {
  const nomes = SERVICOS_DO_CONTAINER({ ws: "/x" }).map((s) => s.nome);
  for (const n of ["painel", "gateway", "timer", "timer-lento", "vigia", "whatsapp-pessoal", "backup"]) assert.ok(nomes.includes(n), n);
});

test("endereço público: o domínio, e quem o atende", () => {
  assert.deepEqual(enderecoPublico({}), { dominio: null, servico: null });
  assert.deepEqual(enderecoPublico({ REVY_DOMINIO: " https://Painel.Exemplo.com.br/ ", TUNNEL_TOKEN: "t" }), { dominio: "painel.exemplo.com.br", servico: "tunel" });
  assert.deepEqual(enderecoPublico({ REVY_DOMINIO: "painel.exemplo.com.br", REVY_CADDY: "1" }), { dominio: "painel.exemplo.com.br", servico: "dominio" });
  // Um proxy da própria pessoa: o painel aceita o endereço, e nada mais sobe aqui.
  assert.deepEqual(enderecoPublico({ REVY_DOMINIO: "painel.exemplo.com.br", TUNNEL_TOKEN: " " }), { dominio: "painel.exemplo.com.br", servico: null });
});

test("endereço público: o que não funcionaria é recusado com o motivo", () => {
  for (const REVY_DOMINIO of ["painel", "painel.exemplo.com:8443", "painel.exemplo.com/x", "10.0.0.1", "a b.com", "x.com {"]) assert.throws(() => enderecoPublico({ REVY_DOMINIO, REVY_CADDY: "1" }), /REVY_DOMINIO.*painel\.exemplo/, REVY_DOMINIO);
  assert.throws(() => enderecoPublico({ TUNNEL_TOKEN: "t" }), /falta o REVY_DOMINIO/);
  assert.throws(() => enderecoPublico({ REVY_CADDY: "1" }), /falta o REVY_DOMINIO/);
  // Com os dois, o Caddy abriria um caminho por fora do Access do túnel.
  assert.throws(() => enderecoPublico({ REVY_DOMINIO: "x.com", REVY_CADDY: "1", TUNNEL_TOKEN: "t" }), /um dos dois/);
});

test("o domínio vai para o painel a cada subida, e sai quando a pessoa o tira", async (t) => {
  const ws = join(pasta(t), "brain"), subir = (env) => prepararWorkspace(ws, { env, senhaDoBanco: "x" });
  await assert.rejects(subir({ REVY_DOMINIO: "x" }), /REVY_DOMINIO/);
  assert.ok(!existsSync(ws), "recusa antes de criar qualquer coisa");
  await subir({ REVY_DOMINIO: "painel.exemplo.com.br", TUNNEL_TOKEN: "segredo-do-tunel" });
  assert.equal(lerVariaveis(ws).PAINEL_DOMINIO, "painel.exemplo.com.br");
  assert.ok(!readFileSync(join(ws, ".env"), "utf8").includes("segredo-do-tunel"));
  await subir({});
  assert.ok(!lerVariaveis(ws).PAINEL_DOMINIO);
});

test("o endereço dos apps: o que a pessoa escolheu, ou app.<domínio> quando ele já chega aqui", async (t) => {
  const dns = (tabela) => async (nome) => { if (!tabela[nome]) throw new Error("ENOTFOUND"); return tabela[nome].map((address) => ({ address })); };
  const caddy = { REVY_DOMINIO: "painel.exemplo.com", REVY_CADDY: "1" }, ver = (env, tabela = {}) => dominioDosApps(env, { resolver: dns(tabela), prazoMs: 200 });
  assert.equal(await ver({}), null); assert.equal(await ver({ REVY_DOMINIO: "painel.exemplo.com", TUNNEL_TOKEN: "t" }), null, "no túnel, quem aponta o nome é a pessoa");
  assert.equal(await ver({ REVY_DOMINIO: "1-2-3-4.sslip.io", REVY_CADDY: "1" }), "app.1-2-3-4.sslip.io");
  assert.equal(await ver(caddy), null, "sem o registro");
  assert.equal(await ver(caddy, { "painel.exemplo.com": ["203.0.113.7"], "app.painel.exemplo.com": ["203.0.113.7"] }), "app.painel.exemplo.com");
  assert.equal(await ver(caddy, { "painel.exemplo.com": ["203.0.113.7"], "app.painel.exemplo.com": ["198.51.100.1"] }), null, "aponta para outra máquina");
  assert.equal(await dominioDosApps(caddy, { resolver: () => new Promise(() => {}), prazoMs: 20 }), null, "um DNS mudo não segura a subida");
  assert.equal(await ver({ REVY_DOMINIO: "painel.exemplo.com", TUNNEL_TOKEN: "t", REVY_DOMINIO_APPS: " https://Painel-App.exemplo.com/ " }), "painel-app.exemplo.com");
  await assert.rejects(ver({ ...caddy, REVY_DOMINIO_APPS: "painel.exemplo.com" }), /outro endereço/); await assert.rejects(ver({ ...caddy, REVY_DOMINIO_APPS: "app:80" }), /REVY_DOMINIO_APPS é só o nome/);

  const ws = join(pasta(t), "brain"), subir = (env) => prepararWorkspace(ws, { env, senhaDoBanco: "x", resolver: dns({}) }), cru = () => readFileSync(join(ws, ".env"), "utf8");
  await subir({ REVY_DOMINIO: "1-2-3-4.sslip.io", REVY_CADDY: "1" }); assert.equal(lerVariaveis(ws).PAINEL_APPS_DOMINIO, "app.1-2-3-4.sslip.io"); assert.equal(lerVariaveis(ws).PAINEL_APPS_PORT, "8788");
  // Ausente, e não vazia: o padrão do Caddyfile só vale assim.
  await subir(caddy); assert.doesNotMatch(cru(), /PAINEL_APPS_DOMINIO/);
});

test("só o serviço do endereço público sobe, e só o túnel recebe o token dele", () => {
  const nomes = (servico) => SERVICOS_DO_CONTAINER({ ws: "/x", servico }).map((s) => s.nome);
  assert.ok(!nomes(null).some((n) => ["tunel", "dominio"].includes(n)));
  assert.ok(nomes("tunel").includes("tunel") && !nomes("tunel").includes("dominio"));
  assert.ok(nomes("dominio").includes("dominio") && !nomes("dominio").includes("tunel"));
  const env = (nome) => ambienteDosServicos({ PATH: "/usr/bin", TUNNEL_TOKEN: "t" }, { ws: "/casa/brain", casa: "/casa", nome });
  assert.equal(env("tunel").TUNNEL_TOKEN, "t");
  for (const n of ["painel", "gateway", "dominio"]) assert.ok(!("TUNNEL_TOKEN" in env(n)), n);
});

test("o git da casa usa o login do gh, uma vez só, e o que a pessoa pôs no .gitconfig fica", (t) => {
  const casa = pasta(t), arquivo = join(casa, ".gitconfig");
  writeFileSync(arquivo, "[core]\n\teditor = nano\n");
  ligarGitAoGithub(casa);
  ligarGitAoGithub(casa);
  const texto = readFileSync(arquivo, "utf8");
  assert.equal(texto.match(/gh auth git-credential/g).length, 1);
  assert.match(texto, /credential "https:\/\/github\.com"/);
  assert.match(texto, /editor = nano/);
});

test("REVY_NAVEGADOR=0 tira a tela, o Chromium e o item do painel; voltar atrás os devolve", async (t) => {
  const ws = join(pasta(t), "brain"), DA_TELA = ["xvfb", "novnc", "navegador"];
  const nomes = (navegador) => SERVICOS_DO_CONTAINER({ ws: "/x", navegador }).map((s) => s.nome);
  assert.ok(DA_TELA.every((n) => nomes(true).includes(n)));
  assert.ok(!DA_TELA.some((n) => nomes(false).includes(n)));
  await prepararWorkspace(ws, { env: { REVY_NAVEGADOR: "0" }, senhaDoBanco: "x" });
  assert.ok(lerCliente(ws).ocultar.includes("tela"));
  assert.ok(!lerVariaveis(ws).BRAIN_NAVEGADOR);
  // O que a pessoa escondeu por conta própria fica como está.
  const arquivo = join(ws, "config", "cliente.json"), c = JSON.parse(readFileSync(arquivo, "utf8"));
  writeFileSync(arquivo, JSON.stringify({ ...c, ocultar: ["tela", "telegram"] }));
  await prepararWorkspace(ws, { env: {}, senhaDoBanco: "x" });
  assert.deepEqual([...lerCliente(ws).ocultar], ["telegram"]);
  assert.equal(lerVariaveis(ws).BRAIN_NAVEGADOR, "servico");
});

test("pedidos: o de reinício só sai da pasta depois de atendido; o de subida, antes", async (t) => {
  const ws = pasta(t), p = join(ws, PEDIDOS_DO_APP), feitos = [];
  mkdirSync(p, { recursive: true });
  for (const n of ["gateway.reiniciar", "whatsapp-pessoal"]) writeFileSync(join(p, n), "");
  await atenderPedidos(ws, {
    reiniciar: async (nome) => { assert.ok(existsSync(join(p, "gateway.reiniciar"))); feitos.push(`reiniciar ${nome}`); },
    subir: (nome) => { feitos.push(`subir ${nome}`); return true; },
  });
  assert.deepEqual(feitos.sort(), ["reiniciar gateway", "subir whatsapp-pessoal"]);
  assert.deepEqual(readdirSync(p), []);
});

test("restaurar recusa antes de pedir a chave: Revy de pé, e instalação que já existe sem --substituir", async (t) => {
  const casa = pasta(t), ws = join(casa, "brain"), arquivo = join(casa, "x.gbb");
  writeFileSync(arquivo, "x");
  const base = { ws, casa, arquivo, pedirChave: () => assert.fail("pediu a chave"), log: () => {} };
  await assert.rejects(restaurar({ ...base, dePe: async () => true }), /docker compose stop revy/);
  await assert.rejects(restaurar({ ...base, arquivo: join(casa, "outro.gbb"), dePe: async () => false }), /não achei .*outro\.gbb/);
  mkdirSync(join(ws, "config"), { recursive: true });
  writeFileSync(join(ws, "config", "cliente.json"), "{}");
  await assert.rejects(restaurar({ ...base, dePe: async () => false }), /--substituir/);
});

test("o segundo backup do dia não cobre o primeiro, e dos extras ficam os 5 últimos", (t) => {
  const base = pasta(t), agora = Date.parse("2026-12-22T15:30:00Z");
  assert.equal(destinoDoBackup("revy", { pasta: base, agora }), base);
  writeFileSync(join(base, "openclaw-revy-2026-12-22.tgz.gbb"), "x");
  assert.equal(destinoDoBackup("revy", { pasta: base, agora }), join(base, "extra-2026-12-22T153000"));
  assert.equal(destinoDoBackup("revy", { pasta: base, agora: agora + 86_400_000 }), base);
  for (let h = 10; h < 17; h++) mkdirSync(join(base, `extra-2026-12-21T${h}0000`));
  mkdirSync(join(base, "antes-de-restaurar-2026-12-01T000000"));
  podarExtras({ pasta: base });
  assert.deepEqual(readdirSync(base).sort(), ["antes-de-restaurar-2026-12-01T000000", ...[12, 13, 14, 15, 16].map((h) => `extra-2026-12-21T${h}0000`), "openclaw-revy-2026-12-22.tgz.gbb"]);
});

test("registro: o fim do que o serviço escreveu; nome errado diz quais existem e não lê outro arquivo", (t) => {
  const ws = pasta(t);
  mkdirSync(join(ws, ".git"));
  writeFileSync(join(ws, ".git", "brain-servico-gateway.log"), Array.from({ length: 80 }, (_, i) => `linha ${i + 1}`).join("\n") + "\n");
  writeFileSync(join(ws, ".git", "config"), "segredo");
  const linhas = lerRegistro(ws, "gateway").split("\n");
  assert.equal(linhas.length, 50);
  assert.equal(linhas.at(-1), "linha 80");
  for (const nome of [undefined, "../config", "nada"]) assert.throws(() => lerRegistro(ws, nome), /Com registro aqui: gateway/);
});

test("terminal: desligar tira o shell e a subida seguinte não o devolve", async (t) => {
  const ws = join(pasta(t), "brain");
  await prepararWorkspace(ws, { env: {}, senhaDoBanco: "abc123" });
  const antes = lerCliente(ws);
  assert.match(mudarTerminal(ws, "desligar"), /desligado/);
  await prepararWorkspace(ws, { env: {}, senhaDoBanco: "abc123" });
  assert.deepEqual({ ...lerCliente(ws) }, { ...antes, terminal: false });
  mudarTerminal(ws, "ligar");
  assert.equal(lerCliente(ws).terminal, true);
  assert.throws(() => mudarTerminal(ws, "talvez"), /uso: revy terminal/);
});

test("revy sem comando mostra o uso e não sobe os serviços outra vez", (t) => {
  const rodar = () => execFileSync(process.execPath, [join(import.meta.dirname, "entrada.mjs")], { env: { ...process.env, BRAIN_WORKSPACE: join(pasta(t), "brain") }, encoding: "utf8", stdio: "pipe", timeout: 20_000 });
  assert.throws(rodar, (e) => e.status === 1 && /revy <?.*terminal/s.test(e.stderr));
});

test("instalação que já existe: subir a versão nova não liga módulo nenhum", async (t) => {
  const ws = join(pasta(t), "brain");
  await prepararWorkspace(ws, { env: {}, senhaDoBanco: "abc123" });
  const arquivo = join(ws, "config", "cliente.json"), antiga = { ...JSON.parse(readFileSync(arquivo, "utf8")), modulos: { pessoas: true } };
  writeFileSync(arquivo, JSON.stringify(antiga));
  await prepararWorkspace(ws, { env: {}, senhaDoBanco: "abc123" });
  assert.deepEqual(lerCliente(ws).modulos, { pessoas: true });
});
