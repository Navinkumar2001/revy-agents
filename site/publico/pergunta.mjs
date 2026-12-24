// Pergunta com opções na fala do agente (SOUL.md): a última lista de 2 a 4 "1. ...", com um "?" na linha logo acima
// ou na anterior a ela (o modelo às vezes põe "Se ajudar, escolha:" entre as duas). Uma linha de fecho depois da lista
// é tolerada e vai para `depois`. Lista sem "?" perto (passos, resumo) não vira cartão. Sem esse formato, null.
const OPCAO = /^(\d)[.)]\s+(.+)$/;
// O cartão é texto puro: sai a marcação de negrito e itálico (** e *).
const semNegrito = s => s.replace(/\*+/g, '').trim();
export function lerPergunta(texto) {
  const linhas = String(texto ?? '').trimEnd().split('\n');
  // Até um parágrafo de uma linha depois da lista.
  const ultimo = linhas.findLastIndex(l => OPCAO.test(l.trim()));
  if (ultimo < 0) return null;
  const depois = linhas.slice(ultimo + 1).filter(l => l.trim());
  if (depois.length > 1) return null;
  const opcoes = [];
  let i = ultimo;
  for (; i >= 0; i--) {
    const m = linhas[i].trim().match(OPCAO);
    if (!m) break;
    opcoes.unshift({ n: Number(m[1]), texto: semNegrito(m[2]) });
  }
  while (i >= 0 && !linhas[i].trim()) i--;
  if (opcoes.length < 2 || opcoes.length > 4 || opcoes.some((o, k) => o.n !== k + 1) || i < 0) return null;
  // O "?" na linha de cima, ou na de antes dela; o cartão leva as duas.
  let topo = i;
  if (!linhas[i].includes('?')) {
    let j = i - 1;
    while (j >= 0 && !linhas[j].trim()) j--;
    if (j < 0 || !linhas[j].includes('?')) return null;
    topo = j;
  }
  const pergunta = linhas.slice(topo, i + 1).map(semNegrito).filter(Boolean).join(' ');
  return { antes: linhas.slice(0, topo).join('\n').trimEnd(), pergunta, opcoes: opcoes.map(o => o.texto), depois: depois.join('\n').trim() };
}
const igual = (a, b) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
const mesmoTexto = (opcoes, r) => opcoes.findIndex(o => igual(o, r));
// Qual opção a resposta escolheu: o texto dela, o número ("2", "2.") ou os dois ("2. Semana vazia"). Só a mensagem inteira vale:
// "2 coisas que quero mudar" é texto livre e dá -1.
export function opcaoEscolhida(opcoes, resposta) {
  const r = String(resposta ?? '').trim(), i = mesmoTexto(opcoes, r);
  if (i >= 0) return i;
  const m = r.match(/^(\d{1,2})(?:[.)]\s*(.*))?$/s), n = m ? Number(m[1]) - 1 : -1;
  return n >= 0 && n < opcoes.length && (!m[2] || igual(m[2], opcoes[n])) ? n : -1;
}
// Várias escolhas voltam numa mensagem só: separadas por vírgula, ou uma por linha quando alguma opção tem vírgula dentro.
export const juntarEscolhas = (opcoes, escolhas) => escolhas.join(opcoes.some(o => o.includes(',')) ? '\n' : ', ');
// As opções (índices) que a resposta escolheu; vazio quando ela é texto livre.
export function escolhidasDe({ opcoes, varias = false }, resposta) {
  const r = String(resposta ?? '').trim();
  if (!varias) { const i = opcaoEscolhida(opcoes, r); return i < 0 ? [] : [i]; }
  for (const partes of [[r], r.split('\n'), r.split(',')]) {
    const quais = partes.filter(x => x.trim()).map(x => mesmoTexto(opcoes, x));
    if (quais.length && quais.every(i => i >= 0)) return [...new Set(quais)].sort((a, b) => a - b);
  }
  return [];
}

// A resposta que leva a pergunta junto (havia mais de uma aberta, ou a conversa já tinha andado): a pergunta citada, uma linha
// em branco, a resposta. O agente lê a qual pergunta ela responde, e a tela também, ao recarregar e no outro aparelho.
const CITADA = 300;
const umaLinha = t => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > CITADA ? `${s.slice(0, CITADA - 1).trimEnd()}…` : s; };
export const citarPergunta = (pergunta, resposta) => `> ${umaLinha(pergunta)}\n\n${resposta}`;
export function lerCitada(texto) {
  const m = String(texto ?? '').match(/^> ([^\n]+)\n\n(\S[\s\S]*)$/);
  return m && m[1].length <= CITADA ? { pergunta: m[1], resposta: m[2] } : null; // citação maior foi a pessoa que escreveu
}
const chave = pergunta => umaLinha(pergunta).replace(/[*_`]/g, '').toLowerCase();

// O estado de cada pergunta da conversa, só pelas mensagens dela: o mesmo ao vivo, ao recarregar e no outro aparelho.
// `falas`, em ordem: { role, texto, perguntas: [{ pergunta, opcoes, varias }], vale }. `vale: false` é a mensagem que não chegou
// ao agente. `nota(texto)`: o aviso de que a mensagem foi tirada da fila; a resposta tirada deixa de valer.
// `qualquer`: a conversa de tarefa, onde a fala seguinte, qualquer que seja, encerra a pergunta.
// Devolve uma linha por pergunta: { respondida, resposta, escolhidas, repetida (feita de novo depois), antiga (já há outras) }.
export function estadoDasPerguntas(falas, { nota = null, qualquer = false } = {}) {
  const todas = [];
  let ultima = -1, comPerguntas = -1; // a última fala do agente, e a última com perguntas
  const aberta = e => !e.respondida && !e.repetida;
  const responder = (e, texto, resposta) => Object.assign(e, { respondida: true, resposta, escolhidas: escolhidasDe(e.p, resposta), de: texto });
  falas.forEach((f, k) => {
    const texto = String(f.texto ?? '').trim();
    if (qualquer) for (const e of todas.filter(aberta)) { responder(e, texto, f.role === 'user' ? texto : ''); if (!e.escolhidas.length) e.resposta = ''; }
    if (f.role === 'assistant') {
      if (!texto && !f.perguntas?.length) return; // só passos: não é fala
      ultima = k;
      if (!f.perguntas?.length) return;
      comPerguntas = k;
      const novas = f.perguntas.map(p => ({ p, k, chave: chave(p.pergunta), respondida: false, resposta: '', escolhidas: [], repetida: false }));
      for (const e of todas) if (aberta(e) && novas.some(n => n.chave === e.chave)) e.repetida = true;
      todas.push(...novas);
      return;
    }
    if (qualquer || f.vale === false || !texto) return;
    const tirada = nota && todas.findLast(e => e.respondida && nota(e.de) === texto);
    if (tirada) { Object.assign(tirada, { respondida: false, resposta: '', escolhidas: [] }); return; }
    const citada = lerCitada(texto);
    if (citada) {
      const dela = todas.filter(e => aberta(e) && e.chave === chave(citada.pergunta)), perto = dela.filter(e => e.k === dela.at(-1).k);
      const alvo = perto.find(e => escolhidasDe(e.p, citada.resposta).length) ?? perto[0];
      if (alvo) responder(alvo, texto, citada.resposta);
      return;
    }
    // Sem citação: a única pergunta aberta da última fala. Com mais de uma, só o texto que é opção de uma delas; número não diz qual.
    const abertas = todas.filter(e => e.k === ultima && aberta(e));
    const servem = abertas.filter(e => (abertas.length === 1 || !/^\d+[.)]?$/.test(texto)) && escolhidasDe(e.p, texto).length);
    if (servem.length === 1) responder(servem[0], texto, texto);
  });
  return todas.map(({ respondida, resposta, escolhidas, repetida, k }) => ({ respondida, resposta, escolhidas, repetida: repetida && !respondida, antiga: k !== comPerguntas }));
}
