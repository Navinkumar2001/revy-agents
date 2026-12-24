#!/usr/bin/env node
// O que a imagem da Revy roda (Dockerfile, compose.yml; guia: docs/docker.md). Prepara o workspace com as funções do
// instalador e mantém os serviços de pé com o supervisor do app de desktop: no container não há systemd.
//
//   revy subir                                  o CMD da imagem: prepara o que falta, migra o banco e liga os serviços. Sem
//                                               comando nenhum mostra o uso: `exec revy revy` subiria tudo uma segunda vez
//   revy entrar [--codigo]                      abre o painel sem senha, ou dá outro código para criar a conta (entrar.mjs)
//   revy senha                                  troca a senha do painel, no terminal
//   revy backup                                 faz um backup agora, em /backups (sozinho, um por dia)
//   revy chave                                  mostra a chave que abre os backups
//   revy registro <serviço>                     o fim do registro de um serviço (gateway, painel, timer...)
//   revy terminal <ligar | desligar>            o shell dos agentes neste container; vale depois de reiniciar
//   revy restaurar <arquivo.gbb> [--substituir] põe um backup de /backups no lugar; com a Revy parada
//   revy segredos                               o serviço `preparar` do compose: cria a senha do banco, uma vez
//
// Subir de novo completa o que falta e não regenera nada. REVY_DONO e REVY_SENHA só valem na primeira vez.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { criarSupervisor, SERVICOS_DO_APP } from "../../desktop/local/supervisor.mjs";
import { abrir, migrar, saude } from "../comum/banco.mjs";
import { arquivoConexao } from "../comum/caminhos.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { diaDe } from "../comum/erros.mjs";
import { definirVariavel, lerVariaveis } from "../comum/env-arquivo.mjs";
import { ambienteComRaizes, raizDoMotor, raizDoWorkspace } from "../comum/raizes.mjs";
import { lerEscondido } from "../comum/terminal.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { acessoDaUrl, configDoBackup, faltaBackupDeHoje, listarBackups, NOME_DUMP, restaurarBackup, rodadaDoBackup } from "../operacao/backup.mjs";
import { ateDarCerto, dormirDeVerdade } from "../operacao/instalar-comum.mjs";
import { rodarNpm } from "../operacao/instalar-runtime.mjs";
import { copiarModelo, donoDaInstalacao, garantirGit, identidadeDoGit, MODELO_WORKSPACE, prepararEnv, primeiroCommit, registrarDono } from "../operacao/instalar-workspace.mjs";
import { PEDIDO_DE_REINICIO, PEDIDOS_DO_APP } from "../operacao/servico.mjs";
import { donoDe, lerPessoas } from "../pessoas/pessoa.mjs";
import { semConta, usuarioDaPessoa } from "../pessoas/conta.mjs";
import { definirSenha, lerSenhas, MIN_SENHA, pedirSenhaNova } from "../pessoas/senha.mjs";
import { CODIGO_MS, COMANDO, enderecoDoBilhete, enderecoDoCodigo, hashDaProva, limparDominio, normalizarCodigo, novoBilhete, novoCodigo } from "./entrar.mjs";
import { configDoGoogle } from "../../site/servidor/google-login.mjs";
import { noIdioma } from "./idioma.mjs";
import { abrirGrupo, matarGrupo } from "./processos.mjs";

const SEGREDOS = "/segredos", BACKUPS = "/backups";
const PORTA_DO_PAINEL = 8787, PORTA_DOS_APPS = 8788; // dentro do container; as de fora são a REVY_PORTA e a REVY_PORTA_APPS do compose
const HORA_MS = 3_600_000;
const temWorkspace = (ws) => existsSync(join(ws, "config", "cliente.json"));

// ---- preparar ----

// 0644: o Postgres lê este arquivo como outro usuário. O volume só é montado nos containers da Revy.
export function criarSegredos(pasta = SEGREDOS) {
  const arquivo = join(pasta, "banco");
  if (existsSync(arquivo)) return;
  writeFileSync(arquivo, randomBytes(24).toString("hex"), { mode: 0o644, flag: "wx" });
  chmodSync(arquivo, 0o644);
}

const lerSenhaDoBanco = () => readFileSync(join(SEGREDOS, "banco"), "utf8").trim();

// O idioma da instalação: o que já está gravado, senão REVY_IDIOMA, senão o do modelo do workspace.
export function idiomaDaInstalacao(ws, env = process.env) {
  if (temWorkspace(ws)) return lerCliente(ws).idioma;
  const pedido = env.REVY_IDIOMA?.trim();
  return ["pt", "en"].includes(pedido) ? pedido : lerCliente(MODELO_WORKSPACE).idioma;
}

// O shell do dono nasce ligado (o que ele alcança: docs/docker.md) e só aqui, na criação: `revy terminal desligar` fica.
function criarCliente(ws, env) {
  const idioma = idiomaDaInstalacao(ws, env);
  const modelo = JSON.parse(readFileSync(join(MODELO_WORKSPACE, "config", "cliente.json"), "utf8"));
  mkdirSync(join(ws, "config"), { recursive: true });
  gravarAtomico(join(ws, "config", "cliente.json"), JSON.stringify({ ...modelo, idioma, terminal: true, ocultar: ["whatsapp"] }, null, 2) + "\n");
}

export function mudarTerminal(ws, pedido) {
  if (!["ligar", "desligar"].includes(pedido)) throw new Error("uso: revy terminal <ligar | desligar>");
  const arquivo = join(ws, "config", "cliente.json"), cliente = JSON.parse(readFileSync(arquivo, "utf8"));
  gravarAtomico(arquivo, JSON.stringify({ ...cliente, terminal: pedido === "ligar" }, null, 2) + "\n");
  return `terminal ${pedido === "ligar" ? "ligado" : "desligado"}; vale depois de: docker compose restart revy`;
}

// REVY_NAVEGADOR=0 desliga a tela virtual e o Chromium dela, para máquina com pouca memória.
const comNavegador = (env) => env.REVY_NAVEGADOR !== "0";

// O item Tela do painel acompanha o navegador; o resto do que a pessoa escondeu fica.
function mostrarTela(ws, sim) {
  const arquivo = join(ws, "config", "cliente.json"), cliente = JSON.parse(readFileSync(arquivo, "utf8"));
  const atual = cliente.ocultar ?? [];
  if (atual.includes("tela") !== sim) return;
  gravarAtomico(arquivo, JSON.stringify({ ...cliente, ocultar: sim ? atual.filter((x) => x !== "tela") : ["tela", ...atual] }, null, 2) + "\n");
}

// A dona da demo é a da história (modelos/demo). `nome` vai nos commits e vira o usuário do painel.
function quemEhODono(env, idioma) {
  if (env.REVY_DEMO === "1") return { nome: "Marina Duarte", dono: "marina", email: "marina@exemplo.com.br" };
  const nome = env.REVY_DONO?.trim() || (idioma === "en" ? "owner" : "dono"), dono = donoDaInstalacao({ dono: nome });
  return { nome, dono, email: env.REVY_EMAIL?.trim() || `${dono}@revy.local` };
}

const NOME_DE_DOMINIO = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

// { dominio, servico }: o endereço na internet e quem o atende aqui dentro, "tunel" (Cloudflare) ou "dominio" (o Caddy, com
// compose.dominio.yml). Domínio sem nenhum dos dois é de quem tem o próprio proxy na máquina.
export function enderecoPublico(env = process.env) {
  const dominio = limparDominio(env.REVY_DOMINIO);
  const tunel = Boolean(env.TUNNEL_TOKEN?.trim()), caddy = env.REVY_CADDY === "1";
  if (dominio && !NOME_DE_DOMINIO.test(dominio)) throw new Error("REVY_DOMINIO é só o nome, sem porta nem caminho, como painel.exemplo.com.br. Mude no .env e suba de novo.");
  if ((tunel || caddy) && !dominio) throw new Error("falta o REVY_DOMINIO, o endereço do painel na internet, como painel.exemplo.com.br. Ponha no .env e suba de novo.");
  if (tunel && caddy) throw new Error("TUNNEL_TOKEN e compose.dominio.yml ao mesmo tempo: escolha um dos dois. Com os dois, daria para entrar por fora da proteção do túnel.");
  return { dominio: dominio || null, servico: tunel ? "tunel" : caddy ? "dominio" : null };
}

// O nome próprio dos apps que o Desenvolvedor faz: o código deles nunca roda no endereço do painel. Vale o REVY_DOMINIO_APPS; com o
// Caddy daqui e sem ele, app.<domínio>, só quando esse nome já chega a esta máquina (o sslip.io chega sempre; num domínio da pessoa,
// quando responde o mesmo IP do painel): um nome sem DNS faria o Caddy pedir certificado à toa. null: o botão diz o que falta.
export async function dominioDosApps(env = process.env, { resolver = (nome) => lookup(nome, { all: true }), prazoMs = 5_000 } = {}) {
  const { dominio, servico } = enderecoPublico(env), pedido = limparDominio(env.REVY_DOMINIO_APPS);
  if (pedido) {
    if (!NOME_DE_DOMINIO.test(pedido)) throw new Error("REVY_DOMINIO_APPS é só o nome, sem porta nem caminho, como app.painel.exemplo.com.br. Mude no .env e suba de novo.");
    if (pedido === dominio) throw new Error("REVY_DOMINIO_APPS precisa ser outro endereço, diferente do REVY_DOMINIO. Mude no .env e suba de novo.");
    return pedido;
  }
  if (servico !== "dominio") return null;
  const nome = `app.${dominio}`;
  if (dominio.endsWith(".sslip.io")) return nome;
  const ips = async (n) => (await resolver(n)).map((x) => x.address);
  let relogio;
  const prazo = new Promise((_, nao) => { relogio = setTimeout(() => nao(new Error("sem resposta do DNS")), prazoMs); });
  try {
    const [painel, apps] = await Promise.race([Promise.all([ips(dominio), ips(nome)]), prazo]);
    return apps.length && apps.every((ip) => painel.includes(ip)) ? nome : null;
  } catch { return null; } finally { clearTimeout(relogio); }
}

// Sem REVY_SENHA a instalação nasce sem senha nenhuma (primeiraEntrada). Devolve o dono.
export async function prepararWorkspace(ws, { env = process.env, senhaDoBanco, resolver }) {
  const { dominio } = enderecoPublico(env), dosApps = await dominioDosApps(env, { resolver });
  const existente = temWorkspace(ws) ? donoDe(lerPessoas(ws)) : null;
  const faltaSenha = !existente || !Object.hasOwn(lerSenhas(ws), existente);
  const escolhida = env.REVY_SENHA || "";
  // Antes de criar qualquer coisa: senão a segunda tentativa acharia uma instalação pela metade.
  if (faltaSenha && escolhida && escolhida.length < MIN_SENHA) throw new Error(`REVY_SENHA precisa de pelo menos ${MIN_SENHA} caracteres. Mude no .env e suba de novo.`);

  const quem = quemEhODono(env, idiomaDaInstalacao(ws, env));
  if (!temWorkspace(ws)) criarCliente(ws, env);
  mostrarTela(ws, comNavegador(env));
  copiarModelo(ws);
  garantirGit(ws);
  const identidade = join(ws, "config", "identidade-git.json");
  if (!existsSync(identidade)) gravarAtomico(identidade, JSON.stringify({ padrao: { nome: quem.nome, email: quem.email }, repos: {} }, null, 2) + "\n");
  const dono = registrarDono(ws, existente ?? quem.dono);

  // A senha do banco vem do volume de segredos, e não do .env: um backup restaurado traz a da outra máquina.
  definirVariavel(ws, "BRAIN_DB_SENHA", senhaDoBanco);
  definirVariavel(ws, "BRAIN_DB_URL", `postgres://brain:${senhaDoBanco}@banco:5432/brain`);
  definirVariavel(ws, "BRAIN_DB_PORTA", "5432");
  definirVariavel(ws, "PAINEL_PORT", String(PORTA_DO_PAINEL));
  definirVariavel(ws, "PAINEL_DOMINIO", dominio);
  definirVariavel(ws, "PAINEL_APPS_PORT", String(PORTA_DOS_APPS));
  definirVariavel(ws, "PAINEL_APPS_DOMINIO", dosApps);
  definirVariavel(ws, "BRAIN_NAVEGADOR", comNavegador(env) ? "servico" : null);
  definirVariavel(ws, "BACKUP_DESTINO", BACKUPS);
  if (!lerVariaveis(ws).BACKUP_CHAVE) definirVariavel(ws, "BACKUP_CHAVE", randomBytes(32).toString("base64"));
  await prepararEnv(ws, { livre: async () => true });
  primeiroCommit(ws, { identidade: await identidadeDoGit(ws, { terminal: false }) });

  if (faltaSenha && escolhida) definirSenha(ws, dono, escolhida);
  return dono;
}

// Como a pessoa entra depois desta subida: a linha do registro e, só para o painel, o hash do que ela leva. Neste computador, um
// endereço que abre o painel, enquanto ninguém entrou; com endereço na internet, o código para criar a conta.
const PRIMEIRO_BILHETE_MS = 15 * 60_000;
export function primeiraEntrada(ws, { dono, dominio = null, porta = PORTA_DO_PAINEL, agora = Date.now(), google = Boolean(configDoGoogle()) }) {
  // Conta criada com o Google: não há senha a lembrar. Com o Google desligado depois disso, entra-se pelo terminal.
  if (!semConta(ws) && !Object.hasOwn(lerSenhas(ws), dono)) return { linhas: [!google ? `para entrar: ${COMANDO}` : `para entrar, use o Continuar com Google em ${dominio ? `https://${dominio}` : `http://localhost:${porta}`}   (sem ele: ${COMANDO})`], provas: {} };
  if (!semConta(ws)) return { linhas: [`usuário: ${usuarioDaPessoa(ws, dono)}`, "senha: a que você já tem (para trocar: docker compose exec revy revy senha)"], provas: {} };
  if (dominio) {
    const codigo = novoCodigo();
    return { linhas: [`crie a sua conta: ${enderecoDoCodigo(`https://${dominio}`, codigo)}   (vale 24 horas; para outro: ${COMANDO} --codigo)`], provas: { REVY_CODIGO_INICIAL: `${hashDaProva(normalizarCodigo(codigo))}.${agora + CODIGO_MS}` } };
  }
  if (existsSync(arquivoConexao(ws, "sessoes-painel"))) return { linhas: [`para entrar: ${COMANDO}`], provas: {} };
  const bilhete = novoBilhete();
  return { linhas: [`para entrar, abra: ${enderecoDoBilhete(`http://localhost:${porta}`, bilhete)}   (vale uma vez, por 15 minutos; depois: ${COMANDO})`], provas: { REVY_BILHETE_INICIAL: `${hashDaProva(bilhete)}.${agora + PRIMEIRO_BILHETE_MS}` } };
}

// O login do gh é o do git (o do Desenvolvedor, pelo painel). Na casa, e não na imagem: o git do servidor ignora a
// configuração de sistema (ops/claude-code/git-seguro.mjs), e o backup não traz o .gitconfig.
export function ligarGitAoGithub(casa) {
  const r = spawnSync("git", ["config", "--file", join(casa, ".gitconfig"), "--replace-all", "credential.https://github.com.helper", "!gh auth git-credential", "gh auth git-credential"], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`não gravei o .gitconfig: ${r.stderr?.trim() || r.error?.code}`);
}

// O depends_on do compose espera o banco no `up`, mas não quando o Docker religa os containers sozinho.
async function abrirBanco(ws) {
  const banco = abrir(lerVariaveis(ws).BRAIN_DB_URL);
  if (await ateDarCerto(() => saude(banco), { limiteMs: 90_000, passoMs: 1_000, dormir: dormirDeVerdade })) return banco;
  await banco.fechar().catch(() => {});
  throw new Error("o banco não respondeu em 90 s: veja docker compose logs banco");
}

async function semear(ws, banco, log) {
  if (existsSync(join(ws, "config", "demo.json"))) return;
  const { semearDemo } = await import("../operacao/demo.mjs");
  // Uma instalação de verdade que alguém subiu com REVY_DEMO=1 é recusada pelo seeder: ela sobe como estava.
  try { await semearDemo(ws, { banco }); log("demo: a Duarte Contabilidade está pronta"); } catch (e) { log(`demo: ${e.message}`); }
}

// O Claude Code não vai na imagem: não é nosso para redistribuir. Baixa em segundo plano, numa versão fixa, para a casa. São uns
// 170 MB, e uma queda de rede no meio é comum (22 dez 2026, no Windows): tenta de novo sozinho, cada vez mais espaçado, até dar.
export const ESPERAS_DO_CLAUDE_MS = [10_000, 60_000, 5 * 60_000, 15 * 60_000];
export async function instalarClaude({ casa, motor, log, npm = rodarNpm, dormir = dormirDeVerdade }) {
  const versao = JSON.parse(readFileSync(join(motor, "package.json"), "utf8")).brain.claudeCode;
  const pasta = join(casa, ".local", "share", "claude-code"), pacote = join(pasta, "node_modules", "@anthropic-ai", "claude-code");
  const lerPacote = () => { try { return JSON.parse(readFileSync(join(pacote, "package.json"), "utf8")); } catch { return null; } };
  const atalho = join(casa, ".local", "bin", "claude");
  if (lerPacote()?.version === versao && existsSync(atalho)) return;
  log("Claude: baixando (só na primeira vez); o resto já funciona");
  mkdirSync(pasta, { recursive: true });
  const executar = (cmd, args, opcoes) => new Promise((ok) => {
    const p = spawn(cmd, args, { ...opcoes, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    p.stderr.on("data", (d) => { stderr = (stderr + d).slice(-4000); });
    p.on("error", (e) => ok({ status: 1, stdout: "", stderr: e.message }));
    p.on("close", (status) => ok({ status, stdout: "", stderr }));
  });
  let bin;
  for (let n = 1; ; n++) {
    const r = await npm(["install", "--prefix", pasta, "--no-fund", "--no-audit", "--save-exact", `@anthropic-ai/claude-code@${versao}`], { cwd: pasta, executar });
    bin = lerPacote()?.bin?.claude;
    if (r.status === 0 && bin) break;
    // O motivo é a primeira linha do erro que diz alguma coisa: em volta o npm põe código, pasta, comando e onde guardou o registro.
    const motivo = String(r.stderr ?? "").split("\n").map((l) => l.replace(/^npm (error|ERR!)\s*/, "").trim()).find((l) => l && !/^(code|path|command|errno|syscall|signal)\b|complete log of this run/.test(l)) ?? "sem detalhe";
    const espera = ESPERAS_DO_CLAUDE_MS[Math.min(n, ESPERAS_DO_CLAUDE_MS.length) - 1];
    log(`Claude: o download não terminou; tento de novo sozinho em ${espera < 60_000 ? `${espera / 1000} s` : `${espera / 60_000} min`}. Se continuar, confira a internet e se há 1 GB livre no disco (${motivo})`);
    await dormir(espera);
  }
  mkdirSync(dirname(atalho), { recursive: true });
  rmSync(atalho, { force: true });
  symlinkSync(join(pacote, bin), atalho);
  log("Claude: pronto; entre na sua conta em Configurações");
}

// ---- serviços ----

export const SERVICOS_DO_CONTAINER = ({ ws, servico = null, navegador = false }) => [
  ...SERVICOS_DO_APP,
  ...(navegador ? ["xvfb", "novnc", "navegador"].map((nome) => ({ nome, sempre: true })) : []),
  ...(servico ? [{ nome: servico, sempre: true }] : []),
  {
    nome: "backup", aCadaMs: HORA_MS, atrasoMs: HORA_MS / 6, limiteMs: HORA_MS,
    se: () => faltaBackupDeHoje(configDoBackup({ ...lerVariaveis(ws), BRAIN_PERFIL: lerCliente(ws).perfil ?? "" })),
  },
];

// Quem tem o token do túnel atende pelo endereço do painel: só o serviço dele o recebe, e não o shell dos agentes. O painel leva
// sempre as duas provas, ainda que vazias: assim o .env do workspace não consegue pôr outras.
export function ambienteDosServicos(base, { ws, casa, motor = raizDoMotor(), nome, provas = {} }) {
  const { REVY_SENHA: _, TUNNEL_TOKEN, ...env } = base;
  return { ...ambienteComRaizes(ws, { env, motor }), ...(nome === "tunel" && { TUNNEL_TOKEN }), ...(nome === "painel" && { REVY_BILHETE_INICIAL: "", REVY_CODIGO_INICIAL: "", ...provas }), PATH: `${join(casa, ".local", "bin")}:${base.PATH}`, BRAIN_SUPERVISOR: "docker" };
}

// O que o motor deixou em estado/servicos-pedidos (servico.mjs): <nome>.reiniciar e <nome>, para subir.
// O de reinício só sai da pasta depois de atendido, porque é assim que quem pediu sabe que acabou.
export async function atenderPedidos(ws, supervisor) {
  const pasta = join(ws, PEDIDOS_DO_APP);
  let nomes;
  try { nomes = readdirSync(pasta); } catch { return; }
  await Promise.all(nomes.map(async (pedido) => {
    const arquivo = join(pasta, pedido);
    if (pedido.endsWith(PEDIDO_DE_REINICIO)) {
      await supervisor.reiniciar(pedido.slice(0, -PEDIDO_DE_REINICIO.length));
      return rmSync(arquivo, { force: true });
    }
    rmSync(arquivo, { force: true });
    supervisor.subir(pedido);
  }));
}

function ligarServicos({ ws, casa, motor, servico, provas, log }) {
  rmSync(join(ws, PEDIDOS_DO_APP), { recursive: true, force: true }); // pedido de antes da parada não vale mais
  // Depois de uma queda o Xvfb acharia a trava antiga com um pid que hoje é de outro processo, e não subiria.
  for (const resto of ["/tmp/.X99-lock", "/tmp/.X11-unix/X99"]) rmSync(resto, { force: true });
  const supervisor = criarSupervisor({
    servicos: SERVICOS_DO_CONTAINER({ ws, servico, navegador: comNavegador(process.env) }),
    iniciar: (nome) => abrirGrupo(process.execPath, [join(motor, "ops", "operacao", "servico.mjs"), "rodar", nome, "--raiz", ws], { cwd: ws, env: ambienteDosServicos(process.env, { ws, casa, motor, nome, provas }) }),
    matar: matarGrupo,
    // As rodadas do timer sobem a cada minuto: no log ficam só as quedas e o que passou do limite.
    log: (linha) => { if (!/: subiu \(pid/.test(linha)) log(linha); },
  });
  supervisor.ligar();
  let atendendo = false;
  const relogio = setInterval(async () => {
    if (atendendo) return;
    atendendo = true;
    try { await atenderPedidos(ws, supervisor); } catch (e) { log(`pedidos: ${e.message}`); } finally { atendendo = false; }
  }, 200);
  return { desligar: async () => { clearInterval(relogio); await supervisor.desligar({ prazoMs: 25_000 }); } };
}

async function subir({ ws, casa, motor, log }) {
  const { dominio, servico } = enderecoPublico();
  const dono = await prepararWorkspace(ws, { senhaDoBanco: lerSenhaDoBanco() });
  ligarGitAoGithub(casa);
  const banco = await abrirBanco(ws);
  try {
    await migrar(banco);
    if (process.env.REVY_DEMO === "1") await semear(ws, banco, log);
  } finally { await banco.fechar().catch(() => {}); }

  const porta = process.env.REVY_PORTA || PORTA_DO_PAINEL, { linhas, provas } = primeiraEntrada(ws, { dono, dominio, porta });
  const servicos = ligarServicos({ ws, casa, motor, servico, provas, log });
  for (const sinal of ["SIGTERM", "SIGINT"]) process.once(sinal, async () => { log("parando"); await servicos.desligar(); process.exit(0); });
  instalarClaude({ casa, motor, log }).catch((e) => log(`Claude: ${e.message}`));

  const responde = async (url, serve) => { try { return await serve(await fetch(url, { signal: AbortSignal.timeout(3_000) })); } catch { return false; } };
  const esperar = (conferir, limiteMs) => ateDarCerto(conferir, { limiteMs, passoMs: 1_000, dormir: dormirDeVerdade });
  const registro = (nome) => `docker compose exec revy revy registro ${nome}`;
  if (!(await esperar(() => responde(`http://127.0.0.1:${PORTA_DO_PAINEL}/saude`, (r) => r.status === 200), 120_000))) return log(`o painel não respondeu; veja: ${registro("painel")}`);
  log(`painel: http://localhost:${porta}`);
  if (dominio) log(`na internet: https://${dominio}   (${servico ? `se não abrir em 2 minutos: ${registro(servico)}` : "sem TUNNEL_TOKEN nem compose.dominio.yml, quem o atende é um proxy seu"})`);
  linhas.forEach((linha) => log(linha));
  const gateway = lerVariaveis(ws).BRAIN_GATEWAY_PORTA;
  if (await esperar(() => responde(`http://127.0.0.1:${gateway}/readyz`, async (r) => (await r.json()).ready === true), 240_000)) log("agentes: prontos");
  else log(`os agentes não ficaram prontos; veja: ${registro("gateway")}`);
}

// ---- registro ----

// Sem caminho no comando: o Git Bash do Windows troca `/home/...` por uma pasta do computador antes de o Docker ver.
export function lerRegistro(ws, nome, { linhas = 50 } = {}) {
  const pasta = join(ws, ".git"), padrao = /^brain-servico-([a-z-]+)\.log$/;
  const nomes = existsSync(pasta) ? readdirSync(pasta).map((f) => padrao.exec(f)?.[1]).filter(Boolean).sort() : [];
  if (!nomes.includes(nome)) throw new Error(`uso: revy registro <serviço>. Com registro aqui: ${nomes.join(", ") || "nenhum"}`);
  return readFileSync(join(pasta, `brain-servico-${nome}.log`), "utf8").trimEnd().split("\n").slice(-linhas).join("\n");
}

// ---- backup e restauração ----

const carimbo = (agora) => new Date(agora).toISOString().slice(0, 19).replaceAll(":", "");

// O backup do dia nunca é coberto: o segundo do mesmo dia (outra atualização, ou um pedido à mão) vai para uma pasta com a hora.
export function destinoDoBackup(perfil, { pasta = BACKUPS, agora = Date.now() } = {}) {
  return listarBackups(pasta, perfil).some((nome) => nome.includes(diaDe(agora))) ? join(pasta, `extra-${carimbo(agora)}`) : pasta;
}

// Dos extras ficam os 5 últimos; os do dia seguem o BACKUP_MANTER. Só depois de um backup bom.
export function podarExtras({ pasta = BACKUPS, manter = 5 } = {}) {
  const extras = readdirSync(pasta).filter((n) => /^extra-\d{4}-\d{2}-\d{2}T\d{6}$/.test(n)).sort().reverse();
  for (const velho of extras.slice(manter)) rmSync(join(pasta, velho), { recursive: true, force: true });
}

async function guardar(ws, destino) {
  mkdirSync(destino, { recursive: true });
  const r = await rodadaDoBackup({ raiz: ws, ambiente: { ...process.env, ...lerVariaveis(ws), BACKUP_DESTINO: destino, BRAIN_PERFIL: lerCliente(ws).perfil ?? "" } });
  if (r.status !== "ok") throw new Error(`o backup falhou: ${r.causa}`);
  return r.arquivo;
}

const revyDePe = async () => { try { return (await fetch(`http://revy:${PORTA_DO_PAINEL}/saude`, { signal: AbortSignal.timeout(2_000) })).ok; } catch { return false; } };

// Troca `para` por `de`. O que havia sai depois: um disco cheio no meio não deixa a pessoa sem nenhum dos dois.
function trocarPasta(de, para) {
  const velha = `${para}.antes`;
  rmSync(velha, { recursive: true, force: true });
  mkdirSync(dirname(para), { recursive: true });
  if (existsSync(para)) renameSync(para, velha);
  renameSync(de, para);
  rmSync(velha, { recursive: true, force: true });
}

function restaurarBanco(url, dump) {
  const { args, env } = acessoDaUrl(url);
  // Do zero: tabela que só a versão de agora tem ficaria para trás e a migração dela falharia depois.
  for (const [cmd, extra] of [
    ["psql", ["-v", "ON_ERROR_STOP=1", "-q", "-c", "set client_min_messages = warning; drop schema public cascade; create schema public"]],
    ["pg_restore", ["--no-owner", "--single-transaction", "--exit-on-error", dump]],
  ]) {
    const r = spawnSync(cmd, [...args, ...extra], { env: { ...process.env, ...env }, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${cmd} falhou: ${String(r.stderr ?? "").trim().split("\n").pop() || r.error?.code || "sem detalhe"}`);
  }
}

export async function restaurar({ ws, casa, arquivo, pedirChave, substituir = false, dePe = revyDePe, log = console.log }) {
  if (await dePe()) throw new Error("o Revy Agents está no ar: rode antes docker compose stop revy");
  if (!existsSync(arquivo)) throw new Error(`não achei ${arquivo}`);
  const troca = temWorkspace(ws);
  if (troca && !substituir) throw new Error("já existe um Revy Agents nestes volumes. Para pôr o backup no lugar dele, rode de novo com --substituir (antes eu guardo um backup do que está aqui)");
  const chave = await pedirChave();
  if (troca) {
    // Numa pasta própria: o arquivo de hoje em /backups pode ser justamente o que está sendo restaurado.
    log(`guardei o que estava aqui em ${await guardar(ws, join(BACKUPS, `antes-de-restaurar-${carimbo(Date.now())}`))}`);
  }
  const temp = mkdtempSync(join(casa, ".restaurar-"));
  try {
    const aberto = join(temp, "backup");
    await restaurarBackup({ arquivo, pasta: aberto, chave });
    const dump = join(aberto, NOME_DUMP), workspace = join(aberto, basename(ws));
    if (!existsSync(dump) || !temWorkspace(workspace)) throw new Error("este arquivo não é um backup do Revy Agents no Docker; nada mudou");
    const banco = `postgres://brain:${lerSenhaDoBanco()}@banco:5432/brain`;
    restaurarBanco(banco, dump);
    rmSync(dump);
    const perfil = lerCliente(workspace).perfil;
    trocarPasta(workspace, ws);
    // Logins do Claude, do gh e do navegador, com o caminho relativo à casa; o que sobra na raiz é o estado do OpenClaw.
    for (const nome of [".claude", ".claude-contas", ".config", ".local"]) {
      if (!existsSync(join(aberto, nome))) continue;
      cpSync(join(aberto, nome), join(casa, nome), { recursive: true, force: true, verbatimSymlinks: true });
      rmSync(join(aberto, nome), { recursive: true, force: true });
    }
    trocarPasta(aberto, join(casa, `.openclaw${perfil ? `-${perfil}` : ""}`));
  } finally { rmSync(temp, { recursive: true, force: true }); }
  log("backup no lugar. Agora: docker compose up -d");
}

// ---- linha de comando ----

const USO = "uso: revy [subir | entrar [--codigo] | senha | backup | chave | registro <serviço> | terminal <ligar | desligar> | restaurar <arquivo.gbb> [--substituir]]";

async function principal([comando, ...resto]) {
  const casa = homedir(), ws = raizDoWorkspace(), motor = raizDoMotor(), log = (linha) => console.log(noIdioma(idiomaDaInstalacao(ws), linha));
  const exigirInstalada = () => { if (!temWorkspace(ws)) throw new Error("o Revy Agents ainda não foi instalado aqui: docker compose up -d"); };
  if (comando === "subir") return subir({ ws, casa, motor, log });
  if (comando === "segredos") return criarSegredos();
  if (comando === "senha") { exigirInstalada(); await pedirSenhaNova(ws, donoDe(lerPessoas(ws))); return log("senha trocada; vale no próximo login"); }
  if (comando === "backup") {
    exigirInstalada();
    const arquivo = await guardar(ws, destinoDoBackup(lerCliente(ws).perfil ?? ""));
    podarExtras();
    return log(`backup feito: ${arquivo}`);
  }
  if (comando === "registro") { exigirInstalada(); return console.log(lerRegistro(ws, resto[0])); }
  if (comando === "terminal") { exigirInstalada(); return log(mudarTerminal(ws, resto[0])); }
  if (comando === "chave") { exigirInstalada(); return log(lerVariaveis(ws).BACKUP_CHAVE); }
  const arquivo = resto.find((a) => !a.startsWith("--"));
  if (comando === "restaurar" && arquivo) {
    const pedirChave = async () => process.env.BACKUP_CHAVE?.trim() || (await lerEscondido(noIdioma(idiomaDaInstalacao(ws), "Chave do backup: "))).trim();
    return restaurar({ ws, casa, arquivo: resolve(BACKUPS, arquivo), pedirChave, substituir: resto.includes("--substituir"), log });
  }
  throw new Error(USO);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  principal(process.argv.slice(2)).catch((e) => { console.error(noIdioma(idiomaDaInstalacao(raizDoWorkspace()), e.message)); process.exit(1); });
}
