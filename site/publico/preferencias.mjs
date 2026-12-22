// Preferências da pessoa que a tela lê: "Mostrar detalhes técnicos" (padrão desligado) e o último modelo e esforço
// usados com cada agente. O servidor guarda em config/perfis/ (/api/perfil e /api/agente trazem); o navegador guarda a
// última leitura só para a primeira pintura já sair certa.
import { acharModelo } from './claude-code.mjs';

const CHAVE = 'vb:tecnico';

export function tecnicoLigado() {
  try { return globalThis.localStorage?.getItem(CHAVE) === '1'; } catch { return false; }
}
// Chamado quando o servidor responde (e quando a pessoa muda o interruptor): guarda e marca a página.
export function definirTecnico(ligado) {
  const v = ligado === true, antes = tecnicoLigado();
  try { globalThis.localStorage?.setItem(CHAVE, v ? '1' : '0'); } catch { /* sem armazenamento: vale até recarregar */ }
  if (globalThis.document?.documentElement) globalThis.document.documentElement.dataset.tecnico = v ? '1' : '0';
  // Quem já pintou algo com o valor antigo (o cartão de limites) repinta.
  if (antes !== v) globalThis.document?.dispatchEvent(new CustomEvent('vb-tecnico', { detail: v }));
  return v;
}
definirTecnico(tecnicoLigado());

// O que abre a conversa nova: o último modelo e esforço desse agente, se o modelo ainda está na lista que roda agora.
// Sem escolha lembrada, ou com o modelo fora do ar (conta sem login, saiu da lista), null: vale o padrão do agente.
// O esforço lembrado só vale se o modelo ainda o oferece.
export function escolhaLembrada(escolhas, agente, disponiveis) {
  const e = escolhas?.[agente];
  const m = e && Array.isArray(disponiveis) ? acharModelo(disponiveis, e.modelo) : null;
  if (!m) return null;
  return { modelo: e.modelo, esforco: e.esforco && m.esforcos?.includes(e.esforco) ? e.esforco : null };
}

// Sem os detalhes técnicos a tela não mostra nome cru de ferramenta ("brain_gustavo__ler") nem o caminho do servidor
// ("/home/deploy/motor/..."). Só o que a tela mostra: o texto que o modelo escreve não passa por aqui.
const NOME_CRU = /\b[a-z0-9]+(?:_[a-z0-9]+)*__[a-z0-9_]+\b/i;
export const ehNomeCru = (t) => NOME_CRU.test(String(t ?? ''));
export const semCaminhoDoServidor = (t) => String(t ?? '').replace(/(?:\/home\/[^\s/]+|\/root)\//g, '');

// As linhas "Fonte: a · b · c" (partesDaFonte, markdown.mjs) sem os pedaços técnicos; a linha que sobra sem nada some.
export function fontesVisiveis(fontes, tecnico) {
  if (tecnico) return fontes;
  const saida = [];
  for (const partes of fontes) {
    const [prefixo, ...resto] = partes, itens = resto.filter((p) => p.texto.trim() !== '·' && !ehNomeCru(p.texto) && !/\/home\/|^\s*\/root\//.test(p.texto));
    if (!itens.length) continue;
    saida.push([prefixo, ...itens.flatMap((p, i) => (i ? [{ texto: ' · ' }, p] : [p]))]);
  }
  return saida;
}
