// Navegador do dono: Playwright MCP no modo extensão, ligado ao Chrome já logado dele.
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
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { arquivoConexao, gravarConexao } from './mcp-login.mjs';

const SLUG = /^[a-z][a-z0-9-]*$/;
export const TOKEN_NAVEGADOR = /^[A-Za-z0-9._~+/=-]{8,512}$/;
export const VARIAVEL_NAVEGADOR = 'PLAYWRIGHT_MCP_EXTENSION_TOKEN';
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

// { dono: 'painel' | 'env' } para cada dono com token. Dono sem token fica de fora: sem token a
// extensão pede aprovação no Chrome a cada conexão, e pelo WhatsApp ninguém está lá para aprovar.
export function navegadoresConfigurados(raiz, pessoas, env = process.env) {
  const donos = Object.keys(pessoas).sort().filter(p => pessoas[p]?.dono === true);
  const saida = {};
  for (const p of donos) {
    if (lerTokenNavegador(raiz, p)) saida[p] = 'painel';
    else if (p === donos[0] && env[VARIAVEL_NAVEGADOR]?.trim()) saida[p] = 'env';
  }
  return saida;
}

// Teto da pasta temporária: passando dele, o Playwright apaga os arquivos mais antigos.
export const TETO_RASCUNHO_NAVEGADOR = 20 * 1024 * 1024;

export function iniciarNavegador({ raiz, pessoa, env = process.env, cli = join(raiz, 'node_modules/@playwright/mcp/cli.js'), stdio = 'inherit', temporaria = tmpdir() }) {
  const token = lerTokenNavegador(raiz, pessoa) ?? env[VARIAVEL_NAVEGADOR]?.trim();
  // O OpenClaw não manda "roots" ao MCP: o Playwright resolve arquivo com nome pelo cwd. Na pasta de arquivos
  // de quem pediu, o print cai onde o painel mostra, e não na raiz do repositório (a pasta da empresa).
  // O plugin brain-tetos dá nome a todo print e PDF (arquivoDoNavegador, ops/agente/passos.mjs).
  // O que sai sem nome é o snapshot de cada página (page-*.yml): vai para a pasta temporária, fora do
  // repositório e com teto, senão lota a pasta da pessoa a cada uso.
  // Caminho absoluto no resultado: o agente copia para o MEDIA: em vez de adivinhar a pasta.
  const pasta = join(raiz, 'privado', perfil(pessoa), 'arquivos');
  const rascunho = join(temporaria, 'brain-navegador', pessoa);
  // prints/ recebe o print de acompanhamento de cada ação com efeito (arquivoDoNavegador).
  for (const p of [join(pasta, 'prints'), rascunho]) mkdirSync(p, { recursive: true });
  const real = realpathSync(pasta);
  const args = [cli, '--extension', '--output-dir', realpathSync(rascunho), '--output-max-size', String(TETO_RASCUNHO_NAVEGADOR), '--file-paths', 'absolute'];
  return spawn(process.execPath, args, { cwd: real, stdio, env: { ...env, ...(token ? { [VARIAVEL_NAVEGADOR]: token } : {}) } });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const raiz = resolve(process.env.BRAIN_RAIZ || resolve(import.meta.dirname, '..', '..'));
  const filho = iniciarNavegador({ raiz, pessoa: process.env.BRAIN_PESSOA ?? '' });
  filho.on('error', () => { console.error('Navegador indisponível'); process.exitCode = 1; });
  filho.on('exit', (codigo, sinal) => { process.exitCode = codigo ?? (sinal ? 1 : 0); });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => filho.kill(s));
}
