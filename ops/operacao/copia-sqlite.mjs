// Cópia dos bancos SQLite em uso para o backup. O tar lê o arquivo enquanto o gateway escreve: o .sqlite sai de um instante e o
// -wal de outro, e o banco restaurado vem corrompido ou nem abre. Aqui a cópia é a do próprio SQLite, de um instante só.
import { closeSync, existsSync, mkdirSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

const CABECALHO = Buffer.from("SQLite format 3\0");
// Trava do OpenClaw, sem dado dentro: fica presa enquanto ele roda e não daria para copiar. Vai como arquivo comum.
const TRAVA = /[-.](lock|writer)\.sqlite$/;
const TENTATIVAS = 5;

function eBanco(arquivo) {
  if (TRAVA.test(arquivo)) return false;
  let fd;
  try {
    fd = openSync(arquivo, "r");
    const b = Buffer.alloc(CABECALHO.length);
    return readSync(fd, b, 0, b.length, 0) === b.length && b.equals(CABECALHO);
  } catch { return false; /* sumiu ou não abre: quem reclama é o tar */ } finally { if (fd !== undefined) closeSync(fd); }
}

// Os bancos de [base, caminho] (arquivo ou pasta): { origem, nome }, com o nome que têm dentro do tar. Não segue link.
export function bancosEm(base, caminho, pular) {
  const achados = [];
  const olhar = (nome, pasta) => {
    if (!pasta) { if (eBanco(join(base, nome))) achados.push({ origem: join(base, nome), nome }); return; }
    let itens;
    try { itens = readdirSync(join(base, nome), { withFileTypes: true }); } catch { return; }
    for (const i of itens) if (!pular(i.name) && (i.isDirectory() || i.isFile())) olhar(`${nome}/${i.name}`, i.isDirectory());
  };
  const nome = caminho.replaceAll("\\", "/");
  try { olhar(nome, statSync(join(base, caminho)).isDirectory()); } catch { /* sumiu: o tar reclama */ }
  return achados;
}

// Copia cada um para `pasta`, com o mesmo caminho do tar. Lança se algum não copiar.
export async function copiarBancos(bancos, pasta) {
  const { backup, DatabaseSync } = await import("node:sqlite");
  const copiados = [];
  for (const { origem, nome } of bancos) {
    const destino = join(pasta, nome);
    mkdirSync(dirname(destino), { recursive: true, mode: 0o700 });
    for (let n = 1; ; n++) {
      let db;
      try {
        db = new DatabaseSync(origem, { readOnly: true, timeout: 10_000 });
        // Tudo num passo só: em passos, cada escrita do gateway faria a cópia recomeçar.
        await backup(db, destino, { rate: 2 ** 31 - 1 });
        break;
      } catch (e) {
        if (!existsSync(origem)) break;
        if (n === TENTATIVAS) throw e;
        await new Promise((ok) => setTimeout(ok, 500));
      } finally { db?.close(); }
    }
    if (existsSync(destino)) copiados.push({ origem, nome });
  }
  return copiados;
}

// Linhas do --exclude-from: o banco original e os arquivos de lado dele, só naquele caminho. GNU tar prende no começo com
// --anchored (que vem antes); o bsdtar (Windows e Mac), com ^.
export const exclusoes = (bancos, gnu) => bancos.flatMap(({ nome }) => ["", "-wal", "-shm", "-journal"].map((f) => `${gnu ? "" : "^"}${nome.replace(/[\\*?[\]]/g, "\\$&")}${f}`)).join("\n") + "\n";
