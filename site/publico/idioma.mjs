// Idioma do painel. O português do código é a chave: tx('Salvar') procura "Salvar" em idiomas/en.mjs e, sem tradução, mostra
// o português. Com valores, tx`Faltam ${n} dias` procura "Faltam {0} dias". Quem decide o idioma é o servidor
// (site/servidor/idioma.mjs), que o escreve no <html lang>; aqui só se lê, para a página inteira sair num idioma só.
export const IDIOMAS = Object.freeze({ pt: 'Português', en: 'English' });
export const LOCALES = Object.freeze({ pt: 'pt-BR', en: 'en-US' });

export function traduzirCom(textos, partes, ...valores) {
  const chave = typeof partes === 'string' ? partes : partes.reduce((s, p, i) => `${s}{${i - 1}}${p}`);
  const frase = textos && Object.hasOwn(textos, chave) ? textos[chave] : chave;
  return valores.length ? frase.replace(/\{(\d+)\}/g, (m, i) => (i < valores.length ? String(valores[i]) : m)) : frase;
}

const ATRIBUTOS = /(\s(?:aria-label|aria-roledescription|title|placeholder|alt|data-dica)=")([^"]+)(")/g;
// Os trechos de texto e os atributos que a pessoa lê, um por um. Script, estilo, desenho e comentário ficam como estão.
export function trocarTextosDoHtml(html, trocar) {
  const troca = (s) => { const [, antes, meio, depois] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s); return /\p{L}/u.test(meio) ? antes + trocar(meio.replace(/\s+/g, ' ')) + depois : s; };
  return html.split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>)/g)
    .map((p) => (p.startsWith('<') ? (/^<(script|style|!)/.test(p) ? p : p.replace(ATRIBUTOS, (_, a, v, b) => a + troca(v) + b)) : troca(p))).join('');
}

export const idioma = globalThis.document?.documentElement?.lang?.startsWith('en') ? 'en' : 'pt';
export const locale = LOCALES[idioma];
const textos = idioma === 'en' ? (await import('/idiomas/en.mjs')).default : null;
export const tx = (partes, ...valores) => traduzirCom(textos, partes, ...valores);

// Para um trecho de HTML: traduz só as frases dentro dele, com os buracos no lugar ("Apagar {0}"), e depois põe os valores.
// O que entra pelos valores não é traduzido: é dado, ou já veio traduzido.
const montados = new Map();
export function txHtml(partes, ...valores) {
  const chave = typeof partes === 'string' ? partes : partes.reduce((s, p, i) => `${s}{${i - 1}}${p}`);
  let frase = chave;
  if (textos) {
    frase = montados.get(chave) ?? trocarTextosDoHtml(chave, (s) => traduzirCom(textos, s));
    montados.set(chave, frase);
  }
  return valores.length ? frase.replace(/\{(\d+)\}/g, (m, i) => (i < valores.length ? String(valores[i]) : m)) : frase;
}

// O service worker guarda páginas e dados no idioma antigo: apaga tudo antes de recarregar.
export async function recarregarNoIdioma() {
  try { for (const nome of await caches.keys()) await caches.delete(nome); } catch { /* sem service worker */ }
  location.reload();
}
