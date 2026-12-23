// O que o Configurar grava sozinho, sem o Salvar: chaves, contas, personagem, modelo. A tela muda no clique e cada coisa tem a sua
// fila: uma gravação por vez, sempre com o último valor pedido. Se o servidor recusar, a tela volta ao que ele tem.
// Assim duas gravações seguidas da mesma chave nunca chegam fora de ordem, e a resposta atrasada de uma não desfaz a outra.
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// `enviar(chave, valor)` grava e lança com a frase do erro; `aoMudar(chave)` redesenha; `aoGravar()` roda quando tudo o que se pediu
// daquela chave está gravado; `aoFalhar(erro, chave)` depois de a tela voltar.
export function criarGravador({ enviar, aoMudar = () => {}, aoGravar = () => {}, aoFalhar = () => {} }) {
  const itens = new Map();
  const item = (chave) => { if (!itens.has(chave)) itens.set(chave, { gravado: undefined, quer: undefined, indo: undefined, ocupado: false }); return itens.get(chave); };
  async function andar(chave, i) {
    i.ocupado = true;
    let falha = null, gravou = false;
    while (!igual(i.quer, i.gravado)) {
      const vai = i.indo = i.quer;
      try { await enviar(chave, vai); i.gravado = vai; gravou = true; falha = null; } catch (e) {
        falha = e;
        // A pessoa já pediu outra coisa enquanto esta falhava: tenta a nova.
        if (igual(i.quer, vai)) i.quer = i.gravado;
      }
    }
    i.ocupado = false;
    aoMudar(chave);
    if (falha) aoFalhar(falha, chave); else if (gravou) aoGravar(chave);
  }
  return {
    valor: (chave) => itens.get(chave)?.quer,
    // O que o servidor disse que está gravado. No meio de uma gravação não vale: a resposta pode ser de antes dela.
    receber(chave, valor) { const i = item(chave); if (!i.ocupado) i.gravado = i.quer = valor; },
    mudar(chave, valor) {
      const i = item(chave);
      i.quer = valor; aoMudar(chave);
      if (!i.ocupado && !igual(i.quer, i.gravado)) return andar(chave, i);
      return undefined;
    },
    ocupado: (chave) => itens.get(chave)?.ocupado === true,
    // Algo que ainda não saiu do navegador: sair da página agora perderia.
    pendente: () => [...itens.values()].some((i) => i.ocupado && !igual(i.quer, i.indo)),
    gravando: () => [...itens.values()].some((i) => i.ocupado),
  };
}
