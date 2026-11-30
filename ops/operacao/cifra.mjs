// Cifra do backup noturno: AES-256-GCM em fluxo (o .tgz da noite não cabe inteiro na memória).
// Formato do arquivo (.tgz.gbb): "GBB1" + IV de 12 bytes + texto cifrado + tag de 16 bytes no fim.
// A chave é o BACKUP_CHAVE do .env: 32 bytes em base64 (node -e "console.log(require('crypto').randomBytes(32).toString('base64'))").
// Perder a chave é perder o backup: guarde uma cópia fora da VPS (gerenciador de senhas).
//
// decifrar nunca entrega texto claro no caminho final antes da tag conferir: grava em <saída>.parcial,
// confere e só então renomeia; em qualquer falha o parcial é apagado. As mensagens de erro não trazem
// a chave nem o que veio de dentro do arquivo.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, closeSync, createReadStream, createWriteStream, openSync, readSync, renameSync, rmSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const MAGIA = Buffer.from("GBB1");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const CABECALHO = MAGIA.length + IV_BYTES;

const erro = (mensagem) => new Error(mensagem);

// Só o tamanho é conferido (base64 tolerante demais para mais que isso); o valor nunca vai para a mensagem.
export function validarChave(base64) {
  const chave = typeof base64 === "string" ? Buffer.from(base64.trim(), "base64") : Buffer.alloc(0);
  if (chave.length !== 32) throw erro("BACKUP_CHAVE inválida: precisa ser 32 bytes em base64");
  return chave;
}

export async function cifrar(entrada, saida, chaveBase64) {
  const chave = validarChave(chaveBase64);
  const iv = randomBytes(IV_BYTES);
  const cifra = createCipheriv("aes-256-gcm", chave, iv);
  async function* fluxo(origem) {
    yield MAGIA;
    yield iv;
    for await (const pedaco of origem) yield cifra.update(pedaco);
    yield cifra.final();
    yield cifra.getAuthTag();
  }
  rmSync(saida, { force: true });
  try {
    await pipeline(createReadStream(entrada), fluxo, createWriteStream(saida, { mode: 0o600 }));
    chmodSync(saida, 0o600);
  } catch (err) {
    rmSync(saida, { force: true });
    throw err;
  }
}

// Cabeçalho e tag lidos à parte: o fluxo só leva o texto cifrado do meio.
function lerPontas(arquivo) {
  const tamanho = statSync(arquivo).size;
  if (tamanho < CABECALHO + TAG_BYTES) throw erro("arquivo cifrado incompleto");
  const fd = openSync(arquivo, "r");
  try {
    const cabecalho = Buffer.alloc(CABECALHO);
    const tag = Buffer.alloc(TAG_BYTES);
    readSync(fd, cabecalho, 0, CABECALHO, 0);
    readSync(fd, tag, 0, TAG_BYTES, tamanho - TAG_BYTES);
    if (!cabecalho.subarray(0, MAGIA.length).equals(MAGIA)) throw erro("não é um backup cifrado do brain (cabeçalho inválido)");
    return { iv: cabecalho.subarray(MAGIA.length), tag, tamanho };
  } finally {
    closeSync(fd);
  }
}

export async function decifrar(entrada, saida, chaveBase64) {
  const chave = validarChave(chaveBase64);
  const parcial = saida + ".parcial";
  try {
    const { iv, tag, tamanho } = lerPontas(entrada);
    const decifra = createDecipheriv("aes-256-gcm", chave, iv);
    decifra.setAuthTag(tag);
    async function* fluxo(origem) {
      for await (const pedaco of origem) yield decifra.update(pedaco);
      yield decifra.final();
    }
    const miolo = tamanho - TAG_BYTES > CABECALHO ? createReadStream(entrada, { start: CABECALHO, end: tamanho - TAG_BYTES - 1 }) : Readable.from([]);
    rmSync(parcial, { force: true });
    await pipeline(miolo, fluxo, createWriteStream(parcial, { mode: 0o600 }));
    chmodSync(parcial, 0o600);
    renameSync(parcial, saida);
  } catch (err) {
    rmSync(parcial, { force: true });
    if (err.message.startsWith("arquivo cifrado incompleto") || err.message.startsWith("não é um backup")) throw err;
    // Só a tag que não confere é "chave errada ou arquivo corrompido"; disco cheio, arquivo sumido etc. mantêm o código.
    if (/unable to authenticate/i.test(err.message)) throw erro("não foi possível decifrar: chave errada ou arquivo corrompido");
    throw Object.assign(erro(`falha de leitura ou escrita: ${err.code ?? "sem código"}`), { code: err.code });
  }
}
