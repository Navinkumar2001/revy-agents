// Navegador do dono: Playwright MCP no modo extensão, ligado ao Chrome já logado dele.
// Na VPS não há Chrome do dono: com BRAIN_NAVEGADOR=perfil o brain sobe o próprio Chromium, com perfil
// persistente (os logins são feitos uma vez pelo noVNC) na tela virtual :99 do serviço xvfb.
// No app de desktop (BRAIN_NAVEGADOR=local, que a config gera sozinha) o Chromium é o do app, na tela da pessoa, pelo
// porteiro de navegador-local.mjs: o mesmo que o Claude Code usa.
// No container (BRAIN_NAVEGADOR=servico, ops/docker/entrada.mjs) é o Chromium do serviço navegador, por CDP: o mesmo do
// Claude Code, para a pessoa fazer cada login uma vez só, na tela do painel.
// O token que a extensão do Chrome mostra fixa a aprovação da conexão. O dono cola pelo painel
// (fonte Navegador) e ele fica em estado/conexoes/navegador.json (0600, fora do git), chaveado
// pelo perfil: cada dono tem o próprio Chrome e o próprio token. PLAYWRIGHT_MCP_EXTENSION_TOKEN
// no .env é a reserva do primeiro dono, de antes do painel.
//
// Rodado como script é o adaptador stdio que a config do gateway aponta: lê o token de
// BRAIN_PESSOA e sobe o cli.js do pacote com ele no ambiente. Assim a config gerada não
// carrega o segredo.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { arquivoConexao, gravarConexao } from './mcp-login.mjs';
import { raizDoWorkspace, raizDoMotor } from "../comum/raizes.mjs";
import { lerCliente, pastaNavegador } from "../comum/cliente.mjs";
import { argsDoCdp, noApp, porteiroDoPerfil } from "./navegador-local.mjs";

const SLUG = /^[a-z][a-z0-9-]*$/;
export const TOKEN_NAVEGADOR = /^[A-Za-z0-9._~+/=-]{8,512}$/;
export const VARIAVEL_NAVEGADOR = 'PLAYWRIGHT_MCP_EXTENSION_TOKEN';
export const VARIAVEL_MODO = 'BRAIN_NAVEGADOR';
export const VARIAVEL_PERFIL = 'BRAIN_NAVEGADOR_PERFIL';
// Mesma tela do serviço xvfb (ops/operacao/servico.mjs).
export const TELA_NAVEGADOR = ':99';
const modoPerfil = env => env[VARIAVEL_MODO]?.trim() === 'perfil';
const modoServico = env => env[VARIAVEL_MODO]?.trim() === 'servico';
// A porta de ops/operacao/navegador-vps.mjs; no container ninguém mais a disputa.
const CDP_DO_SERVICO = 'http://127.0.0.1:9222';
const modoLocal = env => env[VARIAVEL_MODO]?.trim() === 'local';
const arquivo = raiz => arquivoConexao(raiz, 'navegador');
// A extensão mostra a linha pronta para o .env (`PLAYWRIGHT_MCP_EXTENSION_TOKEN=...`); quem cola a linha
// inteira manda o nome junto, e a extensão recusa ("Invalid token provided"). Fica só o token.
export function limparTokenNavegador(texto) {
  if (typeof texto !== 'string') return '';
  return texto.trim().replace(/^export\s+/, '').replace(/^PLAYWRIGHT_MCP_EXTENSION_TOKEN\s*=\s*/, '').replace(/^(['"])(.*)\1$/, '$2').trim();
}

function lerTokens(raiz) {
  if (!existsSync(arquivo(raiz))) return {};
  try {
    const t = JSON.parse(readFileSync(arquivo(raiz), 'utf8'))?.tokens;
    return t && typeof t === 'object' && !Array.isArray(t) ? t : {};
  } catch { return {}; }
}
const perfil = p => { if (typeof p !== 'string' || !SLUG.test(p)) throw new Error('perfil inválido'); return p; };

export function lerTokenNavegador(raiz, pessoa) {
  const t = limparTokenNavegador(lerTokens(raiz)[perfil(pessoa)]);
  return typeof t === 'string' && TOKEN_NAVEGADOR.test(t) ? t : null;
}

export function gravarTokenNavegador(raiz, pessoa, token) {
  perfil(pessoa);
  token = limparTokenNavegador(token);
  if (typeof token !== 'string' || !TOKEN_NAVEGADOR.test(token)) throw new Error('token inválido');
  gravarConexao(raiz, 'navegador', { tokens: { ...lerTokens(raiz), [pessoa]: token } });
}

// Devolve se havia token para apagar. Sem token de ninguém, o arquivo some.
export function apagarTokenNavegador(raiz, pessoa) {
  const { [perfil(pessoa)]: tinha, ...resto } = lerTokens(raiz);
  if (tinha === undefined) return false;
  if (Object.keys(resto).length) gravarConexao(raiz, 'navegador', { tokens: resto });
  else rmSync(arquivo(raiz), { force: true });
  return true;
}

// { dono: 'painel' | 'env' | 'perfil' } para cada dono com token. Dono sem token fica de fora: sem token a
// extensão pede aprovação no Chrome a cada conexão, e pelo Telegram ninguém está lá para aprovar.
// Modo perfil (BRAIN_NAVEGADOR=perfil): o navegador é do brain, sem token; vale para o primeiro dono.
// App de desktop ('local'): o primeiro dono sem extensão ligada usa o Chromium do app, sem token. O perfil da VPS não vale lá
// (não há a tela :99).
export function navegadoresConfigurados(raiz, pessoas, env = process.env) {
  const donos = Object.keys(pessoas).sort().filter(p => pessoas[p]?.dono === true);
  const app = noApp(env);
  const modo = app ? null : modoPerfil(env) ? 'perfil' : modoServico(env) ? 'servico' : null;
  if (modo) return donos.length ? { [donos[0]]: modo } : {};
  const saida = {};
  for (const p of donos) {
    if (lerTokenNavegador(raiz, p)) saida[p] = 'painel';
    else if (p === donos[0] && env[VARIAVEL_NAVEGADOR]?.trim()) saida[p] = 'env';
  }
  if (app && donos.length && !saida[donos[0]]) saida[donos[0]] = 'local';
  return saida;
}

// Pasta do perfil persistente do Chromium: guarda os logins, então nunca fica dentro do repositório.
export function perfilNavegador(raiz, env = process.env, casa = homedir()) {
  const pasta = env[VARIAVEL_PERFIL]?.trim() || pastaNavegador(lerCliente(raiz), casa);
  // O filho roda em <raiz>/privado/<dono>/arquivos: um caminho relativo cairia dentro do repositório.
  if (!isAbsolute(pasta)) throw new Error(`${VARIAVEL_PERFIL} precisa ser um caminho absoluto`);
  const r = relative(resolve(raiz), resolve(pasta));
  const fora = r === '..' || r.startsWith('..' + sep) || isAbsolute(r);
  if (!fora) throw new Error('perfil do navegador não pode ficar dentro do repositório');
  return pasta;
}

const TRAVA = join(import.meta.dirname, 'navegador-trava.mjs');

// Teto da pasta temporária: passando dele, o Playwright apaga os arquivos mais antigos.
export const TETO_RASCUNHO_NAVEGADOR = 20 * 1024 * 1024;

// `cdp` (modo local): o endereço do porteiro de navegador-local.mjs. `extras`: os argumentos que a config passou ao adaptador
// (as origens bloqueadas), no fim da linha do Playwright. A trava do painel entra em todo modo, com ou sem elas.
export function iniciarNavegador({ raiz, pessoa, env = process.env, cli = join(raizDoMotor(), 'node_modules/@playwright/mcp/cli.js'), stdio = 'inherit', temporaria = tmpdir(), cdp = null, extras = [] }) {
  const local = modoLocal(env), servico = modoServico(env);
  if (local && !cdp) throw new Error('modo local sem o endereço do porteiro');
  const proprio = local || servico || modoPerfil(env);
  // Nos modos perfil, local e serviço não há extensão para aprovar: nenhum token vai para o filho.
  const token = proprio ? null : lerTokenNavegador(raiz, pessoa) ?? env[VARIAVEL_NAVEGADOR]?.trim();
  // O OpenClaw não manda "roots" ao MCP: o Playwright resolve arquivo com nome pelo cwd. Na pasta de arquivos
  // de quem pediu, o print cai onde o painel mostra, e não na raiz do repositório (a pasta do brain).
  // O plugin brain-tetos dá nome a todo print e PDF (arquivoDoNavegador, ops/agente/passos.mjs).
  // O que sai sem nome é o snapshot de cada página (page-*.yml): vai para a pasta temporária, fora do
  // repositório e com teto, senão lota a pasta da pessoa a cada uso.
  // Caminho absoluto no resultado: o agente copia para o MEDIA: em vez de adivinhar a pasta.
  const pasta = join(raiz, 'privado', perfil(pessoa), 'arquivos');
  const rascunho = join(temporaria, 'brain-navegador', pessoa);
  // prints/ recebe o print de acompanhamento de cada ação com efeito (arquivoDoNavegador).
  for (const p of [join(pasta, 'prints'), rascunho]) mkdirSync(p, { recursive: true });
  const real = realpathSync(pasta);
  const conexao = local ? argsDoCdp(cdp) : servico ? argsDoCdp(CDP_DO_SERVICO) : proprio ? ['--browser', 'chromium', '--user-data-dir', perfilNavegador(raiz, env)] : ['--extension'];
  const args = [cli, ...conexao, '--output-dir', realpathSync(rascunho), '--output-max-size', String(TETO_RASCUNHO_NAVEGADOR), '--file-paths', 'absolute', '--init-page', TRAVA, ...extras];
  const { [VARIAVEL_NAVEGADOR]: _, ...semToken } = env;
  const ambiente = local || servico ? semToken : proprio ? { ...semToken, DISPLAY: TELA_NAVEGADOR } : { ...env, ...(token ? { [VARIAVEL_NAVEGADOR]: token } : {}) };
  return spawn(process.execPath, args, { cwd: real, stdio, env: ambiente });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const raiz = raizDoWorkspace();
  // Modo local: o porteiro fica neste processo (o servidor dele segura o processo vivo): sai junto com o Playwright.
  const cdp = modoLocal(process.env) ? (await porteiroDoPerfil({ perfil: perfilNavegador(raiz, process.env) })).url : null;
  const filho = iniciarNavegador({ raiz, pessoa: process.env.BRAIN_PESSOA ?? '', cdp, extras: process.argv.slice(2) });
  filho.on('error', () => { console.error('Navegador indisponível'); process.exitCode = 1; if (cdp) process.exit(1); });
  filho.on('exit', (codigo, sinal) => { process.exitCode = codigo ?? (sinal ? 1 : 0); if (cdp) process.exit(process.exitCode); });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => filho.kill(s));
}
