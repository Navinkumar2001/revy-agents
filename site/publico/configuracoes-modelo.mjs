// Configurações: o que o assistente e o aviso do sino sabem, sem DOM (o teste roda no node). O estado vem de
// GET /api/configuracoes (os quatro obrigatórios) e, nos opcionais, das rotas que a tela já usa (Telegram e WhatsApp).

// Os endereços dos botões "Abrir…", num lugar só para trocar fácil.
import { tx } from './idioma.mjs';
export const LINKS = Object.freeze({
  deepseek: 'https://platform.deepseek.com/api_keys',
  opencode: 'https://opencode.ai/auth',
  composio: 'https://dashboard.composio.dev',
  github: 'https://github.com/login/device',
  githubCadastro: 'https://github.com/signup',
  botfather: 'https://t.me/BotFather',
});

// [chave, nome, opcional]. O Resumo fecha a lista. O passo do OpenCode guarda a chave antiga `deepseek`: é a que o servidor,
// os avisos e os links (#deepseek) usam.
export const PASSOS = Object.freeze([
  ['claude', tx('Claude')], ['deepseek', 'OpenCode'], ['composio', tx('Composio')], ['github', 'GitHub'],
  ['telegram', tx('Telegram'), true], ['whatsapp', 'WhatsApp', true], ['fim', tx('Resumo')],
]);
export const OBRIGATORIOS = Object.freeze(['claude', 'deepseek', 'composio', 'github']);
export const OPCIONAIS = Object.freeze(['telegram', 'whatsapp']);

// Os quatro apps sugeridos depois da chave da Composio (ids do catálogo da Composio).
export const SUGESTOES = Object.freeze([
  { id: 'gmail', nome: tx('Gmail'), descricao: tx('Ler e responder e-mails') },
  { id: 'googlecalendar', nome: tx('Google Agenda'), descricao: tx('Ver e marcar compromissos') },
  { id: 'googledrive', nome: tx('Google Drive'), descricao: tx('Achar e ler arquivos') },
  { id: 'notion', nome: tx('Notion'), descricao: tx('Páginas e bases do Notion') },
]);

// O passo conta no placar? O Claude só onde o painel usa o Claude. O GitHub conta sempre: sem o `gh` aqui, o acesso do
// Desenvolvedor sai da conta, mas o dos agentes (pela Composio) continua valendo.
export function contaNoPlacar(k, cfg = {}) {
  if (k === 'claude') return cfg.claude?.disponivel !== false;
  return OBRIGATORIOS.includes(k);
}

// O GitHub são dois acessos à mesma conta: o `gh` do Desenvolvedor (push e PR) e a conta GitHub da Composio, que os
// agentes usam para ler e comentar. A Composio não aceita o token do `gh` (a conta dela nasce do OAuth dela), então cada um
// tem o seu login, os dois no mesmo passo. `cfg.github`: { gh, logado, conta, agentes: { ligado, conta } }.
//   dev: 'pronto' | 'falta' | 'fora' (sem o `gh` aqui: não conta)
//   agentes: 'pronto' | 'falta' | 'sem-composio' (a Composio ainda não está ligada)
export function partesDoGithub(cfg = {}) {
  const g = cfg.github ?? {};
  const dev = g.gh === false ? 'fora' : g.logado === true ? 'pronto' : 'falta';
  const agentes = cfg.composio?.ligada !== true ? 'sem-composio' : g.agentes?.ligado === true ? 'pronto' : 'falta';
  return { dev, agentes };
}
const githubPronto = (cfg) => { const p = partesDoGithub(cfg); return p.dev !== 'falta' && p.agentes === 'pronto'; };
// Quem é a conta: o login do `gh` ou, sem ele, o @ da conta da Composio.
export const contaDoGithub = (cfg = {}) => cfg.github?.conta || String(cfg.github?.agentes?.conta ?? '').replace(/^@/, '') || '';

// A linha de estado do GitHub, igual no Resumo, no passo e no app GitHub de Conexões.
export function estadoDoGithub(cfg = {}) {
  const { dev, agentes } = partesDoGithub(cfg), conta = contaDoGithub(cfg);
  if (githubPronto(cfg)) return conta ? tx`Conectado · ${conta}` : tx('Conectado');
  if (dev === 'pronto') return tx('Falta o acesso dos agentes');
  if (agentes === 'pronto') return tx('Falta o acesso do Desenvolvedor');
  return tx('Não conectado');
}

// Pronto? `extra`: { telegram: 'pareado' | …, whatsapp: 'ligada' | … } dos opcionais.
export function pronto(k, cfg = {}, extra = {}) {
  if (k === 'claude') return cfg.claude?.logado === true;
  if (k === 'deepseek') return Boolean(cfg.deepseek?.via);
  if (k === 'composio') return cfg.composio?.ligada === true;
  if (k === 'github') return githubPronto(cfg);
  if (k === 'telegram') return extra.telegram === 'pareado';
  if (k === 'whatsapp') return extra.whatsapp === 'ligada';
  return false;
}

// { prontos, total, falta }: `falta` é o primeiro obrigatório que conta e não está pronto (ou null).
export function placar(cfg = {}) {
  const contam = OBRIGATORIOS.filter((k) => contaNoPlacar(k, cfg));
  const feitos = contam.filter((k) => pronto(k, cfg));
  return { prontos: feitos.length, total: contam.length, falta: contam.find((k) => !pronto(k, cfg)) ?? null };
}

// "63% livre nas 5 horas" a partir do uso (0 a 1). Sem leitura: null.
// "37% usado nas 5 horas": o mesmo formato da barra lateral e do seletor.
export const usadoDe = (uso) => (Number.isFinite(uso) ? Math.max(0, Math.min(100, Math.round(uso * 100))) : null);
export const livreDe = (uso) => (Number.isFinite(uso) ? Math.max(0, Math.min(100, Math.round((1 - uso) * 100))) : null);

// A linha de estado de cada passo no Resumo.
export function estadoTxt(k, cfg = {}, extra = {}) {
  if (k === 'claude') {
    if (!contaNoPlacar('claude', cfg)) return tx('Não usado neste painel');
    const n = (cfg.claude?.contas ?? []).filter((c) => c.estado === 'logado').length;
    if (n) return `${n} ${n > 1 ? tx('contas') : tx('conta')}`;
    return pronto('claude', cfg) ? tx('Ligado') : tx('Falta entrar');
  }
  if (k === 'deepseek') return cfg.deepseek?.via === 'opencode-go' ? tx('Ligado') : cfg.deepseek?.via === 'deepseek' ? tx('Chave do DeepSeek') : tx('Falta a chave');
  if (k === 'composio') {
    if (!pronto('composio', cfg)) return tx('Falta a chave');
    const n = extra.apps ?? 0;
    return n ? tx`Ligada · ${n} ${n > 1 ? 'apps' : 'app'}` : tx('Ligada');
  }
  if (k === 'github') return estadoDoGithub(cfg);
  if (k === 'telegram') return extra.telegram === 'pareado' ? tx('Pareado') : tx('Não configurado');
  if (k === 'whatsapp') return extra.whatsapp === 'ligada' ? tx('Conectado') : tx('Não conectado');
  return '';
}

// O bot da Revy que o BotFather vai criar: "Revy do <primeiro nome>" e o @ com o sufixo que o servidor sorteou
// (revy_ab12_bot vira revy_<nome>_ab12_bot). O Telegram aceita até 32 caracteres, só letras, números e _.
export function botSugerido({ agente = tx('Revy'), dono = '', usuario = '' } = {}) {
  const primeiro = String(dono).trim().split(/\s+/)[0] ?? '';
  const nome = primeiro ? tx`${agente} do ${primeiro}` : agente;
  const slug = primeiro.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const m = /^([a-z][a-z0-9_]*?)_([a-z0-9]{4})_bot$/.exec(String(usuario));
  if (!m) return { nome, usuario: String(usuario) };
  const resto = `_${m[2]}_bot`, base = m[1];
  const meio = slug.slice(0, Math.max(0, 32 - base.length - 1 - resto.length));
  return { nome, usuario: meio ? `${base}_${meio}${resto}` : `${base}${resto}` };
}
