// Resposta que não veio em JSON: quem respondeu foi o túnel, com a página de erro dele, e não o painel.
// 502/503/504 é o painel reiniciando ou o agente subindo (uns 3 min depois de um reinício): é esperar.
// Página de erro do túnel (502-504, 520-527 da Cloudflare): o pedido caiu no caminho, mas o painel pode seguir
// com o turno. A Cloudflare corta em ~100 s, e o fim de uma entrevista passa disso.
import { tx } from './idioma.mjs';
export const caiuNoCaminho = status => [502, 503, 504].includes(status) || (status >= 520 && status <= 527);
export function semJson(status) {
  if (status === 502 || status === 503 || status === 504) return tx('O painel ou o agente está reiniciando. Tente de novo em um minuto.');
  return tx('O painel não respondeu. Confira o servidor e atualize esta aba.');
}
