// Blocos marcados na fala do agente (valem em qualquer conversa de agente, nos dois motores):
//   ```opcoes  {"pergunta": "...", "opcoes": ["a", "b"], "varias": false}   -> cartão com opções para clicar
//   ```rotina  {"nome": "...", "horario": "0 8 * * 1-5", "pedido": "..."}   -> proposta de rotina (cartão na conversa)
// Bloco válido sai do texto; malformado fica como veio (o painel o mostra como código). Tamanhos têm teto.
const BLOCO = /```(opcoes|rotina)[ \t]*\n([\s\S]*?)\n?```/g;
export const LIMITES = { pergunta: 200, opcao: 80, opcoes: 6, nome: 60, horario: 100, pedido: 500 };
const texto = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v.trim()) ? v.trim() : null);

function opcoesDe(j) {
  const pergunta = texto(j?.pergunta, LIMITES.pergunta);
  if (!pergunta || !Array.isArray(j.opcoes) || j.opcoes.length < 2 || j.opcoes.length > LIMITES.opcoes) return null;
  const opcoes = j.opcoes.map((o) => texto(o, LIMITES.opcao));
  if (opcoes.some((o) => o === null) || new Set(opcoes).size !== opcoes.length) return null;
  // Várias escolhas voltam juntas numa só mensagem separada por vírgula: opção com vírgula não vale nesse modo.
  if (j.varias === true && opcoes.some((o) => o.includes(','))) return null;
  return { pergunta, opcoes, varias: j.varias === true };
}
function rotinaDe(j) {
  const horario = texto(j?.horario, LIMITES.horario), pedido = texto(j?.pedido, LIMITES.pedido);
  if (!horario || !pedido) return null;
  const nome = j.nome === undefined ? undefined : texto(j.nome, LIMITES.nome);
  if (nome === null) return null;
  return { ...(nome && { nome }), horario, pedido };
}

// { texto sem os blocos válidos, opcoes: [...], rotinas: [...] }, todos os blocos válidos, na ordem em que vieram.
export function lerBlocos(entrada) {
  const original = typeof entrada === 'string' ? entrada : '';
  const opcoes = [], rotinas = [];
  const limpo = original.replace(BLOCO, (inteiro, tipo, corpo) => {
    let j; try { j = JSON.parse(corpo); } catch { return inteiro; }
    const v = tipo === 'opcoes' ? opcoesDe(j) : rotinaDe(j);
    if (!v) return inteiro;
    (tipo === 'opcoes' ? opcoes : rotinas).push(v);
    return '';
  });
  return { texto: opcoes.length || rotinas.length ? limpo.replace(/\n{3,}/g, '\n\n').trim() : original, opcoes, rotinas };
}
