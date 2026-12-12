// Catálogo local da Composio (ignorado pelo git, como composio-contas.json): o que a descoberta achou por app.
// Fica num arquivo próprio, só com node:fs, node:path e caminhos.mjs, para integracoes.mjs poder lê-lo sem ciclo.
import { readFileSync } from 'node:fs';
import { gravarAtomico } from '../comum/util.mjs';
import { arquivoConexao } from '../comum/caminhos.mjs';

const arquivo = raiz => arquivoConexao(raiz, 'composio-tools');

export function lerCatalogo(raiz) {
  try { const c = JSON.parse(readFileSync(arquivo(raiz), 'utf8')); return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; } catch { return {}; }
}

export function salvarCatalogo(raiz, catalogo) {
  gravarAtomico(arquivo(raiz), JSON.stringify(catalogo, null, 2) + '\n');
  return catalogo;
}
