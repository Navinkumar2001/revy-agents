// O turno cortado pelas mensagens que o dono mandou no meio dele (Claude Code no chat, qualquer agente). A ordem na tela é a
// ordem no tempo: o bloco do que ele fez até ler a mensagem fica em cima, a mensagem embaixo dele, e a resposta a ela e o
// trabalho que segue vêm em blocos novos. O navegador (com os passos ao vivo) e o servidor (só com os textos, para gravar a
// conversa mesmo com a aba fechada) cortam pela mesma regra, aqui.
//
// `itens`, na ordem: { tipo: 'passo' } (uma ferramenta), { tipo: 'texto', texto } (o que ele escreveu entre passos) e
// { tipo: 'lida', id, parcial } (ele leu a mensagem `id`; `parcial`: o que tinha acabado de escrever e ainda não era passo, como
// a resposta de um turno que fechava quando a mensagem chegou). `final`: a resposta do turno.
// Volta as partes, na ordem: { tipo: 'fala', de, ate, texto } (os itens [de, ate) e o texto visível) e { tipo: 'meio', id }.
// Regras: cada lida fecha o bloco em curso (sem nada nele, não vira parte); o primeiro texto depois de uma lida é a resposta a
// ela e fecha o bloco dela, para ficar à vista e não dentro do "Ver passos"; o resto, até o fim, é a última parte, com `final`.
// `soLidas` (a etapa do card): só a leitura corta. A resposta não vira parte: a esteira já a grava na conversa na hora em que ele a
// escreve (esteira.mjs, falar), e ela entra na tela por ali, logo depois da mensagem.
export function partesDoTurno(itens, final = '', { soLidas = false } = {}) {
  const lista = Array.isArray(itens) ? itens : [], partes = [];
  let de = 0, respondendo = false;
  const fechar = (ate, texto) => { if (ate > de || String(texto ?? '').trim()) partes.push({ tipo: 'fala', de, ate, texto: String(texto ?? '') }); };
  lista.forEach((it, i) => {
    if (it?.tipo === 'lida') {
      fechar(i, it.parcial);
      partes.push({ tipo: 'meio', id: it.id });
      de = i + 1; respondendo = true;
    } else if (respondendo && !soLidas && it?.tipo === 'texto' && String(it.texto ?? '').trim()) {
      fechar(i + 1, it.texto);
      de = i + 1; respondendo = false;
    }
  });
  // A resposta à mensagem foi a última coisa que ele disse: ela é a resposta final, sem um bloco vazio depois. O texto dela sai
  // dos passos do bloco (a continuação que disse só "(nada a fazer)", site/servidor/meio-do-turno.mjs): já é a fala.
  const ultima = partes.at(-1);
  if (de === lista.length && ultima?.tipo === 'fala' && ultima.ate === de && !respondendo) {
    ultima.texto = String(final ?? '');
    if (lista[ultima.ate - 1]?.tipo === 'texto' && ultima.ate - 1 >= ultima.de) ultima.ate -= 1;
  }
  else partes.push({ tipo: 'fala', de, ate: lista.length, texto: String(final ?? '') });
  return partes;
}

// Os passos do navegador (passos.mjs) com os cortes gravados por `juntar` ({ id, n, parcial }: n = quantos passos havia quando
// ele leu) viram os itens de partesDoTurno. Cada item de passo leva o passo junto (`passo`), para a tela fatiar a lista.
export function itensDosPassos(passos, cortes = []) {
  const itens = [], lista = Array.isArray(passos) ? passos : [], ordem = (Array.isArray(cortes) ? cortes : []).filter((c) => c && typeof c.id === 'string');
  let k = 0;
  const cortarAte = (n) => { while (k < ordem.length && ordem[k].n <= n) { const c = ordem[k++]; itens.push({ tipo: 'lida', id: c.id, parcial: c.parcial ?? '' }); } };
  lista.forEach((p, i) => { cortarAte(i); itens.push(p?.texto ? { tipo: 'texto', texto: p.texto, passo: p } : { tipo: 'passo', passo: p }); });
  cortarAte(Infinity);
  return itens;
}

// As mensagens do meio que ele leu e deixou sem resposta: depois da lida, a primeira coisa que ele fez foi outra ferramenta, sem
// escrever nada antes. Quem ele leu e logo respondeu em texto, ou leu e fechou o turno (a resposta final já é a resposta a ela),
// está respondida. `{ tipo: 'cutucada', ids }`: ele leu o lembrete do painel (claude-code.mjs, CUTUCADA); a calada volta a
// esperar e vale de novo a regra, a partir dali. O servidor usa isto ao vivo (manda o lembrete na hora em que ela fica calada)
// e no fim (roda um turno curto para a que ainda ficou calada).
export function semRespostaNoMeio(itens) {
  return respostasDoMeio(itens).caladas;
}
// O dono parou o turno: as lidas que ele não chegou a responder. Voltam para baixo do "Parado a pedido" e rodam em seguida.
// `escrevendo`: havia texto saindo na hora da parada, e ele já é a resposta das que só esperavam.
export function semRespostaAoParar(itens, escrevendo = false) {
  const { esperando, caladas } = respostasDoMeio(itens);
  return new Set(escrevendo ? [] : [...esperando, ...caladas]);
}
// As duas listas: `esperando` (lidas que ainda não tiveram nem texto nem ferramenta depois) e `caladas`.
export function respostasDoMeio(itens) {
  const lista = Array.isArray(itens) ? itens : [], esperando = new Set(), caladas = new Set();
  for (const it of lista) {
    if (it?.tipo === 'lida') { if (typeof it.id === 'string') esperando.add(it.id); }
    else if (it?.tipo === 'cutucada') { for (const id of it.ids ?? []) if (caladas.delete(id)) esperando.add(id); }
    else if (it?.tipo === 'texto' && String(it.texto ?? '').trim()) esperando.clear();
    else if (it?.tipo === 'passo') { for (const id of esperando) caladas.add(id); esperando.clear(); }
  }
  return { esperando: [...esperando], caladas: [...caladas] };
}
