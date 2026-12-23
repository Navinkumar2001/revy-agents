// Endereço lido por inteiro, e o que a pessoa escreveu à mão no painel (regra em autonomia.mjs).

// Só ASCII, do começo ao fim do valor. Ponto unicode, acento, punycode, barra, nome em volta: não é endereço, e quem chama pede o "sim".
const EMAIL = /^[A-Za-z0-9](?:[A-Za-z0-9._%+'-]{0,62}[A-Za-z0-9_])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
export const emailInteiro = (v) => typeof v === "string" && v.length <= 254 && EMAIL.test(v) && !/(^|[@.])xn--/i.test(v) && !v.includes("..");

const MAX_CITADOS = 50;
// Mensagem maior que isto é texto trazido de outro lugar, mesmo que tenha chegado marcada como digitada.
const MAX_DIGITADO = 2000;
const PONTAS = /^[\s"'“”‘’(<[{*_`]+|[\s"'“”‘’)>\]}*_`.,;:!?]+$/g;

/**
 * Os destinos no texto que a pessoa digitou. Recebe só o que saiu do teclado dela (`digitado`, site/publico/digitado.mjs): o que foi
 * colado em bloco, anexado, encaminhado, citado ou escrito pelo modelo não chega aqui. Cada palavra vale inteira ou não vale.
 */
export function destinosCitados(digitado) {
  if (typeof digitado !== "string" || digitado.length > MAX_DIGITADO) return [];
  const achados = new Set();
  for (const bruta of digitado.split(/[\s,;]+/)) {
    const p = bruta.replace(PONTAS, "");
    if (!p) continue;
    if (emailInteiro(p)) { achados.add(p.toLowerCase()); continue; }
    const repo = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:[/?#][\x21-\x7e]*)?$/i.exec(p) ?? /^([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100})$/.exec(p);
    if (repo) { achados.add(`repo:${repo[1]}/${repo[2]}`.toLowerCase()); continue; }
    const google = /^https:\/\/(?:docs|drive)\.google\.com\/(?:u\/\d+\/)?(?:document|spreadsheets|presentation|file|drive)\/(?:u\/\d+\/)?(?:d|folders)\/([A-Za-z0-9_-]{10,200})(?:[/?#][\x21-\x7e]*)?$/.exec(p);
    if (google) { achados.add(`drive:${google[1]}`); continue; }
    const notion = /^https:\/\/(?:www\.)?notion\.so\/(?:[\x21-\x7e]*[/-])?([0-9a-f]{32})(?:[?#][\x21-\x7e]*)?$/.exec(p);
    if (notion) { achados.add(`notion:${notion[1]}`); continue; }
    if (/^#[a-z0-9][a-z0-9_-]{0,79}$/.test(p)) achados.add(`canal:${p.slice(1)}`);
  }
  return [...achados].slice(0, MAX_CITADOS);
}
