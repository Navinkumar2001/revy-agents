// Arquivos do painel com a versão no endereço. Sem isto, todo JS, CSS e fonte saía com `no-store`: a cada página o
// navegador pedia tudo de novo, e os `import` encadeados viravam várias idas e voltas em série até a VPS (234 ms cada,
// do Brasil a Helsinque, em 7 dez 2026). Agora o HTML, o JS e o CSS servidos levam `?v=<versão>` em cada endereço
// local, e o que chega com a versão atual fica guardado no navegador até a versão mudar.
// A versão sai do tamanho e da data dos arquivos: muda com qualquer deploy, sem depender de o painel reiniciar.
import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const EXTENSOES = 'm?js|css|svg|png|ttf';
// Endereço local entre aspas ou no url(...) do CSS: "/x.js", './x.mjs', url(/fonts/x.ttf). Fica de fora o que já tem
// query, endereço de outro site (//) e o service worker, que precisa do mesmo endereço sempre para não ser trocado.
const ENDERECO = new RegExp(`(["'(])((?:\\./|/)(?!/)(?!sw\\.js)[A-Za-z0-9_\\-./]+\\.(?:${EXTENSOES}))(?=["')])`, 'g');
export const GUARDAR = 'private, max-age=31536000, immutable';

function arquivosDe(pasta) {
  const saida = [];
  for (const item of readdirSync(pasta, { withFileTypes: true })) {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) saida.push(...arquivosDe(caminho));
    else if (item.isFile() && !item.name.includes('.test.')) saida.push(caminho);
  }
  return saida;
}

// `pastas`: pastas inteiras; `arquivos`: arquivos soltos (os módulos de ops/comum que o navegador também usa).
// A conta vale por `validadeMs`: um stat de cerca de cem arquivos por segundo, no máximo.
export function criarVersaoEstatica({ pastas = [], arquivos = [], agora = () => Date.now(), validadeMs = 1000 } = {}) {
  let versao = null, ate = 0;
  const calcular = () => {
    const h = createHash('sha256');
    const todos = [...pastas.flatMap((p) => arquivosDe(p)), ...arquivos].sort();
    for (const a of todos) {
      try { const s = statSync(a); h.update(`${a}\0${s.size}\0${s.mtimeMs}\n`); } catch { h.update(`${a}\0-\n`); }
    }
    return h.digest('hex').slice(0, 12);
  };
  const atual = () => {
    if (!versao || agora() >= ate) { versao = calcular(); ate = agora() + validadeMs; }
    return versao;
  };
  return {
    atual,
    // Põe `?v=` em cada endereço local do texto (HTML, JS ou CSS).
    marcar: (texto) => { const v = atual(); return String(texto).replace(ENDERECO, `$1$2?v=${v}`); },
    // O pedido veio com a versão de agora? Só então pode ficar guardado.
    daVersaoAtual: (query) => new URLSearchParams(query ?? '').get('v') === atual(),
  };
}
