// Arquivos que o agente gera em privado/<pessoa>/arquivos/: o painel só serve nome simples, de extensão conhecida.
import { lstatSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';

export const FORMATOS = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv; charset=utf-8', html: 'application/octet-stream',
};
// Só PDF e imagem abrem na página; HTML nunca (rodaria script com a sessão do painel).
export const INLINE = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif']);

export function localizarArquivo(raiz, pessoa, nome) {
  // Só a pasta da pessoa e a subpasta prints/ (prints do navegador, ops/agente/passos.mjs).
  if (typeof nome !== 'string' || typeof pessoa !== 'string' || !/^(prints\/)?[\w][\w .()-]{0,150}\.[a-z0-9]{2,5}$/i.test(nome) || nome.includes('..')) return null;
  const formato = nome.slice(nome.lastIndexOf('.') + 1).toLowerCase();
  if (!(formato in FORMATOS)) return null;
  try {
    const pasta = realpathSync(join(raiz, 'privado', pessoa, 'arquivos'));
    const caminho = join(pasta, nome);
    const info = lstatSync(caminho);
    if (!info.isFile() || info.isSymbolicLink()) return null;
    if (!realpathSync(caminho).startsWith(pasta + sep)) return null;
    return { caminho, bytes: info.size, formato, nome };
  } catch { return null; }
}
