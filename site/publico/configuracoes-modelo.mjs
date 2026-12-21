// Configurações: o que o assistente e o aviso do sino sabem, sem DOM (o teste roda no node). O estado vem de
// GET /api/configuracoes (os quatro obrigatórios) e, nos opcionais, das rotas que a tela já usa (Telegram e WhatsApp).

// Os endereços dos botões "Abrir…", num lugar só para trocar fácil.
export const LINKS = Object.freeze({
  deepseek: 'https://platform.deepseek.com/api_keys',
  opencode: 'https://opencode.ai/auth',
  composio: 'https://dashboard.composio.dev',
  github: 'https://github.com/login/device',
  githubCadastro: 'https://github.com/signup',
  botfather: 'https://t.me/BotFather',
});

// [chave, nome, opcional]. O Resumo fecha a lista.
export const PASSOS = Object.freeze([
  ['claude', 'Claude'], ['deepseek', 'DeepSeek'], ['composio', 'Composio'], ['github', 'GitHub'],
  ['telegram', 'Telegram', true], ['whatsapp', 'WhatsApp', true], ['fim', 'Resumo'],
]);
export const OBRIGATORIOS = Object.freeze(['claude', 'deepseek', 'composio', 'github']);
export const OPCIONAIS = Object.freeze(['telegram', 'whatsapp']);

// Os quatro apps sugeridos depois da chave da Composio (ids do catálogo da Composio).
export const SUGESTOES = Object.freeze([
  { id: 'gmail', nome: 'Gmail', descricao: 'Ler e responder e-mails' },
  { id: 'googlecalendar', nome: 'Google Agenda', descricao: 'Ver e marcar compromissos' },
  { id: 'googledrive', nome: 'Google Drive', descricao: 'Achar e ler arquivos' },
  { id: 'notion', nome: 'Notion', descricao: 'Páginas e bases do Notion' },
]);

// O passo conta no placar? O Claude só onde o painel usa o Claude; o GitHub só onde há o `gh` para entrar.
export function contaNoPlacar(k, cfg = {}) {
  if (k === 'claude') return cfg.claude?.disponivel !== false;
  if (k === 'github') return cfg.github?.gh !== false;
  return OBRIGATORIOS.includes(k);
}

// Pronto? `extra`: { telegram: 'pareado' | …, whatsapp: 'ligada' | … } dos opcionais.
export function pronto(k, cfg = {}, extra = {}) {
  if (k === 'claude') return cfg.claude?.logado === true;
  if (k === 'deepseek') return Boolean(cfg.deepseek?.via);
  if (k === 'composio') return cfg.composio?.ligada === true;
  if (k === 'github') return cfg.github?.logado === true;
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
    if (!contaNoPlacar('claude', cfg)) return 'Não usado neste painel';
    const n = (cfg.claude?.contas ?? []).filter((c) => c.estado === 'logado').length;
    if (n) return `${n} ${n > 1 ? 'contas' : 'conta'}`;
    return pronto('claude', cfg) ? 'Ligado' : 'Falta entrar';
  }
  if (k === 'deepseek') return cfg.deepseek?.via === 'opencode-go' ? 'Ligado · OpenCode Go' : cfg.deepseek?.via === 'deepseek' ? 'Ligado · DeepSeek direto' : 'Falta a chave';
  if (k === 'composio') {
    if (!pronto('composio', cfg)) return 'Falta a chave';
    const n = extra.apps ?? 0;
    return n ? `Ligada · ${n} ${n > 1 ? 'apps' : 'app'}` : 'Ligada';
  }
  if (k === 'github') {
    if (!contaNoPlacar('github', cfg)) return 'Pelo terminal';
    return pronto('github', cfg) ? (cfg.github?.conta ? `Conectado · ${cfg.github.conta}` : 'Conectado') : 'Não conectado';
  }
  if (k === 'telegram') return extra.telegram === 'pareado' ? 'Pareado' : 'Não configurado';
  if (k === 'whatsapp') return extra.whatsapp === 'ligada' ? 'Conectado' : 'Não conectado';
  return '';
}

// O bot da Revy que o BotFather vai criar: "Revy do <primeiro nome>" e o @ com o sufixo que o servidor sorteou
// (revy_ab12_bot vira revy_<nome>_ab12_bot). O Telegram aceita até 32 caracteres, só letras, números e _.
export function botSugerido({ agente = 'Revy', dono = '', usuario = '' } = {}) {
  const primeiro = String(dono).trim().split(/\s+/)[0] ?? '';
  const nome = primeiro ? `${agente} do ${primeiro}` : agente;
  const slug = primeiro.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const m = /^([a-z][a-z0-9_]*?)_([a-z0-9]{4})_bot$/.exec(String(usuario));
  if (!m) return { nome, usuario: String(usuario) };
  const resto = `_${m[2]}_bot`, base = m[1];
  const meio = slug.slice(0, Math.max(0, 32 - base.length - 1 - resto.length));
  return { nome, usuario: meio ? `${base}_${meio}${resto}` : `${base}${resto}` };
}
