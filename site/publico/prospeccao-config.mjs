// Configurar da Prospecção: cinco seções fechadas, cada uma com o resumo. O bloco do agente (modelo, profundidade, nota,
// avaliações, celular) vai no Salvar da página, por `estado()`; nichos, listas e textos moram no banco e têm cada um o
// seu botão. Nome de nicho, lista e texto são dado: entram por textContent ou value, nunca como HTML.
import { enviar, pegar } from './agente-api.mjs';
import { mostrarAviso } from './toast.mjs';

const ESFORCOS = { low: 'baixo', medium: 'médio', high: 'alto', xhigh: 'muito alto', max: 'máximo' };
export const NOMES_DOS_TEXTOS = {
  roteiro: 'Roteiro da conversa', negociacao: 'Negociação de preço', rotina: 'Rotina do dia', 'pos-venda': 'Depois da venda',
  abertura: 'Primeira mensagem', lembrete: 'Lembrete para quem não respondeu', 'follow-up': 'Retomada da conversa',
  apresentacao: 'Apresentação (2ª mensagem)', argumentos: 'Argumentos para convencer', passagem: 'Quando passar para você',
};
// O nome de cada campo na tela: o rótulo dele e o que a frase de erro do servidor passa a dizer no lugar da chave.
const ROTULOS = {
  nome: 'Nome do nicho', canal: 'Por onde ele fala', link: 'Link de exemplo', buscas: 'O que procurar no Maps', cidades: 'Cidades',
  entra: 'Quem entra na fila', corta: 'Quem fica de fora', alvo: 'Que lojas valem',
  regiao: 'Cidades que entram na fila', franquias: 'Franquias que ele pula', ignorar: 'Outros nomes que ele pula',
};

const conta = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const RESUMOS = {
  roda: ['Como ele roda', ({ modelo, esforco, conta: c }) => `${modelo}, esforço ${ESFORCOS[esforco] ?? esforco}${c ? `, conta ${c}` : ''}`],
  busca: ['Busca', ({ nome, cidades, outros = 0 }) => (!nome ? 'nenhum nicho ativo'
    : `${nome} ${cidades ? `em ${conta(cidades, 'cidade', 'cidades')}` : 'sem cidade'}${outros ? ` e mais ${conta(outros, 'nicho', 'nichos')}` : ''}`)],
  fila: ['Fila', ({ notaMin, avaliacoesMin, regiao }) =>
    `nota ≥ ${String(notaMin).replace('.', ',')}, ${conta(avaliacoesMin, 'avaliação', 'avaliações')}, ${regiao ? `região com ${conta(regiao, 'cidade', 'cidades')}` : 'qualquer região'}`],
  nichos: ['Nichos', ({ ativo, pausado, rascunho }) => (ativo + pausado + rascunho === 0 ? 'nenhum ainda'
    : [ativo ? conta(ativo, 'ativo', 'ativos') : 'nenhum ativo', pausado && conta(pausado, 'pausado', 'pausados'), rascunho && conta(rascunho, 'rascunho', 'rascunhos')].filter(Boolean).join(', '))],
  previa: ['Prévia', ({ print, total }) => (!total ? 'nenhum nicho ainda' : print ? `print em ${conta(print, 'nicho', 'nichos')}` : 'sem print em nenhum nicho')],
  textos: ['Textos', ({ escritos, total }) => (escritos ? `${escritos} de ${total} escritos` : 'nenhum escrito ainda')],
  conexao: ['Conexão', ({ estado, final, falhou }) => (falhou ? 'não deu para ler' : estado === 'ligada' ? `conectado${final ? `, número com final ${final}` : ''}`
    : { qr: 'esperando a leitura do QR', conectando: 'conectando', esperando: 'reconectando' }[estado] ?? 'desconectado')],
  abordagem: ['Abordagem', ({ escritos, total, lembrete }) => `${escritos} de ${total} textos escritos, lembrete ${lembrete === 1 ? 'no dia seguinte' : `depois de ${lembrete} dias`}`],
  conversa: ['Conversa', ({ escritos, total }) => (escritos ? `${escritos} de ${total} textos escritos` : 'nenhum texto escrito ainda')],
  precos: ['Preços', ({ escada, mensalidade, entradaPct }) => `de R$ ${escada[0]} até R$ ${escada.at(-1)}, mensalidade R$ ${mensalidade}, entrada de ${entradaPct}%`],
  ritmo: ['Ritmo', ({ primeiroDia, diario, inicio, fim }) => `${primeiroDia} no primeiro dia, ${diario} por dia, das ${inicio}h às ${fim}h`],
  envio: ['Envio', ({ liberado, envioLigado, pausado }) => `${!liberado ? 'ainda não liberado nesta versão' : envioLigado ? 'ligado' : 'desligado'}${pausado ? ', fila pausada' : ''}`],
};
export const resumoDaSecao = (secao, dados) => `${RESUMOS[secao][0]}: ${RESUMOS[secao][1](dados)}`;

// O bloco gravado com os campos da tela por cima; ritmo, cobrança e o resto vão como vieram.
// Ritmo, prazo do lembrete, ensaio e respostas só mudam se a tela mandou o campo; sem ele, vai o que o bloco já tinha.
const ENSAIOS = { ensaioAbertura: 'abertura', ensaioLembrete: 'lembrete', ensaioFollowUp: 'follow-up', ensaioSegunda: 'segunda', ensaioResposta: 'resposta' };
export function comBloco(bloco, { modelo, esforco, conta: c, profundidade, notaMin, avaliacoesMin, exigeCelular, ...ritmo }) {
  const novo = { ...structuredClone(bloco), modelo, esforco, conta: c, busca: { profundidade }, fila: { notaMin, avaliacoesMin, exigeCelular } };
  const poe = (alvo, chave, v) => { if (v !== undefined) alvo[chave] = v; };
  poe(novo.ritmo.whatsapp, 'primeiroDia', ritmo.primeiroDia); poe(novo.ritmo.whatsapp, 'diario', ritmo.diario);
  poe(novo.ritmo.whatsapp.intervalo, 'min', ritmo.intervaloMin); poe(novo.ritmo.whatsapp.intervalo, 'max', ritmo.intervaloMax);
  poe(novo.ritmo.horario, 'inicio', ritmo.inicio); poe(novo.ritmo.horario, 'fim', ritmo.fim);
  poe(novo.dias, 'lembrete', ritmo.lembreteDias);
  poe(novo.cobranca, 'escada', ritmo.escada); poe(novo.cobranca, 'mensalidade', ritmo.mensalidade); poe(novo.cobranca, 'entradaPct', ritmo.entradaPct); poe(novo, 'respostasLigadas', ritmo.respostasLigadas);
  for (const [chave, tipo] of Object.entries(ENSAIOS)) poe(novo.ensaio, tipo, ritmo[chave]);
  return novo;
}

// Cidades: uma por linha, "nome, latitude, longitude". Aceita o par como o Google Maps copia e também com vírgula decimal.
const GRAU = String.raw`(-?\d{1,3}(?:[.,]\d+)?)`;
const CIDADE = new RegExp(String.raw`^(\p{L}(?:.*?[^\s,;])?)(?:\s*[,;]\s*|\s+)${GRAU}\s*[,;\s]\s*${GRAU}$`, 'u');
export const textoDasCidades = (lista) => lista.map((c) => `${c.nome}, ${c.lat}, ${c.lon}`).join('\n');
export function cidadesDoTexto(texto) {
  const cidades = [];
  for (const [i, linha] of texto.split('\n').entries()) {
    if (!linha.trim()) continue;
    const [, nome, lat, lon] = CIDADE.exec(linha.trim()) ?? [];
    if (!nome) return { erro: `Linha ${i + 1}: escreva o nome e os dois números, como "Canoas, -29.9178, -51.1839".` };
    cidades.push({ nome, lat: Number(lat.replace(',', '.')), lon: Number(lon.replace(',', '.')) });
  }
  return { cidades };
}

const emLista = new Intl.ListFormat('pt-BR');

// De que campo destas seções a frase do servidor fala. `null` = não é daqui.
const ERROS_DO_BLOCO = [[/^A profundidade da busca/, 'profundidade'], [/^A nota mínima/, 'notaMin'], [/^As avaliações mínimas/, 'avaliacoesMin'], [/^A exigência de celular/, 'exigeCelular'],
  [/^O modelo da prospecção/, 'modelo'], [/^O esforço da prospecção/, 'esforco'], [/^A conta da prospecção/, 'conta'], [/^O teto do primeiro dia/, 'primeiroDia'], [/^O teto diário/, 'diario'], [/^O intervalo mínimo/, 'intervaloMin'], [/^O intervalo máximo/, 'intervaloMax'], [/^O intervalo \(/, 'intervaloMin'],
  [/^O início do horário/, 'inicio'], [/^O fim do horário/, 'fim'], [/^O horário deve/, 'inicio'], [/^O prazo do lembrete/, 'lembreteDias'], [/^A escada de preço/, 'escada'], [/^A mensalidade/, 'mensalidade'], [/^A entrada \(%\)/, 'entradaPct'], [/^O texto deve ter/, 'texto'], [/^Já existe um nicho/, 'nome']];
export function campoDoErro(frase) {
  const [, oQue, chave] = /^(O campo|A lista) (\w+)/.exec(frase) ?? [];
  if (Object.hasOwn(ROTULOS, chave ?? '')) return { campo: chave, frase: frase.replace(`${oQue} ${chave}`, `${oQue} "${ROTULOS[chave]}"`) };
  return { campo: ERROS_DO_BLOCO.find(([r]) => r.test(frase))?.[1] ?? null, frase };
}

const dia = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });
const AUTORES = { dono: 'por você', importacao: 'importado' };
const quandoFoi = ({ versao, criado, autor }) => [`Versão ${versao}, de ${dia.format(new Date(criado))}`, AUTORES[autor] ?? (autor.startsWith('pendencia:') ? 'pedido do agente' : '')].filter(Boolean).join(', ');

// ---------- peças da tela ----------
const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto !== undefined) e.textContent = texto; return e; };
const botao = (texto, classe = '') => { const b = el('button', `acao ${classe}`.trim(), texto); b.type = 'button'; return b; };
let serie = 0;

// Um campo: rótulo, controle, dica e o lugar do erro dele. `valor()` devolve o que veio do servidor enquanto ninguém mexeu:
// salvar uma seção não reescreve o que a pessoa não tocou. `ler` pode lançar, e a frase aparece aqui.
function campo({ chave, rotulo = ROTULOS[chave], controle, dica, mostrar = (v) => { controle.value = v ?? ''; }, cru = () => controle.value, ler = (v) => v }) {
  const id = `pc-${++serie}`, caixa = el('div', 'campo-m pc-campo'), nome = el('label', '', rotulo), ajuda = el('p', 'pc-dica', dica ?? ''), erro = el('p', 'erro');
  controle.id = id; nome.htmlFor = id; ajuda.id = `${id}-dica`; erro.id = `${id}-erro`; erro.hidden = true; ajuda.hidden = !dica;
  erro.setAttribute('role', 'alert'); controle.setAttribute('aria-describedby', `${ajuda.id} ${erro.id}`);
  caixa.append(nome, controle, ajuda, erro);
  let salvo, antes;
  const falha = (texto) => { erro.textContent = texto ?? ''; erro.hidden = !texto; controle.toggleAttribute('aria-invalid', Boolean(texto)); };
  caixa.addEventListener('input', () => falha());
  const c = {
    chave, caixa, controle, falha,
    por(v) { salvo = v; mostrar(v); antes = cru(); falha(); },
    desfazer: () => c.por(salvo),
    sujo: () => cru() !== antes,
    // O banco mudou por outra seção ou outra aba: acompanha, se ninguém mexeu aqui.
    atualizar(v) { if (!c.sujo() && JSON.stringify(v) !== JSON.stringify(salvo)) c.por(v); },
    valor: () => (c.sujo() ? ler(cru(), salvo) : salvo),
    ajudar(texto) { ajuda.textContent = texto; ajuda.hidden = !texto; },
    focar() { (controle.querySelector('input') ?? controle).focus({ preventScroll: true }); caixa.scrollIntoView({ block: 'center' }); },
  };
  return c;
}
function seletor(opcoes) { const s = el('select'); trocarOpcoes(s, opcoes); return s; }
// Troca as opções sem perder a escolha, se ela ainda existe.
function trocarOpcoes(s, opcoes) {
  const antes = s.value;
  s.replaceChildren(...opcoes.map(([valor, texto]) => { const o = el('option', '', texto); o.value = valor; return o; }));
  if (opcoes.some(([valor]) => valor === antes)) s.value = antes;
}

// A linha que já estava salva volta igual, com os espaços dela: numa expressão, o espaço conta.
const linhas = (texto, salvas) => texto.split('\n').map((l) => (salvas?.includes(l) ? l : l.trim())).filter(Boolean);
function area(classe) { const t = el('textarea', classe); t.rows = 3; t.spellcheck = false; t.autocapitalize = 'off'; return t; }
// Na letra comum, a barra das expressões se confunde com o "l".
const campoDeLista = (c) => { const controle = area(['entra', 'corta'].includes(c.chave) ? 'pc-mono' : ''); return campo({ ...c, controle, mostrar: (v) => { controle.value = (v ?? []).join('\n'); }, ler: linhas }); };
const campoDeCidades = (c) => {
  const controle = area();
  return campo({ ...c, chave: 'cidades', controle, mostrar: (v) => { controle.value = textoDasCidades(v ?? []); },
    ler(v) { const { cidades, erro } = cidadesDoTexto(v); if (erro) throw new Error(erro); return cidades; } });
};

const mexeu = (e) => e.dispatchEvent(new Event('input', { bubbles: true }));
function campoDeTroca(c) {
  const controle = el('button', 'troca'); controle.type = 'button'; controle.setAttribute('role', 'switch');
  const ligada = () => controle.getAttribute('aria-checked') === 'true';
  controle.addEventListener('click', () => { controle.setAttribute('aria-checked', String(!ligada())); mexeu(controle); });
  const f = campo({ ...c, controle, mostrar: (v) => controle.setAttribute('aria-checked', String(v === true)), cru: ligada });
  f.caixa.classList.add('pc-troca');
  return f;
}
// Sem nada gravado, valem as duas: as caixas aparecem marcadas.
const ALVOS = [['sem-site', 'Lojas sem site'], ['site-fraco', 'Lojas com site fraco']];
function campoDeAlvo() {
  const controle = el('div', 'pc-marcas'), caixas = ALVOS.map(([valor, texto]) => {
    const l = el('label'), i = el('input'); i.type = 'checkbox'; i.value = valor; l.append(i, texto); controle.append(l); return i;
  });
  controle.setAttribute('role', 'group'); controle.setAttribute('aria-label', ROTULOS.alvo);
  const marcadas = () => caixas.filter((i) => i.checked).map((i) => i.value);
  return campo({ chave: 'alvo', controle, mostrar: (v) => { for (const i of caixas) i.checked = (v ?? ALVOS.map(([a]) => a)).includes(i.value); }, cru: () => marcadas().join(),
    ler() { const v = marcadas(); if (!v.length) throw new Error('Marque pelo menos uma.'); return v; } });
}

// Campos que se salvam juntos, com botão próprio. `salvar(valores, mudados)` (`mudados`: só os campos em que a pessoa mexeu) devolve o que ficou no servidor (e um aviso, se houver).
// Enquanto salva, só esta forma trava: o que a pessoa digitou nas outras continua lá.
function forma({ campos, rotulo, salvar, aoMudar }) {
  const caixa = el('form', 'pc-forma'), tudo = el('fieldset'), pe = el('div', 'pc-pe'), b = botao(rotulo, 'pri'), desfazer = botao('Desfazer', 'fantasma'), erro = el('p', 'erro');
  b.type = 'submit'; caixa.noValidate = true; erro.hidden = true; erro.setAttribute('role', 'alert'); tudo.tabIndex = -1;
  pe.append(b, desfazer); tudo.append(...campos.map((c) => c.caixa), erro, pe); caixa.append(tudo);
  const f = {
    caixa, tudo, pe, campos,
    sujo: () => campos.some((c) => c.sujo()),
    pintar() { const sujo = f.sujo(); b.disabled = !sujo; desfazer.hidden = !sujo; },
    por(valores) { for (const c of campos) c.por(valores[c.chave]); f.pintar(); },
    atualizar(valores) { for (const c of campos) c.atualizar(valores[c.chave]); },
  };
  const mudou = () => { erro.hidden = true; f.pintar(); aoMudar(); };
  const apontar = (texto) => {
    const { campo: chave, frase } = campoDoErro(texto), c = campos.find((x) => x.chave === chave);
    if (c) { c.falha(frase); c.focar(); } else { erro.textContent = texto; erro.hidden = false; }
  };
  caixa.addEventListener('input', mudou);
  desfazer.addEventListener('click', () => { for (const c of campos) c.desfazer(); mudou(); tudo.focus({ preventScroll: true }); });
  caixa.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (tudo.disabled || !f.sujo()) return;
    const valores = {};
    for (const c of campos) { try { valores[c.chave] = c.valor(); } catch (e) { c.falha(e.message); c.focar(); return; } }
    const mudados = Object.fromEntries(campos.filter((c) => c.sujo()).map((c) => [c.chave, valores[c.chave]]));
    const comFoco = caixa.contains(document.activeElement);
    erro.hidden = true; tudo.disabled = true;
    let feito, falha;
    try { feito = await salvar(valores, mudados); } catch (e) { falha = e.message; }
    tudo.disabled = false;
    if (falha !== undefined) { apontar(falha); return; }
    f.por(feito.valores); aoMudar(); mostrarAviso(feito.aviso ?? 'Salvo', feito.aviso ? { ms: 8000 } : {});
    // Só devolve o foco que o próprio salvar tirou.
    if (comFoco && document.activeElement === document.body) tudo.focus({ preventScroll: true });
  });
  return f;
}

const SECOES = ['roda', 'conexao', 'busca', 'fila', 'nichos', 'previa', 'abordagem', 'conversa', 'precos', 'ritmo', 'envio', 'textos'];
// Estas não esperam o banco: a conexão e o envio lêem a rota deles, e o ritmo é só o bloco.
const SEM_BANCO = new Set(['roda', 'conexao', 'precos', 'ritmo', 'envio']);
// Os três passos moram na Abordagem; argumentos e passagem, na Conversa; o resto, em Textos.
const ABORDAGEM = ['abertura', 'apresentacao', 'follow-up'], CONVERSA = ['argumentos', 'passagem'];
const OUTROS_TEXTOS = Object.keys(NOMES_DOS_TEXTOS).filter((k) => !ABORDAGEM.includes(k) && !CONVERSA.includes(k));

export function montarProspeccao({ raiz, bloco, opcoes, aoMudar, agente, csrf }) {
  const { modelos = [], contas = [], contaPadrao = 'pessoal' } = opcoes.opcoesDaProspeccao ?? {};
  const rota = (acao) => `/api/prospeccao/${encodeURIComponent(agente)}/${acao}`;
  const salvo = { lido: false, falha: '', nichos: [], listas: null, textos: [] }; // o que o banco tem

  // Desligar o fieldset trava tudo o que está dentro sem mexer no `disabled` de cada botão.
  const tudo = el('fieldset', 'af-bloco vidro pc-secoes');
  raiz.replaceChildren(tudo);
  const secoes = Object.fromEntries(SECOES.map((id) => {
    const caixa = el('section', 'pc-secao'), h = el('h2'), b = el('button', 'pc-abrir'), corpo = el('div', 'pc-corpo');
    const noBanco = el('div', 'pc-banco'), espera = el('div', 'pc-espera'); noBanco.hidden = true; espera.hidden = SEM_BANCO.has(id);
    const textos = el('span', 'pc-textos'), resumo = el('span', 'pc-resumo'), falta = el('span', 'pc-falta', 'falta salvar');
    b.type = 'button'; corpo.id = `pc-corpo-${id}`; corpo.hidden = true; falta.hidden = true;
    b.setAttribute('aria-controls', corpo.id); b.setAttribute('aria-expanded', 'false');
    textos.append(el('span', 'pc-titulo', RESUMOS[id][0]), resumo); b.append(textos, falta); h.append(b); caixa.append(h, corpo); tudo.append(caixa);
    const abrir = (sim) => { corpo.hidden = !sim; b.setAttribute('aria-expanded', String(sim)); };
    b.addEventListener('click', () => abrir(corpo.hidden));
    const recado = el('p', 'pc-dica'), tentar = botao('Tentar de novo');
    tentar.addEventListener('click', () => carregar()); espera.append(recado, tentar); corpo.append(espera, noBanco);
    caixa.dataset.secao = id;
    return [id, { corpo, resumo, falta, abrir, noBanco, espera, recado, tentar, formas: [], aoPintar: [] }];
  }));

  // ---------- o bloco do agente: vai no Salvar da página ----------
  const doBloco = {};
  function noBloco(secao, c, valor, pai) {
    doBloco[c.chave] = { ...c, secao }; c.por(valor);
    c.caixa.addEventListener('input', () => { repintar(); aoMudar?.(); });
    if (pai) pai.append(c.caixa); else secoes[secao].espera.before(c.caixa);
  }
  const daTela = () => Object.fromEntries(Object.entries(doBloco).map(([chave, c]) => [chave, c.valor()]));

  const doModelo = (ref) => modelos.find((m) => m.ref === ref);
  const esforcos = (doModelo(bloco.modelo) ?? modelos[0])?.esforcos ?? [];
  const esforcoPadrao = (ref) => doModelo(ref)?.padrao ?? 'high';
  noBloco('roda', campo({ chave: 'modelo', rotulo: 'Modelo', controle: seletor(modelos.map((m) => [m.ref, m.nome])) }), bloco.modelo);
  noBloco('roda', campo({ chave: 'esforco', rotulo: 'Esforço', controle: seletor([['', `o padrão (${ESFORCOS[esforcoPadrao(bloco.modelo)]})`], ...esforcos.map((e) => [e, ESFORCOS[e] ?? e])]), dica: 'Mais esforço pensa mais e demora mais.', ler: (v) => v || null }), bloco.esforco);
  // Conta que saiu do registro continua na lista até a pessoa trocar.
  const sumida = bloco.conta && !contas.includes(bloco.conta) ? [[bloco.conta, `${bloco.conta} (não existe mais)`]] : [];
  noBloco('roda', campo({ chave: 'conta', rotulo: 'Conta do Claude', controle: seletor([['', `a padrão (${contaPadrao})`], ...contas.map((c) => [c, c]), ...sumida]), ler: (v) => v || null }), bloco.conta);

  const inteiro = (min, max) => { const i = el('input'); Object.assign(i, { type: 'number', min, max, step: 1, inputMode: 'numeric' }); return i; };
  const numero = (v) => (v === '' ? null : Number(v));
  noBloco('busca', campo({ chave: 'profundidade', rotulo: 'Quanto procurar em cada cidade', controle: inteiro(1, 20), ler: numero, dica: 'De 1 a 20. Mais alto acha mais lojas e demora mais. Vale ao clicar no Salvar do fim da página.' }), bloco.busca.profundidade);

  noBloco('fila', campo({ chave: 'notaMin', rotulo: 'Nota mínima no Google', controle: Object.assign(inteiro(0, 5), { step: 0.1, inputMode: 'decimal' }), ler: numero }), bloco.fila.notaMin);
  noBloco('fila', campo({ chave: 'avaliacoesMin', rotulo: 'Mínimo de avaliações', controle: inteiro(0, 10000), ler: numero }), bloco.fila.avaliacoesMin);
  noBloco('fila', campoDeTroca({ chave: 'exigeCelular', rotulo: 'Só lojas com celular', dica: 'Estes três valem ao clicar no Salvar do fim da página.' }), bloco.fila.exigeCelular);

  // Abordagem: o prazo do lembrete é do bloco; os três textos entram em montarAbordagem.
  noBloco('abordagem', campo({ chave: 'lembreteDias', rotulo: 'Dias até o lembrete', controle: inteiro(1, 365), ler: numero, dica: 'Quem não respondeu à primeira mensagem recebe o lembrete depois desses dias. Vale ao clicar no Salvar do fim da página.' }), bloco.dias.lembrete);

  // Preços: a tabela que o agente usa na conversa. A escada é a lista de preços do mais alto ao mais baixo.
  const cob = bloco.cobranca;
  noBloco('precos', campo({ chave: 'escada', rotulo: 'Escada de preços (em reais, do mais alto ao mais baixo)', controle: Object.assign(el('input'), { type: 'text', inputMode: 'numeric', autocomplete: 'off' }),
    mostrar: (v) => { doBloco.escada.controle.value = v.join(', '); }, ler: (v) => v.split(/[\s,;]+/).filter(Boolean).map(Number),
    dica: 'Ele começa no primeiro valor e só desce quando precisa. Separe por vírgula, por exemplo 997, 847, 767. Vale ao clicar no Salvar do fim da página.' }), cob.escada);
  noBloco('precos', campo({ chave: 'mensalidade', rotulo: 'Mensalidade (em reais)', controle: inteiro(0, 100000), ler: numero }), cob.mensalidade);
  noBloco('precos', campo({ chave: 'entradaPct', rotulo: 'Entrada (% do valor)', controle: inteiro(1, 100), ler: numero, dica: 'A parte paga para começar o site.' }), cob.entradaPct);

  // Ritmo: só o WhatsApp; o do Instagram segue como está.
  const r = bloco.ritmo;
  noBloco('ritmo', campo({ chave: 'primeiroDia', rotulo: 'Mensagens no primeiro dia', controle: inteiro(1, 200), ler: numero, dica: 'O teto de quem está começando. Vale ao clicar no Salvar do fim da página.' }), r.whatsapp.primeiroDia);
  noBloco('ritmo', campo({ chave: 'diario', rotulo: 'Mensagens por dia', controle: inteiro(1, 200), ler: numero }), r.whatsapp.diario);
  noBloco('ritmo', campo({ chave: 'intervaloMin', rotulo: 'Espera mínima entre mensagens (minutos)', controle: inteiro(1, 120), ler: numero }), r.whatsapp.intervalo.min);
  noBloco('ritmo', campo({ chave: 'intervaloMax', rotulo: 'Espera máxima entre mensagens (minutos)', controle: inteiro(1, 120), ler: numero, dica: 'Cada espera é sorteada entre a mínima e a máxima.' }), r.whatsapp.intervalo.max);
  noBloco('ritmo', campo({ chave: 'inicio', rotulo: 'Começa às (hora)', controle: inteiro(0, 24), ler: numero }), r.horario.inicio);
  noBloco('ritmo', campo({ chave: 'fim', rotulo: 'Termina às (hora)', controle: inteiro(0, 24), ler: numero, dica: 'Fora desse horário nada sai.' }), r.horario.fim);

  // Envio: o ensaio e as respostas são do bloco; o interruptor tem rota própria (montarEnvio).
  const ensaio = el('fieldset', 'pc-grupo'), legenda = el('legend', '', 'Ensaio'), sobreEnsaio = el('p', 'pc-dica', 'Em ensaio, a mensagem não sai: vira um pedido para você aprovar no sino.');
  ensaio.append(legenda, sobreEnsaio); secoes.envio.espera.before(ensaio);
  const TIPOS_DO_ENSAIO = [['ensaioAbertura', 'Primeira mensagem'], ['ensaioLembrete', 'Lembrete'], ['ensaioFollowUp', 'Retomada da conversa'], ['ensaioSegunda', 'Apresentação (2ª mensagem)'], ['ensaioResposta', 'Respostas']];
  for (const [chave, rotulo] of TIPOS_DO_ENSAIO) noBloco('envio', campoDeTroca({ chave, rotulo }), bloco.ensaio[ENSAIOS[chave]], ensaio);
  noBloco('envio', campoDeTroca({ chave: 'respostasLigadas', rotulo: 'Respostas automáticas', dica: 'O agente prepara a resposta de quem escreve de volta. Vale ao clicar no Salvar do fim da página.' }), bloco.respostasLigadas);

  // ---------- o que mora no banco ----------
  // Uma gravação por vez, e cada uma manda só o que mudou: o servidor junta com o que está no banco.
  let fila = Promise.resolve();
  const naFila = (fazer) => { const r = fila.then(fazer); fila = r.catch(() => {}); return r; };
  const salvarListas = (_todas, listas) => naFila(async () => {
    ({ listas: salvo.listas } = await enviar(rota('listas'), csrf, { listas })); repintar();
    return { valores: salvo.listas };
  });
  const doNicho = (slug) => salvo.nichos.find((n) => n.slug === slug);
  const salvarNicho = (slug, mudancas, estado) => naFila(async () => {
    const { nicho } = await enviar(rota('nicho'), csrf, { nicho: { ...(slug && { slug }), ...mudancas }, ...(estado && { estado }) });
    salvo.nichos = doNicho(nicho.slug) ? salvo.nichos.map((n) => (n.slug === nicho.slug ? nicho : n)) : [...salvo.nichos, nicho];
    repintar();
    return { valores: nicho };
  });
  function porForma(secao, f, valores) { secoes[secao].formas.push(f); f.por(valores); return f; }

  const nomeNaLista = (n) => `${n.nome}${n.canal === 'instagram' ? ' no Instagram' : ''}${n.estado === 'ativo' ? '' : ` (${n.estado})`}`;
  // Um nicho por vez, escolhido na lista. A forma de cada um fica na página depois de aberta: trocar de nicho não perde nada.
  function porNicho(secao, criar) {
    const caixa = el('div', 'pc-por-nicho'), vazio = el('p', 'pc-dica', 'Nenhum nicho ainda. Crie o primeiro na seção Nichos.');
    const qual = campo({ chave: 'qual', rotulo: 'Nicho', controle: seletor([]) }), lugar = el('div'), formas = new Map();
    caixa.append(vazio, qual.caixa, lugar); secoes[secao].noBanco.append(caixa);
    const mostrar = () => {
      const slug = qual.controle.value;
      if (slug && !formas.has(slug)) { const f = criar(slug); formas.set(slug, f); lugar.append(f.caixa); porForma(secao, f, doNicho(slug)); }
      for (const [k, f] of formas) { f.caixa.hidden = k !== slug; f.atualizar(doNicho(k)); f.aoPintar(doNicho(k)); }
    };
    const pintar = () => {
      const { nichos } = salvo, antes = qual.controle.value;
      vazio.hidden = nichos.length > 0; qual.caixa.hidden = !nichos.length;
      trocarOpcoes(qual.controle, nichos.map((n) => [n.slug, `${nomeNaLista(n)}${formas.get(n.slug)?.sujo() ? ', falta salvar' : ''}`]));
      if (!doNicho(antes)) qual.controle.value = (nichos.find((n) => n.estado === 'ativo') ?? nichos[0])?.slug ?? '';
      mostrar();
    };
    qual.controle.addEventListener('change', mostrar);
    secoes[secao].aoPintar.push(pintar);
  }

  function montarBusca() {
    const cidades = campoDeCidades({ rotulo: 'Cidades do agente', dica: 'Uma por linha: nome, latitude e longitude. No Google Maps, o botão direito na cidade copia os dois números.' });
    const f = porForma('busca', forma({ campos: [cidades], rotulo: 'Salvar cidades', salvar: salvarListas, aoMudar: repintar }), salvo.listas);
    secoes.busca.noBanco.append(f.caixa);
    secoes.busca.aoPintar.push(() => f.atualizar(salvo.listas));
    porNicho('busca', (slug) => {
      const daqui = campoDeCidades({ rotulo: 'Cidades deste nicho' }), propria = el('p', 'pc-dica');
      const nova = forma({ campos: [campoDeLista({ chave: 'buscas', dica: 'Uma busca por linha, como você digitaria no Google Maps.' }), daqui], rotulo: 'Salvar este nicho', salvar: (_todos, mudados) => salvarNicho(slug, mudados), aoMudar: repintar });
      nova.caixa.prepend(propria);
      nova.aoPintar = (n) => {
        const total = salvo.listas.cidades.length, propriaDoNicho = n.profundidade !== undefined;
        propria.hidden = !propriaDoNicho; propria.textContent = propriaDoNicho ? `Neste nicho, quanto procurar é ${n.profundidade}, não o valor do agente.` : '';
        daqui.ajudar(daqui.controle.value.trim() ? 'Este nicho procura só nestas.' : total === 0 ? 'Vazio, e o agente também não tem cidade: assim não dá para buscar.'
          : total === 1 ? 'Vazio: usa a cidade do agente.' : `Vazio: usa as ${total} cidades do agente.`);
      };
      return nova;
    });
  }

  function montarFila() {
    const f = porForma('fila', forma({ campos: [
      campoDeLista({ chave: 'regiao', dica: 'Uma por linha. Loja de outra cidade fica de fora. Vazio aceita qualquer uma.' }),
      campoDeLista({ chave: 'franquias', dica: 'Um nome por linha, como "Rede Exemplo".' }),
      campoDeLista({ chave: 'ignorar', dica: 'Um trecho por linha. A loja que tiver o trecho no nome é pulada.' }),
    ], rotulo: 'Salvar listas', salvar: salvarListas, aoMudar: repintar }), salvo.listas);
    secoes.fila.noBanco.append(f.caixa);
    secoes.fila.aoPintar.push(() => f.atualizar(salvo.listas));
    porNicho('fila', (slug) => {
      const propria = el('p', 'pc-dica');
      const nova = forma({ campos: [
        campoDeLista({ chave: 'entra', dica: 'Uma palavra por linha, como mármore. Entra a loja que tiver uma delas na categoria ou no nome.' }),
        campoDeLista({ chave: 'corta', dica: 'Uma palavra por linha, como lápide. A loja que tiver uma delas fica de fora.' }), campoDeAlvo(),
      ], rotulo: 'Salvar este nicho', salvar: (_todos, mudados) => salvarNicho(slug, mudados), aoMudar: repintar });
      nova.caixa.prepend(propria);
      nova.aoPintar = (n) => {
        const limites = [n.notaMin !== undefined && `nota ${String(n.notaMin).replace('.', ',')}`, n.avaliacoesMin !== undefined && conta(n.avaliacoesMin, 'avaliação', 'avaliações'),
          n.exigeCelular !== undefined && (n.exigeCelular ? 'só com celular' : 'com ou sem celular')].filter(Boolean);
        propria.hidden = !limites.length; propria.textContent = limites.length ? `Este nicho tem limites próprios: ${limites.join(', ')}.` : '';
      };
      return nova;
    });
  }

  const CANAIS = [['whatsapp', 'WhatsApp'], ['instagram', 'Instagram']];
  const ESTADOS = { ativo: 'Ativo', pausado: 'Pausado', rascunho: 'Rascunho' };
  const texto = () => { const i = el('input'); i.autocomplete = 'off'; return i; };
  const campoDoNome = () => campo({ chave: 'nome', controle: Object.assign(texto(), { maxLength: 60 }), ler: (v) => v.trim() });
  const campoDoCanal = () => campo({ chave: 'canal', controle: seletor(CANAIS) });
  function montarNichos() {
    const { noBanco, aoPintar } = secoes.nichos, lista = el('ul', 'linhas'), feitas = new Map();
    function linha(slug) {
      const li = el('li'), topo = el('div', 'linha fixa'), textos = el('span', 'txt'), nome = el('strong'), detalhe = el('small'), editar = botao('Editar', 'fantasma'), trocar = botao(''), erro = el('p', 'erro');
      erro.hidden = true; erro.setAttribute('role', 'alert'); editar.setAttribute('aria-expanded', 'false');
      const f = porForma('nichos', forma({ campos: [campoDoNome(), campoDoCanal(), campo({ chave: 'link', controle: Object.assign(texto(), { type: 'url', placeholder: 'https://' }), dica: 'Um site que ele vai mostrar como exemplo quando o envio de mensagens for ligado. Pode ficar vazio.', ler: (v) => v.trim() || null })],
        rotulo: 'Salvar nicho', salvar: (_todos, mudados) => salvarNicho(slug, mudados), aoMudar: repintar }), doNicho(slug));
      f.caixa.hidden = true;
      editar.addEventListener('click', () => { f.caixa.hidden = !f.caixa.hidden; editar.setAttribute('aria-expanded', String(!f.caixa.hidden)); });
      trocar.addEventListener('click', async () => {
        if (trocar.getAttribute('aria-disabled') === 'true') return;
        trocar.setAttribute('aria-disabled', 'true'); erro.hidden = true;
        try { await salvarNicho(slug, {}, doNicho(slug).estado === 'ativo' ? 'pausado' : 'ativo'); }
        catch (e) { erro.textContent = e.message; erro.hidden = false; }
        trocar.removeAttribute('aria-disabled');
      });
      textos.append(nome, detalhe); topo.append(textos, editar, trocar); li.append(topo, erro, f.caixa); lista.append(li);
      return (n) => {
        f.atualizar(n);
        nome.textContent = n.nome; detalhe.textContent = `${ESTADOS[n.estado]}, ${CANAIS.find(([c]) => c === n.canal)?.[1] ?? n.canal}`;
        trocar.textContent = n.estado === 'ativo' ? 'Pausar' : 'Ativar';
        for (const b of [editar, trocar]) b.setAttribute('aria-label', `${b.textContent} ${n.nome}`);
      };
    }
    const novo = botao('Novo nicho'), vazio = { canal: 'whatsapp', nome: '', buscas: [], entra: [] };
    const abrirNovo = (sim) => { f.caixa.hidden = !sim; novo.setAttribute('aria-expanded', String(sim)); };
    const f = porForma('nichos', forma({ campos: [campoDoNome(), campoDoCanal(), campoDeLista({ chave: 'buscas', dica: 'Uma busca por linha, como você digitaria no Google Maps.' }),
      campoDeLista({ chave: 'entra', dica: 'Uma palavra por linha, como ração. Entra a loja que tiver uma delas na categoria ou no nome.' })],
    rotulo: 'Criar nicho', aoMudar: repintar,
    async salvar(v) { await salvarNicho(null, v, 'ativo'); abrirNovo(false); novo.focus(); return { valores: vazio, aviso: 'Nicho criado e ativo. As cidades ficam em Busca.' }; } }), vazio);
    f.caixa.classList.add('pc-novo'); abrirNovo(false);
    novo.addEventListener('click', () => { abrirNovo(f.caixa.hidden); if (!f.caixa.hidden) f.campos[0].focar(); });
    noBanco.append(lista, novo, f.caixa);
    aoPintar.push(() => { for (const n of salvo.nichos) { if (!feitas.has(n.slug)) feitas.set(n.slug, linha(n.slug)); feitas.get(n.slug)(n); } });
  }

  // Prévia: o que o lembrete mostra. O molde vem do chat (um rascunho novo), aqui só se escolhe usar o print ou não.
  function montarPrevia() {
    const salvarPrevia = (slug, previa) => naFila(async () => {
      const { nicho } = await enviar(rota('previa'), csrf, { nicho: slug, previa });
      salvo.nichos = salvo.nichos.map((n) => (n.slug === nicho.slug ? nicho : n)); repintar();
      return { valores: nicho };
    });
    porNicho('previa', (slug) => {
      const escolha = campo({ chave: 'previa', rotulo: 'O que o lembrete mostra', controle: seletor([['nada', 'Sem prévia (o lembrete leva o link)'], ['print', 'Print do site']]) });
      const molde = el('p', 'pc-dica'), ver = botao('Ver o print de amostra', 'fantasma'), foto = el('img', 'pc-amostra');
      foto.alt = 'Print de amostra da prévia'; foto.hidden = true; ver.type = 'button';
      ver.addEventListener('click', () => {
        if (!foto.hidden) { foto.hidden = true; ver.textContent = 'Ver o print de amostra'; return; }
        foto.onerror = () => { foto.hidden = true; ver.textContent = 'Ver o print de amostra'; mostrarAviso('Não deu para gerar o print de amostra agora.'); };
        foto.src = `${rota('previa/amostra')}?nicho=${encodeURIComponent(slug)}&t=${Date.now()}`; foto.hidden = false; ver.textContent = 'Esconder o print de amostra';
      });
      const nova = forma({ campos: [escolha], rotulo: 'Salvar prévia', salvar: (v) => salvarPrevia(slug, v.previa), aoMudar: repintar });
      nova.caixa.prepend(molde); nova.pe.append(ver); nova.caixa.append(foto);
      nova.aoPintar = (n) => {
        molde.textContent = n.molde ? `Molde: ${n.molde}. Para trocar, peça um nicho novo no chat.` : 'Este nicho não tem molde. Peça no chat para escolher um.';
        ver.hidden = !n.molde; if (!n.molde) foto.hidden = true;
        for (const o of escolha.controle.options) if (o.value === 'print') o.disabled = !n.molde;
      };
      return nova;
    });
  }

  function montarTextos() {
    const lista = el('ul', 'linhas');
    secoes.textos.noBanco.append(el('p', 'pc-dica', 'Ficam guardados aqui. Ele começa a usar estes textos quando o envio de mensagens for ligado.'), lista);
    for (const chave of OUTROS_TEXTOS) lista.append(linhaDeTexto(chave, NOMES_DOS_TEXTOS[chave], 'textos'));
  }
  function montarConversa() {
    const lista = el('ul', 'linhas');
    secoes.conversa.noBanco.append(el('p', 'pc-dica', 'Argumentos que o agente pode usar para convencer; ele escolhe quando usar. A passagem diz quando ele para de responder e chama você.'), lista);
    for (const chave of CONVERSA) lista.append(linhaDeTexto(chave, NOMES_DOS_TEXTOS[chave], 'conversa'));
  }
  function montarAbordagem() {
    const passos = el('ol', 'pc-passos'), lista = el('ul', 'linhas');
    passos.append(el('li', '', 'Primeiro, o “Oi, tudo bem?”.'), el('li', '', 'Quando ela responde, ou no dia útil seguinte, a apresentação com a prévia.'), el('li', '', 'Se ela viu o exemplo e não escreveu, uma retomada no dia seguinte.'));
    secoes.abordagem.noBanco.append(lista);
    secoes.abordagem.corpo.prepend(passos);
    for (const chave of ABORDAGEM) lista.append(linhaDeTexto(chave, NOMES_DOS_TEXTOS[chave], 'abordagem'));
  }
  // Cada gravação é uma versão nova, então duas abas nunca apagam uma à outra: a segunda avisa que houve uma no meio.
  function linhaDeTexto(chave, nome, secao) {
    const li = el('li'), abrir = el('button', 'linha'), rotulo = el('span', 'txt'), quando = el('small'), corpo = el('div', 'pc-texto');
    const espera = el('div', 'pc-espera'), recado = el('p', 'pc-dica'), tentar = botao('Tentar de novo'), pronto = el('div');
    const antigas = campo({ chave: 'versao', rotulo: 'Versões anteriores', controle: seletor([]) }), antiga = el('div'), sobre = el('p', 'pc-dica'), conteudo = el('pre', 'pc-antigo'), voltar = botao('Voltar a esta'), porque = el('p', 'pc-dica', 'Salve ou desfaça a sua mudança antes de voltar.');
    let versao = 0, pedida = 0, vista = null;
    abrir.type = 'button'; abrir.setAttribute('aria-expanded', 'false'); corpo.hidden = true; pronto.hidden = true; antiga.hidden = true; conteudo.tabIndex = 0;
    const gravado = () => salvo.textos.find((t) => t.chave === chave);
    const ler = async (v) => (await pegar(rota(`texto?${new URLSearchParams({ chave, ...(v && { versao: v }) })}`))).texto;
    const guardar = (t) => {
      const { texto: _texto, ...resumoDele } = t;
      versao = t.versao; salvo.textos = [...salvo.textos.filter((x) => x.chave !== chave), resumoDele];
      trocarOpcoes(antigas.controle, [['', 'Escolha uma para ver'], ...Array.from({ length: versao - 1 }, (_, i) => [String(versao - 1 - i), `Versão ${versao - 1 - i}`])]);
      repintar();
    };
    const f = porForma(secao, forma({ campos: [campo({ chave: 'texto', rotulo: 'Texto', controle: Object.assign(area(), { spellcheck: true }) })], rotulo: 'Salvar versão nova', aoMudar: repintar,
      salvar: (v) => naFila(async () => {
        const antes = versao, { texto: t } = await enviar(rota('texto'), csrf, { chave, texto: v.texto });
        guardar(t);
        return { valores: t, ...(t.versao > antes + 1 && { aviso: `A versão ${t.versao - 1} foi salva em outro lugar enquanto você editava. Ela está em Versões anteriores.` }) };
      }) }), { texto: '' });
    async function carregarTexto() {
      espera.hidden = false; pronto.hidden = true; recado.textContent = 'Carregando…'; tentar.hidden = true;
      try { if (gravado()) { const t = await ler(); guardar(t); f.por(t); } espera.hidden = true; pronto.hidden = false; }
      catch (e) { recado.textContent = `Não deu para ler este texto. ${e.message}`; tentar.hidden = false; }
    }
    tentar.addEventListener('click', carregarTexto);
    abrir.addEventListener('click', () => {
      corpo.hidden = !corpo.hidden; abrir.setAttribute('aria-expanded', String(!corpo.hidden));
      if (!corpo.hidden && pronto.hidden && (espera.hidden || !tentar.hidden)) carregarTexto();
    });
    // Só a última escolhida desenha.
    antigas.controle.addEventListener('change', async () => {
      const v = antigas.controle.value, minha = ++pedida;
      antiga.hidden = true; vista = null; antigas.falha();
      if (!v) return;
      try {
        const t = await ler(v);
        if (minha !== pedida) return;
        vista = t; sobre.textContent = quandoFoi(t); conteudo.textContent = t.texto; antiga.hidden = false;
      } catch (e) { if (minha === pedida) antigas.falha(e.message); }
    });
    voltar.addEventListener('click', async () => {
      const de = vista.versao;
      voltar.disabled = f.tudo.disabled = true; antigas.falha();
      try {
        const { texto: t } = await naFila(() => enviar(rota('texto'), csrf, { chave, voltarPara: de }));
        f.por(t); antigas.controle.value = ''; antiga.hidden = true; vista = null; pedida++; guardar(t);
        mostrarAviso(`Voltou ao texto da versão ${de}`); f.tudo.disabled = false; f.tudo.focus({ preventScroll: true });
      } catch (e) { antigas.falha(e.message); }
      f.tudo.disabled = false; repintar();
    });
    rotulo.append(el('strong', '', nome), quando); abrir.append(rotulo);
    antiga.append(sobre, conteudo, voltar, porque); espera.append(recado, tentar); espera.hidden = true;
    pronto.append(f.caixa, antigas.caixa, antiga); corpo.append(espera, pronto); li.append(abrir, corpo);
    secoes[secao].aoPintar.push(() => {
      const g = gravado();
      quando.textContent = g ? quandoFoi(g) : 'Ainda não escrito';
      antigas.caixa.hidden = versao < 2; voltar.disabled = f.sujo() || f.tudo.disabled; porque.hidden = !f.sujo();
    });
    return li;
  }

  // ---------- o que está na tela ----------
  function resumo(id) {
    const tela = daTela();
    if (id === 'conexao') return ligacao;
    if (id === 'ritmo') return { primeiroDia: tela.primeiroDia ?? 0, diario: tela.diario ?? 0, inicio: tela.inicio ?? 0, fim: tela.fim ?? 0 };
    if (id === 'envio') return controle && { liberado: controle.liberado, envioLigado: controle.envioLigado, pausado: controle.pausado };
    if (id === 'roda') return { modelo: doModelo(tela.modelo)?.nome ?? tela.modelo, esforco: tela.esforco ?? esforcoPadrao(tela.modelo), conta: tela.modelo === 'claude-code' ? tela.conta : null };
    if (id === 'precos') return { escada: tela.escada?.length ? tela.escada : cob.escada, mensalidade: tela.mensalidade ?? cob.mensalidade, entradaPct: tela.entradaPct ?? cob.entradaPct };
    if (!salvo.lido) return null;
    const { nichos, listas, textos } = salvo, ativos = nichos.filter((n) => n.estado === 'ativo');
    if (id === 'busca') return { nome: ativos[0]?.nome, cidades: ativos.length ? (ativos[0].cidades.length || listas.cidades.length) : 0, outros: ativos.length - 1 };
    if (id === 'fila') return { notaMin: tela.notaMin ?? 0, avaliacoesMin: tela.avaliacoesMin ?? 0, regiao: listas.regiao.length };
    if (id === 'previa') return { print: nichos.filter((n) => n.previa === 'print').length, total: nichos.length };
    if (id === 'nichos') return Object.fromEntries(['ativo', 'pausado', 'rascunho'].map((e) => [e, nichos.filter((n) => n.estado === e).length]));
    const escritos = (chaves) => textos.filter((t) => chaves.includes(t.chave)).length;
    if (id === 'abordagem') return { escritos: escritos(ABORDAGEM), total: ABORDAGEM.length, lembrete: tela.lembreteDias ?? 1 };
    if (id === 'conversa') return { escritos: escritos(CONVERSA), total: CONVERSA.length };
    return { escritos: escritos(OUTROS_TEXTOS), total: OUTROS_TEXTOS.length };
  }
  function repintar() {
    for (const id of SECOES) {
      const s = secoes[id], dados = resumo(id);
      s.resumo.textContent = dados ? resumoDaSecao(id, dados).slice(RESUMOS[id][0].length + 2) : salvo.falha && !SEM_BANCO.has(id) ? 'não deu para ler' : 'lendo…';
      s.espera.hidden = SEM_BANCO.has(id) || salvo.lido; s.noBanco.hidden = !salvo.lido;
      s.recado.textContent = salvo.falha ? `Não deu para ler o que está salvo. ${salvo.falha}` : 'Carregando…'; s.tentar.hidden = !salvo.falha;
      if (salvo.lido) for (const pintar of s.aoPintar) pintar();
      s.falta.hidden = !s.formas.some((f) => f.sujo());
    }
    const modelo = doModelo(daTela().modelo);
    doBloco.modelo.ajudar(modelo?.temChave === false ? 'Este não roda ainda: falta a chave do DeepSeek no servidor.' : '');
    doBloco.conta.caixa.hidden = modelo?.ref !== 'claude-code';
  }

  // ---------- Conexão: o celular do agente ----------
  let ligacao = null; // { estado, final } da rota; { falhou } se a leitura falhou
  const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
  function montarConexao() {
    const { corpo } = secoes.conexao;
    const estado = el('p', 'pc-estado'), dica = el('p', 'pc-dica'), erro = el('p', 'erro'), acoes = el('div', 'pc-pe');
    const conectar = botao('Conectar', 'pri'), sair = botao('Desconectar', 'fantasma');
    erro.hidden = true; erro.setAttribute('role', 'alert'); estado.setAttribute('role', 'status');
    // A imagem só existe enquanto há QR para ler.
    let qr = null;
    acoes.append(conectar, sair); corpo.append(estado, dica, erro, acoes);
    const FRASES = { qr: 'Esperando você ler o QR no celular.', conectando: 'Conectando…', esperando: 'Reconectando…', parada: 'Desconectado.' };
    let urlDoQr = '', textoDoQr = '', ronda = 0, certeza = false;
    const esconderQr = () => { textoDoQr = ''; if (urlDoQr) { URL.revokeObjectURL(urlDoQr); urlDoQr = ''; } qr?.remove(); qr = null; };
    function pintar() {
      const e = ligacao?.estado, aberta = ['qr', 'conectando', 'esperando'].includes(e);
      estado.textContent = !ligacao ? 'Lendo…' : ligacao.falhou ? 'Não deu para ler a conexão.' : e === 'ligada' ? `Conectado${ligacao.final ? `, número com final ${ligacao.final}` : ''}.` : FRASES[e] ?? 'Desconectado.';
      conectar.hidden = Boolean(ligacao) && !ligacao.falhou && (e === 'ligada' || aberta); conectar.textContent = ligacao?.falhou ? 'Tentar de novo' : 'Conectar';
      sair.hidden = !(e === 'ligada' || aberta); sair.textContent = aberta ? 'Cancelar' : 'Desconectar'; certeza = false;
      dica.textContent = e === 'qr' ? 'No celular: WhatsApp, Aparelhos conectados, Conectar um aparelho.' : dica.dataset.fixa ?? '';
      if (e !== 'qr') esconderQr();
      repintar();
    }
    async function lerQr() {
      try {
        const r = await fetch(rota('conexao/qr'), { cache: 'no-store' });
        if (!r.ok) return;
        const svg = await r.text();
        if (svg === textoDoQr) return;
        esconderQr(); textoDoQr = svg; urlDoQr = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        qr = el('img', 'pc-qr'); Object.assign(qr, { src: urlDoQr, alt: 'QR para ler no celular', width: 240, height: 240 }); estado.after(qr);
      } catch { /* o QR vem na próxima volta */ }
    }
    async function ler() {
      try { ligacao = await pegar(rota('conexao')); erro.hidden = true; if (ligacao.estado === 'qr') await lerQr(); }
      catch (e) { ligacao = { falhou: true }; erro.textContent = e.message; erro.hidden = false; }
      pintar();
    }
    // Enquanto espera o celular, relê de 2 em 2 segundos, por até 3 minutos.
    async function seguir() {
      const minha = ++ronda;
      for (let i = 0; i < 90 && minha === ronda; i++) {
        await ler();
        if (!['qr', 'conectando', 'esperando'].includes(ligacao?.estado)) return;
        await dormir(2000);
      }
    }
    conectar.addEventListener('click', async () => {
      conectar.disabled = true; erro.hidden = true; dica.dataset.fixa = ''; ronda++;
      if (ligacao?.falhou) { await ler(); conectar.disabled = false; if (ligacao?.estado && ligacao.estado !== 'parada') seguir(); return; }
      estado.textContent = 'Conectando…';
      try { ligacao = await enviar(rota('conectar'), csrf, {}); pintar(); seguir(); }
      catch (e) { erro.textContent = e.message; erro.hidden = false; await ler(); }
      conectar.disabled = false;
    });
    sair.addEventListener('click', async () => {
      const cancelando = sair.textContent === 'Cancelar';
      if (!cancelando && !certeza) { certeza = true; sair.textContent = 'Desconectar mesmo?'; setTimeout(() => { if (certeza) { certeza = false; sair.textContent = 'Desconectar'; } }, 5000); return; }
      sair.disabled = true; erro.hidden = true; ronda++;
      try {
        const { celular } = await enviar(rota('desconectar'), csrf, {});
        ligacao = { estado: 'parada', final: null };
        dica.dataset.fixa = celular ? '' : 'O aparelho pode continuar na lista do celular. Tire por lá, em Aparelhos conectados.';
        pintar(); mostrarAviso('Desconectado');
      } catch (e) { erro.textContent = e.message; erro.hidden = false; }
      sair.disabled = false;
    });
    ler().then(() => { if (['qr', 'conectando', 'esperando'].includes(ligacao?.estado)) seguir(); });
  }

  // ---------- Envio: o interruptor ----------
  let controle = null; // { envioLigado, liberado, pausado, ... }
  function montarEnvio() {
    const botaoDeTroca = el('button', 'troca'); botaoDeTroca.type = 'button'; botaoDeTroca.setAttribute('role', 'switch');
    const c = campo({ chave: 'envio', rotulo: 'Enviar mensagens', controle: botaoDeTroca, mostrar: (v) => botaoDeTroca.setAttribute('aria-checked', String(v === true)), cru: () => botaoDeTroca.getAttribute('aria-checked') === 'true' });
    c.caixa.classList.add('pc-troca');
    const tentar = botao('Tentar de novo'); tentar.hidden = true; c.caixa.append(tentar);
    const pintar = () => {
      if (controle) {
        c.por(controle.envioLigado); botaoDeTroca.disabled = !controle.liberado;
        c.ajudar(controle.liberado ? (controle.envioLigado ? 'Ligado: as mensagens aprovadas saem.' : 'Desligado: nada sai.') : 'O envio ainda não foi liberado nesta versão.');
      }
      tentar.hidden = Boolean(controle); repintar();
    };
    async function ler() {
      try { controle = await pegar(rota('controle')); c.falha(); } catch (e) { botaoDeTroca.disabled = true; c.ajudar(''); c.falha(`Não deu para ler o estado do envio. ${e.message}`); }
      pintar();
    }
    tentar.addEventListener('click', ler);
    botaoDeTroca.addEventListener('click', async () => {
      if (!controle?.liberado) return;
      botaoDeTroca.disabled = true; c.falha();
      try { controle = await enviar(rota('controle'), csrf, { envioLigado: !controle.envioLigado }); mostrarAviso(controle.envioLigado ? 'Envio ligado' : 'Envio desligado'); }
      catch (e) { c.falha(e.message); }
      pintar();
    });
    // O campo entra antes do ensaio, no alto da seção.
    secoes.envio.corpo.prepend(c.caixa);
    c.ajudar('Lendo…'); botaoDeTroca.disabled = true;
    ler();
  }

  async function carregar() {
    raiz.setAttribute('aria-busy', 'true'); salvo.falha = ''; repintar();
    try { const { nichos, listas, textos } = await pegar(rota('config')); Object.assign(salvo, { lido: true, nichos, listas, textos }); montarBusca(); montarFila(); montarNichos(); montarPrevia(); montarAbordagem(); montarConversa(); montarTextos(); }
    catch (e) { salvo.falha = e.message; }
    raiz.removeAttribute('aria-busy'); repintar();
  }
  montarConexao(); montarEnvio();
  carregar();

  return {
    // Vai no salvar do agente: só o bloco. Nichos, listas e textos têm botão e rota próprios.
    estado: () => ({ prospeccao: comBloco(bloco, daTela()) }),
    mostrar: (sim) => { raiz.hidden = !sim; },
    travar: (sim) => { tudo.disabled = sim; },
    // O que dizer depois do Salvar da página, se alguma seção ainda tem mudança com botão próprio.
    falta() {
      const onde = SECOES.filter((id) => secoes[id].formas.some((f) => f.sujo())).map((id) => RESUMOS[id][0]);
      return onde.length ? `Salvo. Ainda falta salvar em ${emLista.format(onde)}.` : '';
    },
    // A recusa do Salvar da página que fala de um campo daqui: vai para ele e devolve true.
    apontar(texto) {
      const { campo: chave, frase } = campoDoErro(texto), c = doBloco[chave];
      if (!c) return false;
      secoes[c.secao].abrir(true); c.falha(frase); c.focar();
      return true;
    },
  };
}
