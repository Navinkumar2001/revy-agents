#!/usr/bin/env node
// Senha do painel por pessoa (Projects/2026-10-18-spec-contas-por-dono.md, P5). Só o hash scrypt fica
// gravado, em estado/conexoes/senhas.json (0600, fora do git); o painel confere por aqui.
//
// Uso:
//   node ops/pessoas/senha.mjs definir <pessoa>    pede a senha duas vezes, sem eco
//   node ops/pessoas/senha.mjs remover <pessoa>
//   node ops/pessoas/senha.mjs listar              quem tem senha (nunca o hash)
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gravarAtomico } from "../comum/util.mjs";
import { lerPessoas } from "./pessoa.mjs";
import { relConexao, arquivoConexao } from "../comum/caminhos.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { lerEscondido, SAIDA_CANCELADO, SAIDA_SEM_TERMINAL } from "../comum/terminal.mjs";

export const ARQUIVO_SENHAS = relConexao("senhas");
export const MIN_SENHA = 10;
// N=2^15 com r=8 gasta 32 MB e uns 100 ms por conferência: caro para quem tenta adivinhar, imperceptível no login.
const N = 32768, R = 8, P = 1, TAMANHO = 32, MEMORIA = 64 * 1024 * 1024;

export function hashDaSenha(senha) {
  const sal = randomBytes(16);
  const hash = scryptSync(String(senha).normalize("NFC"), sal, TAMANHO, { N, r: R, p: P, maxmem: MEMORIA });
  return `scrypt$${N}$${R}$${P}$${sal.toString("base64url")}$${hash.toString("base64url")}`;
}

// Registro fora do formato nunca confere. A comparação é em tempo constante.
export function conferirSenha(senha, registro) {
  const partes = String(registro ?? "").split("$");
  if (partes.length !== 6 || partes[0] !== "scrypt") return false;
  const [n, r, p] = partes.slice(1, 4).map(Number), sal = Buffer.from(partes[4], "base64url"), esperado = Buffer.from(partes[5], "base64url");
  if (![n, r, p].every(Number.isInteger) || n > 1 << 20 || r > 32 || p > 4 || !sal.length || esperado.length !== TAMANHO) return false;
  try {
    return timingSafeEqual(scryptSync(String(senha ?? "").normalize("NFC"), sal, TAMANHO, { N: n, r, p, maxmem: MEMORIA }), esperado);
  } catch { return false; }
}

// { pessoa: registro }. Sem arquivo, vazio; arquivo estragado lança, para o painel não abrir sem senha.
export function lerSenhas(raiz) {
  const arquivo = arquivoConexao(raiz, "senhas");
  if (!existsSync(arquivo)) return {};
  let dados;
  try { dados = JSON.parse(readFileSync(arquivo, "utf8")); } catch { throw new Error(`${ARQUIVO_SENHAS} corrompido`); }
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) throw new Error(`${ARQUIVO_SENHAS} corrompido`);
  return dados;
}

function gravar(raiz, senhas) {
  const arquivo = arquivoConexao(raiz, "senhas");
  mkdirSync(dirname(arquivo), { recursive: true });
  gravarAtomico(arquivo, JSON.stringify(senhas, null, 2) + "\n");
  try { chmodSync(arquivo, 0o600); } catch { /* Windows: a pasta ops/conexoes já fica fora do git */ }
}

// Só perfil marcado como dono em config/pessoas.json entra no painel (decisão P5).
export function definirSenha(raiz, pessoa, senha) {
  if (lerPessoas(raiz)[pessoa]?.dono !== true) throw new Error(`${pessoa} não é dono em config/pessoas.json`);
  if (typeof senha !== "string" || [...senha].length < MIN_SENHA) throw new Error(`a senha precisa de pelo menos ${MIN_SENHA} caracteres`);
  gravar(raiz, { ...lerSenhas(raiz), [pessoa]: hashDaSenha(senha) });
}

export function removerSenha(raiz, pessoa) {
  const senhas = lerSenhas(raiz);
  if (!Object.hasOwn(senhas, pessoa)) throw new Error(`${pessoa} não tem senha`);
  delete senhas[pessoa];
  gravar(raiz, senhas);
}

// A pessoa que a senha abre, ou null. Quem deixou de ser dono não entra, mesmo com senha gravada.
export function quemEntra(raiz, usuario, senha) {
  const pessoa = String(usuario ?? "").trim().toLowerCase();
  const senhas = lerSenhas(raiz);
  if (!/^[a-z][a-z0-9-]*$/.test(pessoa) || !Object.hasOwn(senhas, pessoa)) { conferirSenha(senha, hashFalso); return null; }
  if (!conferirSenha(senha, senhas[pessoa])) return null;
  return lerPessoas(raiz)[pessoa]?.dono === true ? pessoa : null;
}
// Usuário inexistente gasta o mesmo tempo que um existente: a resposta não diz quem tem conta.
const hashFalso = hashDaSenha(randomBytes(12).toString("hex"));

// Quem entrou com a senha antiga deixa de receber os avisos do painel (push), como na troca pelo painel. Sem banco, a troca vale do
// mesmo jeito, e o aviso diz o que ficou para trás. Import na hora: o instalador lê este arquivo antes de o node_modules existir.
export async function esquecerAparelhos(raiz, pessoa, { avisar = console.error, abrirBanco } = {}) {
  let banco;
  try {
    const { abrir, urlDoBanco } = await import("../comum/banco.mjs");
    const url = urlDoBanco({ raiz });
    if (!url && !abrirBanco) return; // instalação sem banco não tem aviso no aparelho
    banco = abrirBanco ? await abrirBanco() : abrir(url);
    await banco.consultar("delete from push_inscricoes where pessoa = $1", [pessoa]);
  } catch {
    avisar(`O banco não respondeu: os aparelhos que já recebem avisos de ${pessoa} continuam recebendo. Troque a senha de novo com o banco no ar.`);
  } finally { await banco?.fechar().catch(() => {}); }
}

// Pede a senha duas vezes; só grava se as duas forem iguais.
export async function pedirSenhaNova(raiz, pessoa, { ler = lerEscondido, ...aparelhos } = {}) {
  const senha = await ler(`Senha nova de ${pessoa} (mínimo ${MIN_SENHA} caracteres): `);
  if ((await ler("De novo: ")) !== senha) throw new Error("as duas não batem; nada mudou");
  const troca = Object.hasOwn(lerSenhas(raiz), pessoa);
  definirSenha(raiz, pessoa, senha);
  if (troca) await esquecerAparelhos(raiz, pessoa, aparelhos);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const raiz = raizDoWorkspace();
  const [comando, pessoa] = process.argv.slice(2);
  try {
    if (comando === "definir" && pessoa) {
      if (lerPessoas(raiz)[pessoa]?.dono !== true) throw new Error(`${pessoa} não é dono em config/pessoas.json`);
      await pedirSenhaNova(raiz, pessoa);
      console.log(`senha de ${pessoa} gravada em ${ARQUIVO_SENHAS}. Vale no próximo login, sem reiniciar o painel.`);
    } else if (comando === "remover" && pessoa) {
      removerSenha(raiz, pessoa);
      await esquecerAparelhos(raiz, pessoa);
      console.log(`senha de ${pessoa} removida`);
    } else if (comando === "listar") {
      for (const p of Object.keys(lerSenhas(raiz))) console.log(p);
    } else {
      console.error("uso: senha.mjs definir <pessoa> | remover <pessoa> | listar");
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = err.codigo === "SEM_TERMINAL" ? SAIDA_SEM_TERMINAL : err.codigo === "CANCELADO" ? SAIDA_CANCELADO : 1;
  }
}
