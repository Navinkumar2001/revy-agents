// O idioma de cada pedido e a tradução do que o servidor escreve: o HTML das páginas e as mensagens das respostas.
// Ordem: a escolha da pessoa (config/perfis/), o cookie (vale na tela de entrar, antes de saber quem é), o idioma da
// instalação (config/cliente.json > idioma) e, sem nada, português.
import textosEn from '../publico/idiomas/en.mjs';
import { IDIOMAS, LOCALES, trocarTextosDoHtml } from '../publico/idioma.mjs';

export const COOKIE_IDIOMA = 'painel_idioma';
const TEXTOS = { en: textosEn };
export const idiomaValido = (v) => typeof v === 'string' && Object.hasOwn(IDIOMAS, v);

export function idiomaDoPedido({ cookie = '', pessoa = null, instalacao = null } = {}) {
  const doCookie = new RegExp(`(?:^|;\\s*)${COOKIE_IDIOMA}=([a-z]{2})(?:;|$)`).exec(cookie ?? '')?.[1];
  return [pessoa, doCookie, instalacao].find(idiomaValido) ?? 'pt';
}
export const cookieDoIdioma = (idioma, seguro) => `${COOKIE_IDIOMA}=${idioma}; SameSite=Lax; Path=/; Max-Age=31536000${seguro ? '; Secure' : ''}`;

// As chaves com {0} viram padrão, para achar a frase que já chegou com o valor dentro ("A conta x não existe.").
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const padroes = Object.fromEntries(Object.entries(TEXTOS).map(([idioma, textos]) => [idioma, Object.keys(textos).filter((c) => /\{\d+\}/.test(c) && /\p{L}{3}/u.test(c.replace(/\{\d+\}/g, '')))
  .sort((a, b) => b.length - a.length)
  .map((chave) => ({ chave, ordem: [...chave.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])), regex: new RegExp(`^${chave.split(/\{\d+\}/).map(escapar).join('([\\s\\S]+?)')}$`) }))]));

export function traduzirFrase(idioma, frase) {
  const textos = TEXTOS[idioma];
  if (!textos || typeof frase !== 'string') return frase;
  if (Object.hasOwn(textos, frase)) return textos[frase];
  for (const p of padroes[idioma]) {
    const m = p.regex.exec(frase);
    if (m) return textos[p.chave].replace(/\{(\d+)\}/g, (tudo, i) => m[p.ordem.indexOf(Number(i)) + 1] ?? tudo);
  }
  return frase;
}

export function traduzirHtml(idioma, html) {
  if (!TEXTOS[idioma]) return html;
  return trocarTextosDoHtml(html, (s) => traduzirFrase(idioma, s)).replace('<html lang="pt-BR"', `<html lang="${LOCALES[idioma]}"`);
}
