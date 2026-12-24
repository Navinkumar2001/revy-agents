// Blocos marcados na fala do agente (valem em qualquer conversa de agente, nos dois motores):
//   ```opcoes  {"pergunta": "...", "opcoes": ["a", "b"], "varias": false}   -> cartão com opções para clicar
//   ```rotina  {"nome": "...", "horario": "0 8 * * 1-5", "pedido": "..."}   -> proposta de rotina (cartão na conversa)
// Bloco válido sai do texto; malformado fica como veio (o painel o mostra como código). Tamanhos têm teto.
// Pergunta com defeito pequeno continua pergunta: quem escreve o bloco é o modelo, e JSON cru na conversa ninguém responde.
const BLOCO = /```(opcoes|rotina)[ \t]*\n([\s\S]*?)\n?```/g;
// `opcoes`: até quantas viram botão; `lista`: até quantas linhas a lista grande ocupa no texto.
export const LIMITES = { pergunta: 500, opcao: 300, opcoes: 12, lista: 50, nome: 60, horario: 100, pedido: 500 };
const texto = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v.trim()) ? v.trim() : null);

// O texto de uma opção (ou da pergunta) numa linha só. O modelo às vezes manda número, ou objeto com o rótulo dentro.
export function textoDaOpcao(o) {
  const v = o && typeof o === 'object' ? o.label ?? o.texto ?? o.titulo : o;
  return typeof v === 'string' || Number.isFinite(v) ? String(v).replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim() : '';
}
const cortar = (s, max) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
function opcoesDe(j) {
  const pergunta = cortar(textoDaOpcao(j?.pergunta), LIMITES.pergunta), vistas = new Set();
  const opcoes = (Array.isArray(j?.opcoes) ? j.opcoes : []).map((o) => cortar(textoDaOpcao(o), LIMITES.opcao))
    .filter((o) => o && !vistas.has(o.toLowerCase()) && vistas.add(o.toLowerCase()));
  if (!pergunta && !opcoes.length) return null;
  // Lista grande demais para botões: fica escrita na fala, e o cartão pede a resposta em texto.
  if (opcoes.length > LIMITES.opcoes) {
    const lista = opcoes.slice(0, LIMITES.lista).map((o, i) => `${i + 1}. ${o}`).join('\n');
    return { pergunta, opcoes: [], varias: false, lista: opcoes.length > LIMITES.lista ? `${lista}\n…` : lista };
  }
  return { pergunta, opcoes, varias: j.varias === true && opcoes.length > 1 };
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
    if (tipo === 'rotina') { rotinas.push(v); return ''; }
    const { lista = '', ...pergunta } = v;
    opcoes.push(pergunta);
    return lista;
  });
  return { texto: opcoes.length || rotinas.length ? limpo.replace(/\n{3,}/g, '\n\n').trim() : original, opcoes, rotinas };
}
