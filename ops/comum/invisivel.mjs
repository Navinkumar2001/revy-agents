// Texto que o dono confirma na tela tem de ser o texto que vale: nada nele pode ficar escondido de quem lê.
// Controle, quebras de linha estranhas, direção do texto, não atribuídos e invisíveis de formato (tags e zero width entram aqui).
export const SUJEIRA = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu;

// O resto do que a tela não desenha: seletores de variação, preenchimentos do hangul, braille vazio, nota musical nula, surrogate solto.
const NAO_APARECE = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\u{1D159}]/gu;
// Emoji composto usa os mesmos sinais, e aparece: bandeira com tags (as três que existem), tecla, e pictogramas ligados por ZWJ.
const PICTO = "\\p{Extended_Pictographic}[\\uFE0E\\uFE0F]?\\p{Emoji_Modifier}?";
const EMOJI = new RegExp(`\\u{1F3F4}(?:\\u{E0067}\\u{E0062}(?:\\u{E0065}\\u{E006E}\\u{E0067}|\\u{E0073}\\u{E0063}\\u{E0074}|\\u{E0077}\\u{E006C}\\u{E0073}))\\u{E007F}|[0-9#*]\\uFE0F?\\u20E3|${PICTO}(?:\\u200D${PICTO})*`, "gu");

export const INVISIVEL = "Este texto tem caracteres que a tela não mostra. Escreva de novo sem eles.";

const separar = (texto, noResto) => {
  let saida = "", fim = 0;
  for (const m of texto.matchAll(EMOJI)) { saida += noResto(texto.slice(fim, m.index)) + m[0]; fim = m.index + m[0].length; }
  return saida + noResto(texto.slice(fim));
};

/** O texto sem o que a tela não mostra. Quebra de linha e tabulação ficam. */
export const soVisivel = (texto) => separar(String(texto ?? "").replace(/\r\n?/g, "\n"), (t) => t.replace(NAO_APARECE, (c) => (c === "\n" || c === "\t" ? c : "")));

export const temInvisivel = (texto) => { const t = String(texto ?? "").replace(/\r\n?/g, "\n"); return soVisivel(t) !== t; };

/** Um vão grande empurraria o resto do texto para fora da vista: duas quebras, ou um espaço, bastam. */
export const semVao = (texto) => String(texto ?? "").replace(/\r\n?/g, "\n").replace(/\n(?:[^\S\n]*\n){2,}/g, "\n\n").replace(/[^\S\n]{40,}/g, " ");

/** Texto de fora (a pergunta de uma etapa) como o dono o lê: sem o invisível e sem vão. */
export const limpo = (texto) => semVao(soVisivel(texto));
