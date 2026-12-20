// Configurar da Prospecção: quatro linhas (WhatsApp, Envio, Nichos, Preços) e o Avançado fechado. O bloco do agente
// (ritmo, preços, ensaio, modelo, fila, busca, lembrete) vai no Salvar da página, por `estado()`; a conexão, o envio, os
// nichos, as listas e o print têm rota própria. Nome de nicho e lista são dado: entram por textContent ou value, nunca
// como HTML. Os textos das mensagens e o nicho novo são pela conversa do agente.
import { enviar, pegar } from './agente-api.mjs';
import { mostrarAviso } from './toast.mjs';
import { NOMES_DO_ESFORCO as ESFORCOS, seletorNoFormulario } from './seletor-modelo.mjs';
// O nome de cada campo na tela: o rótulo dele e o que a frase de erro do servidor passa a dizer no lugar da chave.
const ROTULOS = {
  nome: 'Nome do nicho', canal: 'Por onde ele fala', link: 'Link de exemplo', buscas: 'O que procurar no Maps', cidades: 'Cidades',
  entra: 'Quem entra na fila', corta: 'Quem fica de fora', alvo: 'Que lojas valem',
  regiao: 'Cidades que entram na fila', franquias: 'Franquias que ele pula', ignorar: 'Outros nomes que ele pula',
};

const conta = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const RESUMOS = {
  envio: ['Envio', ({ ligado, liberado }) => (!liberado ? 'ainda não liberado nesta versão' : ligado ? 'abrindo conversas novas' : 'conversas novas pausadas')],
  precos: ['Preços', ({ escada, mensalidade, entradaPct }) => `${escada.length > 1 ? `de R$ ${escada[0]} até R$ ${escada.at(-1)}` : `R$ ${escada[0]}`}, mensalidade R$ ${mensalidade}, entrada de ${entradaPct}%`],
  nichos: ['Nichos', ({ ativo, pausado, rascunho }) => (ativo + pausado + rascunho === 0 ? 'nenhum ainda'
    : [ativo ? conta(ativo, 'ativo', 'ativos') : 'nenhum ativo', pausado && conta(pausado, 'pausado', 'pausados'), rascunho && `${rascunho} esperando aprovação`].filter(Boolean).join(', '))],
};
export const semTitulo = (secao, dados) => { const t = RESUMOS[secao][1](dados); return t[0].toUpperCase() + t.slice(1); };

// O bloco gravado com os campos da tela por cima; o que a tela não mandou vai como veio.
const ENSAIOS = { ensaioAbertura: 'abertura', ensaioLembrete: 'lembrete', ensaioFollowUp: 'follow-up', ensaioSegunda: 'segunda', ensaioResposta: 'resposta' };
export function comBloco(bloco, { modelo, esforco, conta: c, profundidade, notaMin, avaliacoesMin, exigeCelular, ...ritmo }) {
  const novo = { ...structuredClone(bloco), modelo, esforco, conta: c, busca: { profundidade }, fila: { notaMin, avaliacoesMin, exigeCelular } };
  const poe = (alvo, chave, v) => { if (v !== undefined) alvo[chave] = v; };
  poe(novo.ritmo.whatsapp, 'primeiroDia', ritmo.primeiroDia); poe(novo.ritmo.whatsapp, 'diario', ritmo.diario);
  poe(novo.ritmo.whatsapp.intervalo, 'min', ritmo.intervaloMin); poe(novo.ritmo.whatsapp.intervalo, 'max', ritmo.intervaloMax);
  poe(novo.ritmo.horario, 'inicio', ritmo.inicio); poe(novo.ritmo.horario, 'fim', ritmo.fim); poe(novo.ritmo.horario, 'dias', ritmo.diasDaSemana);
  poe(novo.ritmo.whatsapp, 'resposta', ritmo.esperaResposta);
  if (ritmo.horarioRespostas !== undefined) novo.ritmo.horarioRespostas = { ...novo.ritmo.horarioRespostas, ...ritmo.horarioRespostas };
  poe(novo.dias, 'lembrete', ritmo.lembreteDias);
  poe(novo.cobranca, 'escada', ritmo.escada); poe(novo.cobranca, 'mensalidade', ritmo.mensalidade); poe(novo.cobranca, 'entradaPct', ritmo.entradaPct); poe(novo, 'respostasLigadas', ritmo.respostasLigadas);
  for (const [chave, tipo] of Object.entries(ENSAIOS)) poe(novo.ensaio, tipo, ritmo[chave]);
  return novo;
}

// A chave "Aprovar cada mensagem antes de sair" resume todos os tipos do ensaio e, ao mudar, muda todos.
export function ensaioResumido(ensaio) {
  const v = Object.values(ensaio);
  return v.every(Boolean) ? 'todos' : v.some(Boolean) ? 'alguns' : 'nenhum';
}
export const comEnsaioTodo = (bloco, ligado) => ({ ...structuredClone(bloco), ensaio: Object.fromEntries(Object.keys(bloco.ensaio).map((k) => [k, ligado])) });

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

// De que campo da tela a frase do servidor fala. `null` = não é daqui. Início e fim moram no mesmo campo, o Horário.
const ERROS_DO_BLOCO = [[/^A profundidade da busca/, 'profundidade'], [/^A nota mínima/, 'notaMin'], [/^As avaliações mínimas/, 'avaliacoesMin'], [/^A exigência de celular/, 'exigeCelular'],
  [/^O modelo da prospecção/, 'modelo'], [/^O esforço da prospecção/, 'esforco'], [/^A conta da prospecção/, 'conta'], [/^O teto do primeiro dia/, 'primeiroDia'], [/^O teto diário/, 'diario'], [/^O intervalo mínimo/, 'intervaloMin'], [/^O intervalo máximo/, 'intervaloMax'], [/^O intervalo \(/, 'intervaloMin'],
  [/^A espera (mínima |máxima )?antes de responder/, 'esperaResposta'], [/^(O início do |O fim do |O |Os dias do )horário das respostas/, 'horarioRespostas'],
  [/^O início do horário/, 'horario'], [/^O fim do horário/, 'horario'], [/^O horário deve/, 'horario'], [/^Os dias do horário/, 'dias'], [/^O prazo do lembrete/, 'lembreteDias'], [/^A escada de preço/, 'escada'], [/^A mensalidade/, 'mensalidade'], [/^A entrada \(%\)/, 'entradaPct'], [/^O texto deve ter/, 'texto'], [/^Já existe um nicho/, 'nome']];
export function campoDoErro(frase) {
  const [, oQue, chave] = /^(O campo|A lista) (\w+)/.exec(frase) ?? [];
  if (Object.hasOwn(ROTULOS, chave ?? '')) return { campo: chave, frase: frase.replace(`${oQue} ${chave}`, `${oQue} "${ROTULOS[chave]}"`) };
  return { campo: ERROS_DO_BLOCO.find(([r]) => r.test(frase))?.[1] ?? null, frase };
}

// ---------- peças da tela ----------
const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto !== undefined) e.textContent = texto; return e; };
const botao = (texto, classe = '') => { const b = el('button', `acao ${classe}`.trim(), texto); b.type = 'button'; return b; };
let serie = 0;

// Um campo: rótulo, controle, dica e o lugar do erro dele. `valor()` devolve o que veio do servidor enquanto ninguém mexeu:
// salvar não reescreve o que a pessoa não tocou. `ler` pode lançar, e a frase aparece aqui.
function campo({ chave, rotulo = ROTULOS[chave], controle, dica, mostrar = (v) => { controle.value = v ?? ''; }, cru = () => controle.value, ler = (v) => v }) {
  const id = `pc-${++serie}`, caixa = el('div', 'campo-m pc-campo'), nome = el('label', '', rotulo), ajuda = el('p', 'pc-dica', dica ?? ''), erro = el('p', 'erro');
  controle.id = id; nome.htmlFor = id; nome.id = `${id}-rotulo`; ajuda.id = `${id}-dica`; erro.id = `${id}-erro`; erro.hidden = true; ajuda.hidden = !dica;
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
    // O banco mudou por outra aba: acompanha, se ninguém mexeu aqui.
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

// A linha que já estava salva volta igual, com os espaços dela.
const linhas = (texto, salvas) => texto.split('\n').map((l) => (salvas?.includes(l) ? l : l.trim())).filter(Boolean);
function area() { const t = el('textarea'); t.rows = 3; t.spellcheck = false; t.autocapitalize = 'off'; return t; }
const campoDeLista = (c) => { const controle = area(); return campo({ ...c, controle, mostrar: (v) => { controle.value = (v ?? []).join('\n'); }, ler: linhas }); };
const campoDeCidades = (c) => {
  const controle = area();
  return campo({ ...c, chave: 'cidades', controle, mostrar: (v) => { controle.value = textoDasCidades(v ?? []); },
    ler(v) { const { cidades, erro } = cidadesDoTexto(v); if (erro) throw new Error(erro); return cidades; } });
};

const mexeu = (e) => e.dispatchEvent(new Event('input', { bubbles: true }));
const chave = (classe = '') => { const b = el('button', `troca ${classe}`.trim()); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', 'false'); return b; };
function campoDeTroca(c) {
  const controle = chave();
  const ligada = () => controle.getAttribute('aria-checked') === 'true';
  controle.addEventListener('click', () => { controle.setAttribute('aria-checked', String(!ligada())); mexeu(controle); });
  const f = campo({ ...c, controle, mostrar: (v) => controle.setAttribute('aria-checked', String(v === true)), cru: ligada });
  f.caixa.classList.add('pc-troca');
  return f;
}

// Campos que se salvam juntos, com botão próprio. `salvar(valores, mudados)` (`mudados`: só os campos em que a pessoa mexeu) devolve o que ficou no servidor (e um aviso, se houver).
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
    if (comFoco && document.activeElement === document.body) tudo.focus({ preventScroll: true });
  });
  return f;
}

// Dias da semana: os três de sempre têm nome; outra combinação aparece como veio, para não se perder.
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DIAS_COMUNS = [['1,2,3,4,5', 'Segunda a sexta'], ['1,2,3,4,5,6', 'Segunda a sábado'], ['0,1,2,3,4,5,6', 'Todos os dias']];
const nomeDosDias = (v) => { const t = emLista.format(v.split(',').map((d) => DIAS[d])); return t[0].toUpperCase() + t.slice(1); };
const TIPOS_DO_ENSAIO = [['ensaioAbertura', 'Primeira mensagem'], ['ensaioLembrete', 'Lembrete'], ['ensaioFollowUp', 'Retomada da conversa'], ['ensaioSegunda', 'Apresentação (2ª mensagem)'], ['ensaioResposta', 'Respostas']];
const QUANDO = (i, total) => (i === 0 ? (total === 1 ? 'preço único' : 'oferta inicial') : i === total - 1 ? 'piso' : `${i}ª descida`);
const ESTADOS = { ativo: 'Ativo', pausado: 'Pausado', rascunho: 'Esperando aprovação' };

export function montarProspeccao({ raiz, bloco, opcoes, aoMudar, agente, csrf }) {
  const { modelos = [], contas = [], contaPadrao = null } = opcoes.opcoesDaProspeccao ?? {};
  const rota = (acao) => `/api/prospeccao/${encodeURIComponent(agente)}/${acao}`;
  const salvo = { lido: false, falha: '', nichos: [], listas: null }; // o que o banco tem

  // Desligar o fieldset trava tudo o que está dentro sem mexer no `disabled` de cada botão.
  const tudo = el('fieldset', 'af-bloco vidro pc-tela');
  const rodape = el('p', 'pc-rodape', 'Os textos das mensagens não ficam aqui. Para ver ou mudar um, peça na conversa: “me mostra a abertura”.');
  raiz.replaceChildren(tudo, rodape);
  function linha(id, titulo) {
    const secao = el('section', 'pc-linha'), cabeca = el('div', 'pc-cabeca'), h = el('h2', '', titulo), corpo = el('div', 'pc-conteudo');
    secao.dataset.linha = id; h.id = `pc-h-${id}`; secao.setAttribute('aria-labelledby', h.id);
    cabeca.append(h); secao.append(cabeca, corpo); tudo.append(secao);
    return { secao, cabeca, corpo };
  }
  const whats = linha('whatsapp', 'WhatsApp'), envio = linha('envio', 'Envio'), nichos = linha('nichos', 'Nichos'), precos = linha('precos', 'Preços');

  // Avançado: um botão que abre a grade de grupos; começa fechado.
  const av = el('section', 'pc-avancado'), avH = el('h2'), avAbrir = el('button', 'pc-av-abrir'), avCorpo = el('div', 'pc-av-corpo');
  const avTitulo = el('span', 'pc-av-titulo', 'Avançado'), avResumo = el('span', 'pc-av-resumo', 'Modelo, filtros da fila, cidades e aprovação por tipo de mensagem'), avFalta = el('span', 'pc-falta', 'falta salvar');
  avAbrir.type = 'button'; avCorpo.id = 'pc-av-corpo'; avCorpo.hidden = true; avFalta.hidden = true;
  avAbrir.setAttribute('aria-expanded', 'false'); avAbrir.setAttribute('aria-controls', avCorpo.id);
  avAbrir.append(avTitulo, avResumo, avFalta); avH.append(avAbrir); av.append(avH, avCorpo); tudo.append(av);
  const abrirAvancado = (sim) => { avCorpo.hidden = !sim; avAbrir.setAttribute('aria-expanded', String(sim)); };
  avAbrir.addEventListener('click', () => abrirAvancado(avCorpo.hidden));
  function grupo(titulo, dica) {
    const g = el('div', 'pc-grupo'), h = el('h3', '', titulo);
    g.append(h); if (dica) g.append(el('p', 'pc-dica', dica));
    avCorpo.append(g); return g;
  }

  // O que mora no banco: espera "Lendo…" e, se falhar, diz e deixa tentar de novo. O resto da tela não espera.
  const esperas = [];
  function noBanco(pai) {
    const espera = el('div', 'pc-espera'), recado = el('p', 'pc-dica'), tentar = botao('Tentar de novo'), dentro = el('div', 'pc-banco');
    tentar.addEventListener('click', () => carregar()); espera.append(recado, tentar); dentro.hidden = true; pai.append(espera, dentro);
    esperas.push({ espera, recado, tentar, dentro });
    return dentro;
  }

  // ---------- o bloco do agente: vai no Salvar da página ----------
  const doBloco = {};
  function noBloco(c, valor, pai, abrir) {
    doBloco[c.chave] = { ...c, abrir }; c.por(valor);
    c.caixa.addEventListener('input', () => { repintar(); aoMudar?.(); });
    pai.append(c.caixa);
    return c;
  }
  const daTela = () => Object.fromEntries(Object.entries(doBloco).map(([chave, c]) => [chave, c.valor()]));
  // O que a tela tem, do jeito que o bloco guarda: o Horário vira início e fim; os Dias, a lista.
  const paraBloco = ({ horario, dias, ...resto }) => ({ ...resto, ...horario, diasDaSemana: dias });
  const inteiro = (min, max) => { const i = el('input'); Object.assign(i, { type: 'number', min, max, step: 1, inputMode: 'numeric' }); return i; };
  const numero = (v) => (v === '' ? null : Number(v));
  const tentarLer = (chaveDoCampo, reserva) => { try { return doBloco[chaveDoCampo].valor() ?? reserva; } catch { return reserva; } };

  // ---------- WhatsApp: o celular do agente ----------
  let ligacao = null; // { estado, final } da rota; { falhou } se a leitura falhou
  const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
  function montarConexao() {
    const topo = el('div', 'pc-conexao'), estado = el('p', 'pc-estado'), ponto = el('span', 'pc-ponto'), frase = el('span'), dica = el('p', 'pc-dica'), erro = el('p', 'erro');
    const conectar = botao('Conectar', 'pri'), sair = el('button', 'pc-perigo', 'Desconectar');
    sair.type = 'button'; ponto.setAttribute('aria-hidden', 'true');
    erro.hidden = true; erro.setAttribute('role', 'alert'); estado.setAttribute('role', 'status');
    estado.append(ponto, frase); topo.append(estado, conectar, sair); whats.corpo.append(topo, dica, erro);
    let qr = null; // a imagem só existe enquanto há QR para ler
    const FRASES = { qr: 'Esperando você ler o QR no celular', conectando: 'Conectando…', esperando: 'Reconectando…', parada: 'Desconectado' };
    let urlDoQr = '', textoDoQr = '', ronda = 0, certeza = false;
    const esconderQr = () => { textoDoQr = ''; if (urlDoQr) { URL.revokeObjectURL(urlDoQr); urlDoQr = ''; } qr?.remove(); qr = null; };
    function pintar() {
      const e = ligacao?.estado, aberta = ['qr', 'conectando', 'esperando'].includes(e);
      frase.textContent = !ligacao ? 'Lendo…' : ligacao.falhou ? 'Não deu para ler a conexão' : e === 'ligada' ? `Conectado${ligacao.final ? `, número com final ${ligacao.final}` : ''}` : FRASES[e] ?? 'Desconectado';
      ponto.dataset.estado = !ligacao || ligacao.falhou ? 'nada' : e === 'ligada' ? 'ok' : aberta ? 'meio' : 'nada';
      conectar.hidden = Boolean(ligacao) && !ligacao.falhou && (e === 'ligada' || aberta); conectar.textContent = ligacao?.falhou ? 'Tentar de novo' : 'Conectar';
      sair.hidden = !(e === 'ligada' || aberta); sair.textContent = aberta ? 'Cancelar' : 'Desconectar'; certeza = false;
      dica.textContent = e === 'qr' ? 'No celular: WhatsApp, Aparelhos conectados, Conectar um aparelho.' : dica.dataset.fixa ?? '';
      dica.hidden = !dica.textContent;
      if (e !== 'qr') esconderQr();
    }
    async function lerQr() {
      try {
        const r = await fetch(rota('conexao/qr'), { cache: 'no-store' });
        if (!r.ok) return;
        const svg = await r.text();
        if (svg === textoDoQr) return;
        esconderQr(); textoDoQr = svg; urlDoQr = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        qr = el('img', 'pc-qr'); Object.assign(qr, { src: urlDoQr, alt: 'QR para ler no celular', width: 240, height: 240 }); topo.after(qr);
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
      frase.textContent = 'Conectando…';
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
    pintar();
    ler().then(() => { if (['qr', 'conectando', 'esperando'].includes(ligacao?.estado)) seguir(); });
  }

  // ---------- Envio: a chave (rota própria), o ritmo e a aprovação (bloco) ----------
  let controle = null; // { envioLigado, liberado, pausado, ... }
  const ligado = () => Boolean(controle?.envioLigado && !controle.pausado);
  function linhaDeChave(botaoDaChave, titulo, frase) {
    const l = el('div', 'pc-chave'), textos = el('div', 'pc-chave-txt'), t = el('strong', '', titulo), f = el('span', 'pc-dica', frase);
    textos.append(t, f); l.append(botaoDaChave, textos);
    return { l, t, f };
  }
  function montarEnvio() {
    const troca = chave('grande'); troca.setAttribute('aria-label', 'Abrir conversas novas');
    const { l, t, f } = linhaDeChave(troca, '', 'Lendo…'), erro = el('p', 'erro'), tentar = botao('Tentar de novo');
    erro.hidden = true; erro.setAttribute('role', 'alert'); tentar.hidden = true;
    f.id = 'pc-envio-frase'; erro.id = 'pc-envio-erro'; troca.setAttribute('aria-describedby', `${f.id} ${erro.id}`);
    envio.corpo.append(l, erro, tentar);
    const pintar = () => {
      troca.setAttribute('aria-checked', String(ligado()));
      troca.disabled = !controle?.liberado;
      t.textContent = ligado() ? 'Abrindo conversas novas' : 'Conversas novas pausadas';
      f.textContent = !controle ? (tentar.hidden ? 'Lendo…' : '') : !controle.liberado ? 'O envio ainda não foi liberado nesta versão.'
        : ligado() ? 'No ritmo abaixo. Quem responde recebe resposta em segundos, no horário das respostas.' : 'Quem já está conversando continua recebendo resposta.';
    };
    const falhou = (texto) => { erro.textContent = texto ?? ''; erro.hidden = !texto; };
    async function ler() {
      tentar.hidden = true; falhou();
      try { controle = await pegar(rota('controle')); } catch (e) { tentar.hidden = false; falhou(`Não deu para ler o estado do envio. ${e.message}`); }
      pintar();
    }
    tentar.addEventListener('click', ler);
    // Ligar abre conversas novas (e liga o envio, se estava desligado); desligar só pausa as novas: as respostas continuam.
    troca.addEventListener('click', async () => {
      // Ocupada, a chave ignora o clique sem perder o foco (o `disabled` tiraria).
      if (!controle?.liberado || troca.getAttribute('aria-busy') === 'true') return;
      troca.setAttribute('aria-busy', 'true'); falhou();
      try {
        controle = await enviar(rota('controle'), csrf, ligado() ? { pausado: true } : { envioLigado: true, pausado: false });
        mostrarAviso(semTitulo('envio', { ligado: ligado(), liberado: controle.liberado }));
      } catch (e) { falhou(e.message); }
      troca.removeAttribute('aria-busy'); pintar();
    });
    pintar(); ler();

    // O ritmo: três campos lado a lado.
    const ritmo = el('div', 'pc-ritmo'), r = bloco.ritmo;
    envio.corpo.append(ritmo);
    noBloco(campo({ chave: 'diario', rotulo: 'Conversas novas por dia', controle: inteiro(1, 200), ler: numero }), r.whatsapp.diario, ritmo);
    const horas = el('div', 'pc-horas'), inicio = inteiro(0, 24), fim = inteiro(0, 24);
    inicio.setAttribute('aria-label', 'Começa às (hora)'); fim.setAttribute('aria-label', 'Termina às (hora)');
    horas.setAttribute('role', 'group'); horas.append(inicio, el('span', '', 'h às '), fim, el('span', '', 'h'));
    const horario = campo({ chave: 'horario', rotulo: 'Horário', controle: horas, cru: () => `${inicio.value}-${fim.value}`,
      mostrar: (v) => { inicio.value = v.inicio; fim.value = v.fim; }, ler: () => ({ inicio: numero(inicio.value), fim: numero(fim.value) }) });
    horas.setAttribute('aria-labelledby', `${horas.id}-rotulo`);
    noBloco(horario, { inicio: r.horario.inicio, fim: r.horario.fim }, ritmo);
    const dias = seletor(DIAS_COMUNS);
    noBloco(campo({ chave: 'dias', rotulo: 'Dias', controle: dias, ler: (v) => v.split(',').map(Number),
      mostrar(v) { const k = v.join(','); if (![...dias.options].some((o) => o.value === k)) trocarOpcoes(dias, [...DIAS_COMUNS, [k, nomeDosDias(k)]]); dias.value = k; } }), r.horario.dias, ritmo);

    // Aprovar cada mensagem: muda todos os tipos do ensaio de uma vez; o detalhe por tipo fica no Avançado.
    const aprovar = chave('grande'); aprovar.setAttribute('aria-label', 'Aprovar cada mensagem antes de sair');
    const ap = linhaDeChave(aprovar, 'Aprovar cada mensagem antes de sair', '');
    ap.l.classList.add('pc-aprovar'); ap.f.id = 'pc-aprovar-frase'; aprovar.setAttribute('aria-describedby', ap.f.id);
    envio.corpo.append(ap.l);
    aprovar.addEventListener('click', () => {
      ensaioGeral = ensaioResumido(ensaioAgora()) !== 'todos';
      for (const [c] of TIPOS_DO_ENSAIO) { const b = doBloco[c].controle; b.setAttribute('aria-checked', String(ensaioGeral)); mexeu(b); }
      repintar(); aoMudar?.();
    });
    pintarAprovar = () => {
      const r2 = ensaioResumido(ensaioAgora());
      aprovar.setAttribute('aria-checked', String(r2 === 'todos')); aprovar.toggleAttribute('data-meio', r2 === 'alguns');
      ap.f.textContent = r2 === 'alguns' ? 'Só alguns tipos passam por você agora. O detalhe está no Avançado.' : 'Cada uma vira um pedido no sino. Desligado, ele manda sozinho.';
    };
  }
  let ensaioGeral; // undefined até a pessoa usar a chave geral; depois, o que ela escolheu (vale também para os tipos sem campo)
  let pintarAprovar = () => {};
  const blocoBase = () => (ensaioGeral === undefined ? bloco : comEnsaioTodo(bloco, ensaioGeral));
  const ensaioAgora = () => ({ ...blocoBase().ensaio, ...Object.fromEntries(TIPOS_DO_ENSAIO.map(([c]) => [ENSAIOS[c], tentarLer(c, false)])) });

  // ---------- Nichos: só os do WhatsApp; pausar e ativar na hora ----------
  let fila = Promise.resolve(); // uma gravação por vez
  const naFila = (fazer) => { const r = fila.then(fazer); fila = r.catch(() => {}); return r; };
  const doNicho = (slug) => salvo.nichos.find((n) => n.slug === slug);
  const trocaNicho = (nicho) => { salvo.nichos = salvo.nichos.map((n) => (n.slug === nicho.slug ? nicho : n)); repintar(); return { valores: nicho }; };
  const doWhatsApp = () => salvo.nichos.filter((n) => n.canal === 'whatsapp');
  const contagem = el('p', 'pc-dica pc-contagem');
  function montarNichos() {
    nichos.cabeca.append(contagem);
    const dentro = noBanco(nichos.corpo), lista = el('ul', 'pc-nichos'), vazio = el('p', 'pc-dica', 'Nenhum nicho ainda.');
    const pedir = el('p', 'pc-pedir'), link = el('a', '', 'Peça na conversa');
    link.href = `/conversa?agente=${encodeURIComponent(agente)}`;
    pedir.append('Quer outro nicho? ', link, ', ele pesquisa e te manda os critérios para aprovar.');
    dentro.append(lista, vazio, pedir);
    const feitas = new Map();
    function linhaDoNicho(slug) {
      const li = el('li'), txt = el('div', 'pc-n-txt'), nome = el('strong'), detalhe = el('span', 'pc-dica'), selo = el('span', 'pc-selo'), trocar = botao(''), erro = el('p', 'erro');
      erro.hidden = true; erro.setAttribute('role', 'alert');
      trocar.addEventListener('click', async () => {
        if (trocar.getAttribute('aria-disabled') === 'true') return;
        trocar.setAttribute('aria-disabled', 'true'); erro.hidden = true;
        try { await naFila(async () => trocaNicho((await enviar(rota('nicho'), csrf, { nicho: { slug }, estado: doNicho(slug).estado === 'ativo' ? 'pausado' : 'ativo' })).nicho)); }
        catch (e) { erro.textContent = e.message; erro.hidden = false; }
        trocar.removeAttribute('aria-disabled');
      });
      txt.append(nome, detalhe); li.append(txt, selo, trocar, erro);
      return { li, pintar(n) {
        const cidades = n.cidades?.length || salvo.listas.cidades.length;
        nome.textContent = n.nome;
        detalhe.textContent = [n.lojas !== undefined && conta(n.lojas, 'loja', 'lojas'), cidades ? `em ${conta(cidades, 'cidade', 'cidades')}` : 'sem cidade'].filter(Boolean).join(', ');
        selo.textContent = ESTADOS[n.estado] ?? n.estado; selo.dataset.estado = n.estado;
        trocar.hidden = n.estado === 'rascunho'; trocar.textContent = n.estado === 'ativo' ? 'Pausar' : 'Ativar';
        trocar.setAttribute('aria-label', `${trocar.textContent} ${n.nome}`);
      } };
    }
    aoPintar.push(() => {
      const visiveis = doWhatsApp();
      for (const [slug, f] of feitas) if (!visiveis.some((n) => n.slug === slug)) { f.li.remove(); feitas.delete(slug); }
      // Só a linha nova entra na lista: mover a que já está tiraria o foco do botão.
      for (const n of visiveis) { if (!feitas.has(n.slug)) { feitas.set(n.slug, linhaDoNicho(n.slug)); lista.append(feitas.get(n.slug).li); } feitas.get(n.slug).pintar(n); }
      vazio.hidden = visiveis.length > 0;
      contagem.textContent = semTitulo('nichos', Object.fromEntries(['ativo', 'pausado', 'rascunho'].map((e) => [e, visiveis.filter((n) => n.estado === e).length])));
    });
  }

  // ---------- Preços: a escada em degraus; editar abre os campos na própria linha ----------
  function montarPrecos() {
    const cob = bloco.cobranca;
    const escada = el('div', 'pc-escada'), mensal = el('p', 'pc-mensal'), sobre = el('p', 'pc-dica'), editar = el('button', 'pc-link', 'edite aqui'), campos = el('div', 'pc-precos-campos');
    escada.setAttribute('role', 'img'); editar.type = 'button'; campos.id = 'pc-precos-campos'; campos.hidden = true;
    editar.setAttribute('aria-expanded', 'false'); editar.setAttribute('aria-controls', campos.id);
    sobre.append('Ele começa pelo primeiro e só desce se o lead hesitar. Para mudar, peça na conversa ou ', editar, '.');
    precos.corpo.append(escada, mensal, sobre, campos);
    const abrir = (sim = true) => { campos.hidden = !sim; editar.setAttribute('aria-expanded', String(sim)); };
    editar.addEventListener('click', () => abrir(campos.hidden));
    noBloco(campo({ chave: 'escada', rotulo: 'Escada de preços (em reais, do mais alto ao mais baixo)', controle: Object.assign(el('input'), { type: 'text', inputMode: 'numeric', autocomplete: 'off' }),
      mostrar: (v) => { doBloco.escada.controle.value = v.join(', '); }, ler: (v) => v.split(/[\s,;]+/).filter(Boolean).map(Number),
      dica: 'Separe por vírgula, por exemplo 997, 847, 767.' }), cob.escada, campos, abrir);
    noBloco(campo({ chave: 'mensalidade', rotulo: 'Mensalidade (em reais)', controle: inteiro(0, 100000), ler: numero }), cob.mensalidade, campos, abrir);
    noBloco(campo({ chave: 'entradaPct', rotulo: 'Entrada (% do valor)', controle: inteiro(1, 100), ler: numero }), cob.entradaPct, campos, abrir);
    campos.append(el('p', 'pc-dica', 'Vale ao clicar no Salvar do fim da página.'));
    pintarPrecos = () => {
      const valores = tentarLer('escada', cob.escada).filter((v) => Number.isFinite(v) && v > 0), lista = valores.length ? valores : cob.escada;
      const mensalidade = tentarLer('mensalidade', cob.mensalidade), entradaPct = tentarLer('entradaPct', cob.entradaPct), maior = Math.max(...lista);
      escada.setAttribute('aria-label', semTitulo('precos', { escada: lista, mensalidade, entradaPct }));
      escada.replaceChildren(...lista.map((v, i) => {
        const degrau = el('div', 'pc-degrau'), barra = el('div', 'pc-barra'), valor = el('div', 'pc-valor', `R$ ${v}`), quando = el('div', 'pc-quando', QUANDO(i, lista.length));
        barra.style.height = `${Math.max(8, Math.round((v / maior) * 56))}px`; barra.dataset.lugar = i === 0 ? 'topo' : i === lista.length - 1 ? 'piso' : 'meio';
        degrau.setAttribute('aria-hidden', 'true'); degrau.append(barra, valor, quando); return degrau;
      }));
      mensal.replaceChildren('Mensalidade de ', el('b', '', `R$ ${mensalidade}`), '. Entrada de ', el('b', '', `${entradaPct}%`), ' para começar.');
    };
  }
  let pintarPrecos = () => {};

  // ---------- Avançado ----------
  const formas = [];
  function montarAvancado() {
    const abrir = () => abrirAvancado(true);
    const doModelo = (ref) => modelos.find((m) => m.ref === ref);
    // O esforço vazio é o padrão do modelo: "padrão (alto)". A lista muda com o modelo escolhido.
    const opcoesDoEsforco = (ref) => { const m = doModelo(ref) ?? modelos[0]; return [['', `padrão (${ESFORCOS[m?.padrao ?? 'high']})`], ...(m?.esforcos ?? []).map((e) => [e, ESFORCOS[e] ?? e])]; };
    const roda = grupo('Modelo e esforço');
    // O mesmo seletor do chat (seletor-modelo.mjs), com a mesma lista do servidor: os <select> do campo seguem sendo o valor do
    // Salvar; o botão e o menu ficam em volta deles. O que não roda aparece apagado, com o aviso, e não dá para escolher.
    const cModelo = noBloco(campo({ chave: 'modelo', rotulo: 'Modelo', controle: seletor(modelos.map((m) => [m.ref, m.nome])) }), bloco.modelo, roda, abrir);
    // Mostrar o esforço (carga, Desfazer) refaz a lista para o modelo da tela antes: "máximo" não existe em todo modelo.
    const mostrarEsforco = (v) => { trocarOpcoes(cEsforcoSel, opcoesDoEsforco(cModelo.controle.value)); cEsforcoSel.value = v ?? ''; };
    const cEsforcoSel = seletor(opcoesDoEsforco(bloco.modelo));
    const cEsforco = noBloco(campo({ chave: 'esforco', rotulo: 'Esforço', controle: cEsforcoSel, mostrar: mostrarEsforco, ler: (v) => v || null }), bloco.esforco, roda, abrir);
    const selModelo = cModelo.controle, selEsforco = cEsforco.controle;
    const marcarModelos = () => { for (const o of selModelo.options) { const m = doModelo(o.value); if (m?.temChave === false) { o.dataset.aviso = m.aviso || 'Não está disponível agora.'; o.disabled = o.value !== selModelo.value; } } };
    marcarModelos();
    const w = seletorNoFormulario({ id: 'pc-modelo', selModelo, selEsforco, nota: 'Mais esforço pensa mais e demora mais.' });
    selModelo.hidden = true; selModelo.tabIndex = -1; selEsforco.tabIndex = -1;
    selModelo.after(w.caixa);
    w.botao.id = `${selModelo.id}-botao`; cModelo.caixa.querySelector('label').htmlFor = w.botao.id; w.botao.setAttribute('aria-describedby', selModelo.getAttribute('aria-describedby'));
    // O esforço não tem campo à vista (fica no menu): da caixa dele só sobra o lugar do erro do servidor. A caixa em si não some
    // (o seletor lê o `hidden` do pai do select para saber se há esforço): `pc-so-erro` a tira do layout.
    cEsforco.caixa.classList.add('pc-so-erro'); selEsforco.hidden = true; cEsforco.caixa.querySelector('label').hidden = true;
    const focarNoSeletor = () => { w.botao.focus({ preventScroll: true }); w.caixa.scrollIntoView({ block: 'center' }); };
    doBloco.modelo.focar = focarNoSeletor; doBloco.esforco.focar = focarNoSeletor;
    // A escolha no menu vira `change` no select; o formulário ouve `input` (Salvar acende, o erro sai).
    selModelo.addEventListener('change', () => {
      trocarOpcoes(selEsforco, opcoesDoEsforco(selModelo.value)); marcarModelos();
      mexeu(selModelo); mexeu(selEsforco); w.pintar();
    });
    selEsforco.addEventListener('change', () => mexeu(selEsforco));
    // Conta que saiu do registro continua na lista até a pessoa trocar.
    const sumida = bloco.conta && !contas.includes(bloco.conta) ? [[bloco.conta, `${bloco.conta} (não existe mais)`]] : [];
    // Só contas que existem; a padrão da prospecção (pessoal1) só vira a opção vazia se existir.
    const padraoDaConta = contaPadrao ? [['', `a padrão (${contaPadrao})`]] : [];
    noBloco(campo({ chave: 'conta', rotulo: 'Conta do Claude', controle: seletor([...padraoDaConta, ...contas.map((c) => [c, c]), ...sumida]), dica: 'O Claude roda pela assinatura desta conta.', ler: (v) => v || null }), bloco.conta, roda, abrir);
    pintarModelo = () => {
      const m = doModelo(daTela().modelo);
      // O modelo salvo que não roda continua marcado; o aviso é o mesmo do menu do chat.
      doBloco.modelo.ajudar(m?.temChave === false ? (m.aviso || 'Não está disponível agora.') : '');
      doBloco.conta.caixa.hidden = m?.ref !== 'claude-code';
      // Claude sem conta e sem a padrão no registro: a primeira que existe já vem marcada (o Salvar recusaria o vazio).
      const seletorDaConta = doBloco.conta.controle;
      if (m?.ref === 'claude-code' && !contaPadrao && !seletorDaConta.value && contas.length) seletorDaConta.value = contas[0];
      marcarModelos(); w.pintar();
    };

    const filaG = grupo('Quem entra na fila');
    noBloco(campo({ chave: 'notaMin', rotulo: 'Nota mínima no Google', controle: Object.assign(inteiro(0, 5), { step: 0.1, inputMode: 'decimal' }), ler: numero }), bloco.fila.notaMin, filaG, abrir);
    noBloco(campo({ chave: 'avaliacoesMin', rotulo: 'Mínimo de avaliações', controle: inteiro(0, 10000), ler: numero }), bloco.fila.avaliacoesMin, filaG, abrir);
    noBloco(campoDeTroca({ chave: 'exigeCelular', rotulo: 'Só lojas com celular' }), bloco.fila.exigeCelular, filaG, abrir);

    const busca = grupo('Onde ele procura');
    noBloco(campo({ chave: 'profundidade', rotulo: 'Lojas por cidade em cada busca', controle: inteiro(1, 20), ler: numero, dica: 'De 1 a 20. Mais alto acha mais lojas e demora mais.' }), bloco.busca.profundidade, busca, abrir);
    const salvarListas = (_todas, listas) => naFila(async () => {
      ({ listas: salvo.listas } = await enviar(rota('listas'), csrf, { listas })); repintar();
      return { valores: salvo.listas };
    });
    const dentroBusca = noBanco(busca);
    const cidades = forma({ campos: [campoDeCidades({ rotulo: 'Cidades', dica: 'Uma por linha: nome, latitude e longitude. No Google Maps, o botão direito na cidade copia os dois números.' })], rotulo: 'Salvar cidades', salvar: salvarListas, aoMudar: repintar });
    dentroBusca.append(cidades.caixa); formas.push(cidades);

    const pula = grupo('Quem ele pula');
    const dentroPula = noBanco(pula);
    const listas = forma({ campos: [campoDeLista({ chave: 'franquias', dica: 'Um nome por linha, como "Rede Exemplo".' }), campoDeLista({ chave: 'ignorar', dica: 'Um trecho por linha. A loja que tiver o trecho no nome é pulada.' })],
      rotulo: 'Salvar listas', salvar: salvarListas, aoMudar: repintar });
    dentroPula.append(listas.caixa); formas.push(listas);

    const conversa = grupo('Mensagens', 'Com a aprovação ligada, a mensagem desse tipo vira um pedido no sino antes de sair.');
    noBloco(campo({ chave: 'lembreteDias', rotulo: 'Dias até o lembrete', controle: inteiro(1, 365), ler: numero, dica: 'Quem não respondeu à primeira mensagem recebe o lembrete depois desses dias.' }), bloco.dias.lembrete, conversa, abrir);
    for (const [c, rotulo] of TIPOS_DO_ENSAIO) noBloco(campoDeTroca({ chave: c, rotulo: `Aprovar: ${rotulo.toLowerCase()}` }), bloco.ensaio[ENSAIOS[c]], conversa, abrir);
    noBloco(campoDeTroca({ chave: 'respostasLigadas', rotulo: 'Responder quem escreve de volta' }), bloco.respostasLigadas, conversa, abrir);
    // Espera de gente antes de responder e o horário das respostas: dois números lado a lado, como o Horário do Envio.
    const par = (rotuloA, rotuloB, min, max, meio, fimTexto) => {
      const g = el('div', 'pc-horas'), a = inteiro(min, max), b = inteiro(min, max);
      a.setAttribute('aria-label', rotuloA); b.setAttribute('aria-label', rotuloB);
      g.setAttribute('role', 'group'); g.append(a, el('span', '', meio), b, el('span', '', fimTexto));
      return { g, a, b };
    };
    const espera = par('Pelo menos (segundos)', 'No máximo (segundos)', 0, 300, ' a ', ' segundos');
    const esperaCampo = campo({ chave: 'esperaResposta', rotulo: 'Esperar antes de responder', controle: espera.g, cru: () => `${espera.a.value}-${espera.b.value}`,
      mostrar: (v) => { espera.a.value = v.min; espera.b.value = v.max; }, ler: () => ({ min: numero(espera.a.value), max: numero(espera.b.value) }),
      dica: 'Contado da última mensagem dela. Sorteia um tempo nessa faixa e mostra "digitando…" nos últimos segundos.' });
    espera.g.setAttribute('aria-labelledby', `${espera.g.id}-rotulo`);
    noBloco(esperaCampo, bloco.ritmo.whatsapp.resposta, conversa, abrir);
    const horasResp = par('Responde a partir das (hora)', 'Responde até as (hora)', 0, 24, 'h às ', 'h');
    const horarioResp = campo({ chave: 'horarioRespostas', rotulo: 'Horário das respostas', controle: horasResp.g, cru: () => `${horasResp.a.value}-${horasResp.b.value}`,
      mostrar: (v) => { horasResp.a.value = v.inicio; horasResp.b.value = v.fim; }, ler: () => ({ inicio: numero(horasResp.a.value), fim: numero(horasResp.b.value) }),
      dica: 'Quem escreve fora desse horário recebe a resposta quando ele abre.' });
    horasResp.g.setAttribute('aria-labelledby', `${horasResp.g.id}-rotulo`);
    noBloco(horarioResp, { inicio: bloco.ritmo.horarioRespostas.inicio, fim: bloco.ritmo.horarioRespostas.fim }, conversa, abrir);

    // Print por nicho: muda na hora, como pausar. Sem molde não há print.
    const print = grupo('Print do site no lembrete', 'O lembrete leva um print do site de exemplo em vez do link.');
    const dentroPrint = noBanco(print), lista = el('ul', 'pc-prints'), feitas = new Map();
    dentroPrint.append(lista);
    function linhaDoPrint(slug) {
      const li = el('li'), nome = el('span', 'pc-n-txt'), troca = chave(), ver = botao('Ver amostra', 'fantasma'), foto = el('img', 'pc-amostra'), erro = el('p', 'erro');
      foto.alt = 'Print de amostra'; foto.hidden = true; erro.hidden = true; erro.setAttribute('role', 'alert');
      troca.addEventListener('click', async () => {
        if (troca.getAttribute('aria-busy') === 'true') return;
        troca.setAttribute('aria-busy', 'true'); erro.hidden = true;
        const quer = troca.getAttribute('aria-checked') === 'true' ? 'nada' : 'print';
        try { await naFila(async () => trocaNicho((await enviar(rota('previa'), csrf, { nicho: slug, previa: quer })).nicho)); }
        catch (e) { erro.textContent = e.message; erro.hidden = false; }
        troca.removeAttribute('aria-busy');
      });
      ver.addEventListener('click', () => {
        if (!foto.hidden) { foto.hidden = true; ver.textContent = 'Ver amostra'; return; }
        foto.onerror = () => { foto.hidden = true; ver.textContent = 'Ver amostra'; mostrarAviso('Não deu para gerar o print de amostra agora.'); };
        foto.src = `${rota('previa/amostra')}?nicho=${encodeURIComponent(slug)}&t=${Date.now()}`; foto.hidden = false; ver.textContent = 'Esconder amostra';
      });
      li.append(troca, nome, ver, erro, foto);
      return { li, pintar(n) {
        nome.textContent = n.molde ? n.nome : `${n.nome} (sem molde: peça na conversa)`;
        troca.setAttribute('aria-checked', String(n.previa === 'print')); troca.setAttribute('aria-label', `Print no lembrete de ${n.nome}`);
        troca.disabled = !n.molde;
        ver.hidden = !n.molde; ver.setAttribute('aria-label', `Ver amostra do print de ${n.nome}`);
        if (!n.molde) foto.hidden = true;
      } };
    }
    aoPintar.push(() => {
      const visiveis = doWhatsApp().filter((n) => n.estado !== 'rascunho');
      for (const [slug, f] of feitas) if (!visiveis.some((n) => n.slug === slug)) { f.li.remove(); feitas.delete(slug); }
      for (const n of visiveis) { if (!feitas.has(n.slug)) { feitas.set(n.slug, linhaDoPrint(n.slug)); lista.append(feitas.get(n.slug).li); } feitas.get(n.slug).pintar(n); }
      cidades.atualizar(salvo.listas); listas.atualizar(salvo.listas);
    });
    aoCarregar.push(() => { cidades.por(salvo.listas); listas.por(salvo.listas); });
  }
  let pintarModelo = () => {};

  // ---------- o que está na tela ----------
  const aoPintar = [], aoCarregar = [];
  function repintar() {
    for (const { espera, recado, tentar, dentro } of esperas) {
      espera.hidden = salvo.lido; dentro.hidden = !salvo.lido;
      recado.textContent = salvo.falha ? `Não deu para ler. ${salvo.falha}` : 'Lendo…'; tentar.hidden = !salvo.falha;
    }
    if (!salvo.lido) contagem.textContent = salvo.falha ? 'Não deu para ler' : '';
    if (salvo.lido) for (const pintar of aoPintar) pintar();
    avFalta.hidden = !formas.some((f) => f.sujo());
    pintarPrecos(); pintarAprovar(); pintarModelo();
  }

  async function carregar() {
    raiz.setAttribute('aria-busy', 'true'); salvo.falha = ''; repintar();
    try {
      const { nichos: lidos, listas } = await pegar(rota('config'));
      const primeira = !salvo.lido;
      Object.assign(salvo, { lido: true, nichos: lidos, listas });
      if (primeira) for (const f of aoCarregar) f();
    } catch (e) { salvo.falha = e.message; }
    raiz.removeAttribute('aria-busy'); repintar();
  }
  montarConexao(); montarEnvio(); montarNichos(); montarPrecos(); montarAvancado();
  repintar();
  carregar();

  return {
    // Vai no salvar do agente: só o bloco. Conexão, envio, nichos, listas e print têm rota própria.
    estado: () => ({ prospeccao: comBloco(blocoBase(), paraBloco(daTela())) }),
    mostrar: (sim) => { raiz.hidden = !sim; },
    travar: (sim) => { tudo.disabled = sim; },
    // O que dizer depois do Salvar da página, se o Avançado ainda tem lista por salvar.
    falta: () => (formas.some((f) => f.sujo()) ? 'Salvo. Ainda falta salvar em Avançado.' : ''),
    // A recusa do Salvar da página que fala de um campo daqui: vai para ele e devolve true.
    apontar(texto) {
      const { campo: chaveDoCampo, frase } = campoDoErro(texto), c = doBloco[chaveDoCampo];
      if (!c) return false;
      c.abrir?.(); c.falha(frase); c.focar();
      return true;
    },
  };
}
