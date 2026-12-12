// Catálogo local da Composio (ignorado pelo git, como composio-contas.json): o que a descoberta achou por app.
// Fica num arquivo próprio, só com node:fs, node:path e caminhos.mjs, para integracoes.mjs poder lê-lo sem ciclo.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { arquivoConexao } from '../comum/caminhos.mjs';

const arquivo = raiz => arquivoConexao(raiz, 'composio-tools');

export function lerCatalogo(raiz) {
  try { const c = JSON.parse(readFileSync(arquivo(raiz), 'utf8')); return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; } catch { return {}; }
}

export function salvarCatalogo(raiz, catalogo) {
  mkdirSync(dirname(arquivo(raiz)), { recursive: true });
  writeFileSync(arquivo(raiz), JSON.stringify(catalogo, null, 2) + '\n');
  return catalogo;
}
