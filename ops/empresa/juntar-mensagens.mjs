// Junta a lista de mensagens que chegou (da tela ou do servidor) com a que está no banco, sem apagar o que quem mandou não
// conhecia. A tela só tem as últimas MAX_MSGS e pode estar velha (outra aba, celular, Telegram, rotina): o que falta na lista
// dela não é remoção. Só sai do banco o que vier dito em `tirar`, e só mensagem que o agente não leu (`naoLida`).
// Aqui não há banco: entra e sai lista; quem lê e grava é conversas.mjs.

const PARADO = /^_Parado a pedido[. ]/, SO_COMECO = 40;
const chave = (m) => `${m.papel}\n${m.texto.trim()}`;
const finito = (v) => typeof v === "number" && Number.isFinite(v);

// Textos iguais ("ok", "Feito.") só se distinguem pelos dados: hora, duração e a marca de não lida desempatam. O peso do par é
// bem maior que a soma dos desempates, então eles nunca tiram um par da lista.
const PAR = 1000;
function peso(a, b) {
  let p = PAR;
  for (const k of ["quando", "duracao"]) if (finito(a[k]) && finito(b[k])) p += a[k] === b[k] ? 2 : -1;
  return p + ((a.naoLida === true) === (b.naoLida === true) ? 0 : -2);
}

// Sem o "_Parado a pedido._" do fim; null quando a fala não foi parada.
function antesDoParado(texto) {
  const i = PARADO.test(texto) ? 0 : texto.lastIndexOf("\n\n_Parado a pedido");
  return i < 0 ? null : texto.slice(0, i).replace(/\n```$/, "").trimEnd();
}
// A mesma fala do agente com o texto mudado de um jeito conhecido: devolve o texto que fica, ou null se são falas diferentes.
// Parado: a tela põe o que ele já tinha escrito acima do aviso (comOQueDisse). Bloco cortado por mensagem do meio: a tela pode
// ter só o começo do que o servidor gravou.
function mesmaFala(a, b) {
  const x = a.trim(), y = b.trim(), px = antesDoParado(x), py = antesDoParado(y), maior = x.length >= y.length ? a : b;
  if (px !== null && py !== null) return px.startsWith(py) || py.startsWith(px) ? maior : null;
  // Parou na hora em que ele terminava: vale a resposta inteira.
  if (px !== null) return px && y.startsWith(px) ? b : null;
  if (py !== null) return py && x.startsWith(py) ? a : null;
  const curto = x.length < y.length ? x : y;
  return curto.length >= SO_COMECO && (x.startsWith(y) || y.startsWith(x)) ? maior : null;
}

// Para cada mensagem que chegou, o índice da mesma no banco (ou -1). `soltas`: as achadas fora da ordem, que ficam onde o banco as tem.
function alinhar(banco, chegou) {
  const n = banco.length, m = chegou.length, ids = new Map();
  const id = (x) => { const k = chave(x); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); };
  const a = banco.map(id), b = chegou.map(id), larg = m + 1, pontos = new Float64Array((n + 1) * larg);
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    let v = Math.max(pontos[(i - 1) * larg + j], pontos[i * larg + j - 1]);
    if (a[i - 1] === b[j - 1]) v = Math.max(v, pontos[(i - 1) * larg + j - 1] + peso(banco[i - 1].dados, chegou[j - 1].dados));
    pontos[i * larg + j] = v;
  }
  // De trás para a frente. No empate vale a mais nova do banco (a lista da tela é o fim da conversa) e a mais velha da tela (a
  // que o banco ainda não tem é a última).
  const par = new Array(m).fill(-1), usada = new Array(n).fill(false), soltas = new Set();
  for (let i = n, j = m; i > 0 && j > 0;) {
    if (pontos[i * larg + j] === pontos[i * larg + j - 1]) j--;
    else if (a[i - 1] === b[j - 1] && pontos[i * larg + j] === pontos[(i - 1) * larg + j - 1] + peso(banco[i - 1].dados, chegou[j - 1].dados)) { par[j - 1] = i - 1; usada[i - 1] = true; i--; j--; }
    else i--;
  }
  // Entre dois pares, a fala do agente que só mudou de texto é a mesma linha.
  const texto = new Map();
  for (let j = 0, de = 0; j < m; j++) {
    if (par[j] >= 0) { de = par[j] + 1; continue; }
    if (chegou[j].papel !== "assistant") continue;
    const depois = par.findIndex((p, k) => k > j && p >= 0), ate = depois < 0 ? n : par[depois];
    for (let i = de; i < ate; i++) {
      const fica = usada[i] || banco[i].papel !== "assistant" ? null : mesmaFala(banco[i].texto, chegou[j].texto);
      if (fica === null) continue;
      par[j] = i; usada[i] = true; texto.set(j, fica); de = i + 1; break;
    }
  }
  // A mensagem do meio, o bloco que ela cortou e a fala de voz podem estar em outra ordem na tela: a hora, a voz ou um texto
  // longo do agente dizem que é a mesma.
  for (let j = 0; j < m; j++) if (par[j] < 0) {
    const s = chegou[j].dados, i = banco.findIndex((d, k) => !usada[k] && a[k] === b[j] && ((finito(s.quando) && d.dados.quando === s.quando) || (s.voz === true && d.dados.voz === true) || (d.papel === "assistant" && d.texto.length >= SO_COMECO)));
    if (i >= 0) { par[j] = i; usada[i] = true; soltas.add(j); }
  }
  return { par, usada, soltas, texto };
}

const tamanho = (v) => JSON.stringify(v)?.length ?? 0;
// O valor que fica quando os dois lados têm: o mais completo. No empate, o do banco.
function maisCompleto(d, s) {
  if (Array.isArray(d) && Array.isArray(s) && d.length !== s.length) return s.length > d.length ? s : d;
  if (d && s && typeof d === "object" && typeof s === "object") return tamanho(s) > tamanho(d) ? s : d;
  return d === null || d === undefined || (s === true && d === false) ? s : d;
}
// Aprovação já decidida não volta a pendente; a que só um lado tem fica.
function juntarAprovacoes(d, s) {
  const daTela = new Map(s.map((x) => [x?.id, x])), lista = d.map((x) => (x?.estado === "pendente" && daTela.get(x.id)?.estado && daTela.get(x.id).estado !== "pendente" ? daTela.get(x.id) : x));
  return [...lista, ...s.filter((x) => !d.some((y) => y?.id === x?.id))];
}
export function juntarDados(d, s) {
  const r = { ...d };
  for (const [k, v] of Object.entries(s)) {
    if (k === "naoLida" || k === "motivo" || v === undefined || v === null) continue;
    r[k] = !(k in d) ? v : k === "aprovacoes" && Array.isArray(d[k]) && Array.isArray(v) ? juntarAprovacoes(d[k], v)
      : k === "pensamento" && typeof v === "string" && v.length > String(d[k]).length ? v : maisCompleto(d[k], v);
  }
  return r;
}

// `banco`: linhas { ordem, papel, texto, dados } em ordem; `chegou`: { papel, texto, dados }.
// Devolve a lista final, em ordem: { i, j, texto } com `i` a linha do banco e `j` a que chegou (uma das duas pode faltar),
// e `saem`, os índices a apagar. `servidor`: a troca que ele registra; o que é novo entra logo depois do par anterior.
export function planejar(banco, chegou, { tirar = [], servidor = false } = {}) {
  const { par, usada, soltas, texto } = alinhar(banco, chegou);
  const saem = new Set();
  for (const t of tirar) { const i = banco.findLastIndex((d, k) => !usada[k] && !saem.has(k) && d.papel === "user" && d.dados.naoLida === true && d.texto.trim() === t.trim()); if (i >= 0) saem.add(i); }
  // Onde entra cada nova: antes do próximo par (depois do que só o banco tem ali); sem próximo, no fim.
  const antesDe = Array.from({ length: banco.length + 1 }, () => []);
  const naOrdem = (k) => par[k] >= 0 && !soltas.has(k);
  chegou.forEach((_, j) => {
    if (par[j] >= 0) return;
    const antes = servidor ? par.findLastIndex((_p, x) => x < j && naOrdem(x)) : -1;
    if (antes >= 0) return antesDe[par[antes] + 1].push(j);
    const k = par.findIndex((_p, x) => x > j && naOrdem(x));
    antesDe[k < 0 ? banco.length : par[k]].push(j);
  });
  const lista = [], deQuem = new Map(par.map((i, j) => [i, j]));
  for (let i = 0; i <= banco.length; i++) {
    for (const j of antesDe[i]) lista.push({ j, papel: chegou[j].papel });
    if (i < banco.length && !saem.has(i)) { const j = deQuem.get(i); lista.push({ i, j, papel: banco[i].papel, ...(texto.has(j) && { texto: texto.get(j) }) }); }
  }
  return { lista, saem: [...saem], sozinhas: banco.filter((_, i) => !usada[i]), pares: par.filter((i) => i >= 0).length };
}
