// O link da PR no GitHub, montado só do repositório e do número guardados no pedido (nunca de URL vinda de texto do
// modelo ou da PR). Repositório estrito owner/repo, número inteiro positivo; fora disso, null e o link não aparece.
const SLUG = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;

export function linkDaPR(slug, numero) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) return null;
  if (!Number.isSafeInteger(numero) || numero < 1) return null;
  return `https://github.com/${slug}/pull/${numero}`;
}
