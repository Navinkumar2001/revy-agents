// O plano que o dono aprova: tudo da pasta do card que uma etapa seguinte é mandada a ler. A lista é uma só. O pedido da etapa tira daqui os
// caminhos (etapas.mjs), a confirmação mostra e marca estes arquivos (confirmacoes.mjs), e a etapa sem plano aprovado não grava em anexos/
// (ops/claude-code/so-na-pasta.mjs). Arquivo novo que o Dev passe a ler entra aqui, senão ele muda depois do sim sem ninguém ver.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { soVisivel } from "../comum/invisivel.mjs";
import { gravarAtomico } from "../comum/util.mjs";

export const ARQUIVOS_DO_PLANO = { decisoes: "decisoes.md", spec: "spec.md", design: "design.html" };
/** O que o dono anexou. Só o motor grava aqui (guardarAnexos, pasta.mjs). */
export const PASTA_DOS_ANEXOS = "anexos";

/** { decisoes, spec, design }: os caminhos na pasta do card. */
export const caminhosDoPlano = (pasta) => Object.fromEntries(Object.entries(ARQUIVOS_DO_PLANO).map(([k, nome]) => [k, join(pasta, nome)]));
export function anexosDaPasta(pasta) {
  const dir = join(pasta, PASTA_DOS_ANEXOS);
  return existsSync(dir) ? readdirSync(dir).sort().map((n) => join(dir, n)) : [];
}

const ler = (arquivo) => { try { return readFileSync(arquivo, "utf8"); } catch { return null; } };
// A tela pergunta a cada poucos segundos, e um anexo pode ser grande: o conteúdo só é lido de novo quando o arquivo muda.
const vistos = new Map(); // caminho -> { de, hash }
function hashDe(arquivo, s) {
  const de = `${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`, visto = vistos.get(arquivo);
  if (visto?.de === de) return visto.hash;
  const hash = createHash("sha256").update(readFileSync(arquivo)).digest("hex");
  if (vistos.size >= 500) vistos.clear();
  vistos.set(arquivo, { de, hash });
  return hash;
}

/** O plano como está no disco: { arquivos: { decisoes, spec, design }, anexos: [{ nome, tamanho, hash }] }. Texto null: o arquivo não existe. */
export function lerPlano(pasta) {
  return {
    arquivos: Object.fromEntries(Object.entries(caminhosDoPlano(pasta)).map(([k, arquivo]) => [k, ler(arquivo)])),
    anexos: anexosDaPasta(pasta).map((arquivo) => { const s = statSync(arquivo); return { nome: basename(arquivo), tamanho: s.size, hash: s.isFile() ? hashDe(arquivo, s) : null }; }),
  };
}

/** A marca do plano inteiro (decisões, spec, tela e anexos): a tela a manda de volta no Aprovar, e o sim só vale para o que ela mostrou. */
export const versaoDoPlano = (plano) => createHash("sha256").update(JSON.stringify(plano)).digest("hex").slice(0, 32);

/** O que está escrito num HTML e ninguém vê na tela dele: os comentários, inclusive os que o navegador só trata como comentário (`<!x>`, `<?x>`). */
export function comentariosDoHtml(html) {
  return [...String(html ?? "").matchAll(/<!--([\s\S]*?)(?:--!?>|$)|<!(?!doctype\b|--)([^>]*)(?:>|$)|<\?([^>]*)(?:>|$)/gi)]
    .map((m) => soVisivel(m[1] ?? m[2] ?? m[3]).trim()).filter(Boolean);
}

/** Tira do que a etapa escreveu o que a tela não mostra: o dono aprova o que lê, e o Dev lê o mesmo. */
export function limparPlano(pasta) {
  const { decisoes, spec } = caminhosDoPlano(pasta);
  for (const arquivo of [decisoes, spec]) {
    const texto = ler(arquivo), limpo = soVisivel(texto);
    if (texto !== null && limpo !== texto) gravarAtomico(arquivo, limpo);
  }
}
