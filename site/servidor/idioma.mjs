// O idioma de cada pedido e a tradução do que o servidor escreve: o HTML das páginas e as mensagens das respostas.
// Ordem: a escolha da pessoa (config/perfis/), o cookie (vale na tela de entrar, antes de saber quem é), o idioma da
// instalação (config/cliente.json > idioma) e, sem nada, português.
import textosDoPainel from '../publico/idiomas/en.mjs';
import textosDoServidor from './idioma-en.mjs';
import { horarioEmIngles } from './idioma-horario.mjs';
import { limiteEmIngles } from '../publico/idiomas/en-agente.mjs';
import { IDIOMAS, LOCALES, diaEmIngles, trocarTextosDoHtml } from '../publico/idioma.mjs';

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

// O valor de um {0}. A conta que vem com a instalação se chama "pessoal" nos dados e tem nome próprio em cada língua, como no
// seletor; a conta que a pessoa nomeou passa como está. O dia que o servidor escreveu ("25/12, 11:15") muda de ordem.
const valorNaFrase = (textos, chave, i, v) => (v === 'pessoal' && chave.includes(`conta {${i}}`) ? textos.pessoal ?? v : diaEmIngles(v));

export function traduzirFrase(idioma, frase) {
  const textos = TEXTOS[idioma];
  if (!textos || typeof frase !== 'string') return frase;
  if (Object.hasOwn(textos, frase)) return textos[frase];
  const limite = idioma === 'en' ? limiteEmIngles(frase) : frase;
  if (limite !== frase) return limite;
  for (const p of padroes[idioma]) {
    const m = p.regex.exec(frase);
    if (m) return textos[p.chave].replace(/\{(\d+)\}/g, (tudo, i) => valorNaFrase(textos, p.chave, i, m[p.ordem.indexOf(Number(i)) + 1] ?? tudo));
  }
  return frase;
}

// O motivo de um card travado: a frase do painel e, dentro dela, o que faltou na etapa. A tela só o mostra, então pode vir pronto.
export function traduzirMotivo(idioma, motivo) {
  const textos = TEXTOS[idioma];
  if (Object.hasOwn(textos, motivo)) return textos[motivo];
  const limite = idioma === 'en' ? limiteEmIngles(motivo) : motivo;
  if (limite !== motivo) return limite;
  for (const p of padroes[idioma]) {
    const m = p.regex.exec(motivo);
    if (m) return textos[p.chave].replace(/\{(\d+)\}/g, (tudo, i) => { const v = m[p.ordem.indexOf(Number(i)) + 1]; return v === undefined ? tudo : diaEmIngles(traduzirFrase(idioma, v)); });
  }
  return motivo;
}

// O motivo do modo do card, quando é frase nossa (progresso.mjs): o do Grill é texto do agente e passa como está. O assunto que vai
// dentro ("login e senha e banco") é uma lista: cada nome é traduzido, e só depois os " e " que os juntam.
const MODO_NOSSO = ['dono', 'sensivel', 'sem-lista'];
const ASSUNTOS = ['login e senha', 'permissões', 'banco', 'uma parte sensível do projeto'];
function traduzirModo(idioma, motivo) {
  for (const chave of ['Mexe em {0}', 'Este card mexe em {0}. Ele precisa da conferência completa.']) {
    const [antes, depois] = chave.split('{0}');
    if (!motivo.startsWith(antes) || !motivo.endsWith(depois)) continue;
    const nomes = ASSUNTOS.reduce((s, a) => s.replace(a, TEXTOS[idioma][a]), motivo.slice(antes.length, motivo.length - depois.length)).replace(/ e /g, ' and ');
    return TEXTOS[idioma][chave].replace('{0}', () => nomes);
  }
  return traduzirMotivo(idioma, motivo);
}

export function traduzirHtml(idioma, html) {
  if (!TEXTOS[idioma]) return html;
  return trocarTextosDoHtml(html, (s) => traduzirFrase(idioma, s)).replace('<html lang="pt-BR"', `<html lang="${LOCALES[idioma]}"`);
}

// Uma resposta da API. `erro` e `aviso` do topo são sempre do servidor. No resto, só a frase inteira que o servidor escreve
// (idioma-en.mjs): o dado da pessoa passa como está. Em conversa e card só os campos de ROTULOS: a tela lê o resto do texto
// deles para achar o passo. Do card, também a `frase` do agora e o motivo do modo, que só a tela lê. As listas de PRONTAS são só para
// ler: o aviso do card e a falha da conversa vêm traduzidos.
const SEM_DENTRO = /^\/api\/(esteira|conversas?|agente|claude-code\/(?:mensagem|no-meio|resumir))(\/|$)/;
const ROTULOS = new Set(['aviso', 'dica', 'faz', 'indisponivel']);
const PRONTAS = { avisos: ['texto', 'motivo'], falhas: ['motivo'] };
// O horário de uma rotina, escrito por descreverHorario.
const HORARIOS = new Set(['quando', 'quandoTexto']);
// A tela Monitor só recebe frase nossa em `erro`: `motivo` é código ("modelo", "limite"), e título de conversa e nome de rotina são da pessoa.
const DO_MONITOR = /^\/api\/monitor(\/|$)/;
const soOErro = (idioma, v, campo) => (typeof v === 'string' ? (campo === 'erro' ? traduzirFrase(idioma, v) : v) : Array.isArray(v) ? v.map((x) => soOErro(idioma, x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, soOErro(idioma, x, k)])) : v);
export function traduzirResposta(idioma, caminho, valor) {
  const frases = SO_DO_SERVIDOR[idioma];
  if (!frases || !valor || typeof valor !== 'object') return valor;
  if (DO_MONITOR.test(caminho)) return soOErro(idioma, valor);
  const soRotulos = SEM_DENTRO.test(caminho), doCard = caminho.startsWith('/api/esteira/');
  const dentro = (v, campo) => {
    if (typeof v === 'string' && idioma === 'en' && HORARIOS.has(campo) && horarioEmIngles(v) !== v) return horarioEmIngles(v);
    if (campo === 'frase' && doCard && typeof v === 'string') return traduzirFrase(idioma, v);
    if (typeof v === 'string') return (!soRotulos || ROTULOS.has(campo)) && Object.hasOwn(frases, v) ? frases[v] : v;
    if (Array.isArray(v)) return v.map((x) => dentro(x, campo));
    if (v && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' && ((k === 'motivo' && v.estado === 'travou') || (soRotulos && PRONTAS[campo]?.includes(k))) ? traduzirMotivo(idioma, x) : k === 'motivo' && doCard && MODO_NOSSO.includes(v.por) ? traduzirModo(idioma, x) : dentro(x, k)]));
    return v;
  };
  const saida = dentro(valor);
  const doTopo = ['erro', 'aviso', 'motivo'].filter((c) => typeof valor[c] === 'string');
  return doTopo.length ? { ...saida, ...Object.fromEntries(doTopo.map((c) => [c, doCard ? traduzirModo(idioma, valor[c]) : traduzirFrase(idioma, valor[c])])) } : saida;
}
