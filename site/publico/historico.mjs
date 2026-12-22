// Lista de conversas do painel, mais recente em cima (o servidor ordena por `atualizada`). Quem desenha é conversa.js.
const conversaveis = (mensagens, max) => (mensagens ?? []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.texto === 'string').slice(-max);
// Modelo fica de fora: abrir uma conversa sem modelo gravado escolhe o padrão, e isso não é mudança dela.
const assinatura = (e, max) => JSON.stringify([e.projeto ?? null, conversaveis(e.mensagens, max).map(m => [m.role, m.texto])]);

// Arquiva a conversa aberta. Só abrir e sair dela não muda nada: sem isso a hora virava "agora" e o
// servidor a subia para o topo, enquanto a lista daqui a deixava no lugar. Quando muda, vai para o topo.
// `forcar`: a pessoa trocou o modelo, o esforço ou a conta à mão. Isso é mudança dela, mesmo com as mensagens iguais.
export function arquivar(itens, entrada, { maxItens, maxMsgs, forcar = false }) {
  const i = itens.findIndex(e => e.id === entrada.id);
  if (!forcar && i >= 0 && assinatura(itens[i], maxMsgs) === assinatura(entrada, maxMsgs)) return { itens, mudou: false };
  return { itens: [entrada, ...itens.filter(e => e.id !== entrada.id)].slice(0, maxItens), mudou: true };
}

// Escolhas da conversa (modelo, esforço, conta do Claude, projeto) que a página recarregada precisa repor. Os mesmos
// formatos que o servidor aceita em ops/empresa/conversas.mjs: o que não bate fica de fora e vale o padrão.
const MODELO = /^[a-z0-9.:/-]{1,80}$/i, CONTA = /^[a-z0-9][a-z0-9-]{0,30}$/, PROJETO = /^[a-z0-9][a-z0-9-]{0,40}$/;
function escolhasValidas({ modelo, esforco, conta, projeto } = {}) {
  return {
    ...(typeof modelo === 'string' && MODELO.test(modelo) && { modelo }),
    ...(typeof esforco === 'string' && MODELO.test(esforco) && { esforco }),
    ...(typeof conta === 'string' && CONTA.test(conta) && { contaClaude: conta }),
    ...(typeof projeto === 'string' && PROJETO.test(projeto) && { projeto }),
  };
}

// Turno que segue no servidor depois do F5: a conversa adotada volta com as escolhas daquele turno.
export const escolhasDoAndamento = (t) => escolhasValidas(t ?? {});

// Escolha feita nesta aba e ainda não gravada no banco (conversa sem mensagem, ou primeiro turno rodando). Vale só
// para a mesma conversa e se for mais nova que a última gravação do banco (`quando`); sem `quando`, ela nem está lá.
export function escolhasGuardadas(guardadas, id, quando) {
  if (!guardadas || guardadas.id !== id || !Number.isFinite(guardadas.em)) return {};
  const doBanco = quando ? Date.parse(quando) : NaN;
  if (Number.isFinite(doBanco) && doBanco >= guardadas.em) return {};
  return escolhasValidas(guardadas);
}
