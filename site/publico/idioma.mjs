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
// Os três juntos: em fila, cada um custava uma ida e volta até o servidor, e a página inteira espera por eles.
const [textos, frasesDoAgente, pedidos] = idioma === 'en'
  ? await Promise.all([import('/idiomas/en.mjs').then((m) => m.default), import('/idiomas/en-agente.mjs'), import('/idiomas/en-pedidos.mjs')])
  : [null, null, null];
export const tx = (partes, ...valores) => traduzirCom(textos, partes, ...valores);

// O dia que o servidor escreveu em português dentro de uma frase ("25/12", "25/12, 11:15"), na ordem do inglês. Só o valor que é a
// data inteira muda: o resto é texto de alguém.
export const diaEmIngles = (v) => (typeof v === 'string' ? v.replace(/^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])(?=$|, \d{2}:\d{2}$)/, '$2/$1') : v);

// A frase que o servidor já gravou pronta (nome do passo, linha do card): a inteira, ou a que tem um valor no meio
// ("O teste achou 3 problemas."). O que não está em idiomas/en-agente.mjs passa como está: pode ser fala do agente.
// {0*} na tradução: o valor é feito de palavras do painel (`partes`), e elas também mudam de língua.
export function criarTxDado(frases, partes = {}) {
  const emPartes = (v) => Object.entries(partes).reduce((s, [pt, outro]) => s.replace(pt, () => outro), v).replaceAll(' e ', ' and ');
  const padroes = Object.keys(frases ?? {}).filter((c) => c.includes('{')).sort((a, b) => b.length - a.length)
    .map((c) => [c, new RegExp(`^${c.split(/\{\d\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([^]+?)')}$`)]);
  return (frase) => {
    if (!frases || typeof frase !== 'string') return frase;
    if (Object.hasOwn(frases, frase)) return frases[frase];
    for (const [chave, re] of padroes) { const m = re.exec(frase); if (m) return frases[chave].replace(/\{(\d)(\*?)\}/g, (_, i, junto) => (junto ? emPartes(m[Number(i) + 1]) : diaEmIngles(m[Number(i) + 1]))); }
    return frase;
  };
}
export const txDado = criarTxDado(frasesDoAgente?.default, frasesDoAgente?.partes);
// O motivo gravado no pé de uma pergunta sem resposta: o aviso de limite pode ter sido gravado em português.
export const txMotivo = (m) => frasesDoAgente?.limiteEmIngles(m) ?? m;
// Só as perguntas que o painel faz no card (e as opções delas): a do agente passa como ele a escreveu. O valor que volta na resposta
// é sempre o gravado.
export const txPergunta = criarTxDado(frasesDoAgente?.perguntas);
// A resposta com as notas do painel ("_Parado a pedido._") no idioma da tela, parágrafo por parágrafo; a fala do agente não muda.
const umaNota = criarTxDado(frasesDoAgente?.notas);
export const comNotas = (texto) => (frasesDoAgente && typeof texto === 'string' ? texto.split('\n\n').map(umaNota).join('\n\n') : texto);
// O pedido inteiro de um card: só as linhas que são marca do painel ("[A mensagem do dono…:]") mudam; a fala dele vem citada com ">".
export const comMarcas = (texto) => (frasesDoAgente && typeof texto === 'string' ? texto.split('\n').map((l) => frasesDoAgente.marcas[l] ?? l).join('\n') : texto);
// O valor de uma linha do pedido de aprovação: só a data escrita por nós muda; o resto é da pessoa.
export const txData = pedidos ? pedidos.dataDoPedido : (v) => v;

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
