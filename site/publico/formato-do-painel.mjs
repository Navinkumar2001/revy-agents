// As marcas do pedido que o painel manda ao agente no lugar da mensagem do dono (comFormatoDoPainel, em
// site/servidor/apresentacao.mjs). Ficam aqui porque o navegador também precisa delas: o que aparece como fala do dono
// nunca mostra a instrução do painel.
export const MARCA_DO_PAINEL = '[Instrução do painel, não é do dono]';
export const MARCA_DO_DONO = '[Mensagem do dono]';

// O texto do dono dentro do pedido montado por comFormatoDoPainel; qualquer outro texto volta como veio.
// A primeira marca do dono é a que vale: a instrução do painel não a contém, e o texto do dono pode contê-la.
export function semFormatoDoPainel(texto) {
  if (typeof texto !== 'string' || !texto.startsWith(`${MARCA_DO_PAINEL}\n`)) return texto;
  const separador = `\n\n${MARCA_DO_DONO}\n`;
  const i = texto.indexOf(separador);
  return i < 0 ? texto : texto.slice(i + separador.length);
}
