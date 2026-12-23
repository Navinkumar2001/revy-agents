// O idioma de cada pedido e a tradução do que o servidor escreve: o HTML das páginas e as mensagens das respostas.
// Ordem: a escolha da pessoa (config/perfis/), o cookie (vale na tela de entrar, antes de saber quem é), o idioma da
// instalação (config/cliente.json > idioma) e, sem nada, português.
import textosDoPainel from '../publico/idiomas/en.mjs';
import textosDoServidor from './idioma-en.mjs';
import { horarioEmIngles } from './idioma-horario.mjs';
import { IDIOMAS, LOCALES, trocarTextosDoHtml } from '../publico/idioma.mjs';

export const COOKIE_IDIOMA = 'painel_idioma';
const TEXTOS = { en: { ...textosDoPainel, ...textosDoServidor } };
const SO_DO_SERVIDOR = { en: textosDoServidor };
export const idiomaValido = (v) => typeof v === 'string' && Object.hasOwn(IDIOMAS, v);

export function idiomaDoPedido({ cookie = '', pessoa = null, instalacao = null } = {}) {
  const doCookie = new RegExp(`(?:^|;\\s*)${COOKIE_IDIOMA}=([a-z]{2})(?:;|$)`).exec(cookie ?? '')?.[1];
  return [pessoa, doCookie, instalacao].find(idiomaValido) ?? 'pt';
}
export const cookieDoIdioma = (idioma, seguro) => `${COOKIE_IDIOMA}=${idioma}; SameSite=Lax; Path=/; Max-Age=31536000${seguro ? '; Secure' : ''}`;

// As chaves com {0} viram padrão, para achar a frase que já chegou com o valor dentro ("A conta x não existe.").
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const padroes = Object.fromEntries(Object.entries(TEXTOS).map(([idioma, textos]) => [idioma, Object.keys(textos).filter((c) => /\{\d+\}/.test(c) && (c.replace(/\{\d+\}/g, '').match(/\p{L}/gu) ?? []).length >= 6)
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

// O motivo de um card travado: a frase do painel e, dentro dela, o que faltou na etapa. A tela só o mostra, então pode vir pronto.
function traduzirMotivo(idioma, motivo) {
  const textos = TEXTOS[idioma];
  if (Object.hasOwn(textos, motivo)) return textos[motivo];
  for (const p of padroes[idioma]) {
    const m = p.regex.exec(motivo);
    if (m) return textos[p.chave].replace(/\{(\d+)\}/g, (tudo, i) => { const v = m[p.ordem.indexOf(Number(i)) + 1]; return v === undefined ? tudo : traduzirFrase(idioma, v); });
  }
  return motivo;
}

export function traduzirHtml(idioma, html) {
  if (!TEXTOS[idioma]) return html;
  return trocarTextosDoHtml(html, (s) => traduzirFrase(idioma, s)).replace('<html lang="pt-BR"', `<html lang="${LOCALES[idioma]}"`);
}

// Uma resposta da API. `erro` e `aviso` do topo são sempre do servidor. No resto, só a frase inteira que o servidor escreve
// (idioma-en.mjs): o dado da pessoa passa como está. Em conversa e card só os campos de ROTULOS: a tela lê o resto do texto
// deles para achar o passo.
const SEM_DENTRO = /^\/api\/(esteira|conversas?|agente|claude-code\/(?:mensagem|no-meio|resumir))(\/|$)/;
const ROTULOS = new Set(['aviso', 'dica', 'faz', 'indisponivel']);
// O horário de uma rotina, escrito por descreverHorario.
const HORARIOS = new Set(['quando', 'quandoTexto']);
export function traduzirResposta(idioma, caminho, valor) {
  const frases = SO_DO_SERVIDOR[idioma];
  if (!frases || !valor || typeof valor !== 'object') return valor;
  const soRotulos = SEM_DENTRO.test(caminho);
  const dentro = (v, campo) => {
    if (typeof v === 'string' && idioma === 'en' && HORARIOS.has(campo) && horarioEmIngles(v) !== v) return horarioEmIngles(v);
    if (typeof v === 'string') return (!soRotulos || ROTULOS.has(campo)) && Object.hasOwn(frases, v) ? frases[v] : v;
    if (Array.isArray(v)) return v.map((x) => dentro(x, campo));
    if (v && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'motivo' && v.estado === 'travou' && typeof x === 'string' ? traduzirMotivo(idioma, x) : dentro(x, k)]));
    return v;
  };
  const saida = dentro(valor);
  const doTopo = ['erro', 'aviso', 'motivo'].filter((c) => typeof valor[c] === 'string');
  return doTopo.length ? { ...saida, ...Object.fromEntries(doTopo.map((c) => [c, traduzirFrase(idioma, valor[c])])) } : saida;
}
