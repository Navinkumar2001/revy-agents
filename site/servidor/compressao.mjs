// JS, CSS, SVG e fonte do painel saem comprimidos daqui (brotli ou gzip): o en.mjs tem 148 KB e vira ~45. Atrás do
// Cloudflare a resposta já chegava comprimida ao navegador, mas do servidor até ele ia inteira; no painel sem Cloudflare
// na frente (rede local, túnel de ssh) ia inteira até o fim.
// Só o arquivo pedido com o `?v=` de agora: a versão é a chave do guardado, e cada arquivo se comprime uma vez por versão.
// A página e a /api não passam por aqui: o /api leva csrf junto de texto de fora, e comprimir os dois juntos deixa medir
// um pelo tamanho do outro (BREACH).
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const br = promisify(brotliCompress), gz = promisify(gzip);
const COMPRIME = /^(?:text\/|image\/svg\+xml|font\/ttf)/;
const MINIMO = 512;
// Qualidade 5: perto do tamanho da máxima em ~1/20 do tempo, e a primeira pessoa depois do deploy espera por ela.
const FORMAS = {
  br: (b) => br(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }),
  gzip: (b) => gz(b, { level: 6 }),
};

// A forma pedida no Accept-Encoding, ou null. `;q=0` é recusa.
export function formaAceita(cabecalho) {
  const aceita = new Set();
  for (const parte of String(cabecalho ?? '').toLowerCase().split(',')) {
    const [nome, ...resto] = parte.split(';').map((x) => x.trim());
    if (!resto.some((x) => /^q=0(?:\.0*)?$/.test(x))) aceita.add(nome);
  }
  return ['br', 'gzip'].find((f) => aceita.has(f)) ?? null;
}
export const comprimivel = (tipo) => COMPRIME.test(tipo ?? '');

export function criarCompressao() {
  const guardados = new Map(); // endereço -> { versao, br?, gzip? } (promessas): só a última versão de cada arquivo
  return async function comprimir({ endereco, versao, forma, corpo }) {
    if (!forma || !versao || corpo.length < MINIMO) return null;
    let g = guardados.get(endereco);
    if (g?.versao !== versao) { g = { versao }; guardados.set(endereco, g); }
    g[forma] ??= FORMAS[forma](Buffer.from(corpo));
    try { return await g[forma]; } catch { delete g[forma]; return null; }
  };
}
