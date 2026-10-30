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
// Qual opção a resposta da pessoa escolheu: "2", "2. ..." ou o texto da opção; texto livre dá -1.
export function opcaoEscolhida(opcoes, resposta) {
  const r = String(resposta ?? '').trim(), n = r.match(/^(\d)(?:[.)]|\s|$)/);
  if (n && Number(n[1]) >= 1 && Number(n[1]) <= opcoes.length) return Number(n[1]) - 1;
  return opcoes.findIndex(o => o.toLowerCase() === r.toLowerCase());
}
