// Notificações do painel: o sino no canto e a gaveta com dois grupos. "Precisa de você" junta o que espera o dono (pedidos de
// aprovação, review, rotinas, Prospecção e as propostas da fila), o mais urgente primeiro; "Para saber" traz os resultados de
// rotina, alertas e a colheita da semana, por dia. O número do sino conta só o primeiro grupo; aviso novo acende um ponto.
// As frases saem de sino-itens.mjs; aqui ficam a leitura, as decisões (mesmas rotas, CSRF e checagens de antes) e os pop-ups.
// O × de cada item e o "Limpar" do cabeçalho só tiram do sino (sino-dispensa.mjs, guardado no servidor por item e versão):
// não decidem nada, e o item segue decidível na conversa do agente ou em "Esperando você".
import { escolherSozinho } from './fuso.mjs';
import { locale, tx, txDado } from './idioma.mjs';
import { semJson } from './resposta.mjs';
import { decidirPedido } from '/decidir-aprovacao.mjs';
import { agruparColheita, resumoDaProposta, tipoDe } from '/fila-modelo.mjs';
import { dispensado, versaoDe } from '/sino-dispensa.mjs';
import { mostrarAviso } from '/toast.mjs';
import { chegaram, tocar } from '/sons.mjs';
import { vigiarBanco } from '/aviso-banco.mjs';
import { lerJunto } from '/leitura-junta.mjs';
import { abrirReview, ESCOLHAS_DO_REVIEW } from '/review-popup.mjs';
import { OBRIGATORIOS, contaNoPlacar, placar, pronto as prontoDaConfig } from '/configuracoes-modelo.mjs';
import { itemDaConfiguracao, itemDoPedido, itemDoAvisoDeProspeccao, itemDoCardEsperando, cardNoSino, itemDosEnvios, itemDaPendenciaDeProspeccao, itemDoAviso, itemDaColheita, itemDaProposta, ordenar, montarItem, com } from '/sino-itens.mjs';
const botao = document.getElementById('notif-botao'), contador = document.getElementById('notif-n');
const TIPO_PROPOSTA = { 'skill nova': tx('Nova skill'), 'edição': tx('Edição de arquivo'), rotina: tx('Nova rotina'), linha: tx('Linha para a memória'), anexo: tx('Anexo'), 'ainda vale?': tx('Ainda vale?') };
function gruposDaColheita(g) {
  const mk = (tag, texto, classe) => { const n = document.createElement(tag); if (texto !== undefined) n.textContent = texto; if (classe) n.className = classe; return n; };
  const grupo = (classe, titulo, n, filhos, classeLista = 'col-itens') => {
    const d = mk('section', undefined, 'col-grupo ' + classe), h = mk('h3', titulo); h.append(mk('span', String(n)));
    const l = mk('div', undefined, classeLista); l.append(...filhos); d.append(h, l); return d;
  };
  const item = (forte, pequeno) => { const d = mk('div', undefined, 'col-item'); d.append(mk('b', forte)); if (pequeno) d.append(mk('small', pequeno)); return d; };
  const saida = [];
  if (g.propostas.length) saida.push(grupo('propostas', tx('Propostas para aprovar'), g.propostas.length, g.propostas.map(p => item(p.alvo, [TIPO_PROPOSTA[p.tipo] ?? p.tipo, p.resumo].filter(Boolean).join(' · ')))));
  if (g.erros.length) saida.push(grupo('erros', tx('Erros que se repetem'), g.erros.length, g.erros.map(e => item(e.nome, e.vezes + tx(' vezes · ') + e.pessoas + (e.pessoas === 1 ? tx(' pessoa') : tx(' pessoas')) + ' · ' + e.periodo))));
  if (g.skills.length) saida.push(grupo('skills', tx('Skills que falharam no teste'), g.skills.length, g.skills.map(s => item(s.nome, s.casos.length ? tx('Caso: ') + s.casos.join('; ') : tx('Falhou')))));
  if (g.numeros.length) saida.push(grupo('numeros', tx('Na semana'), g.numeros.length, g.numeros.map(x => { const d = mk('div', undefined, 'col-numero'); d.append(mk('b', String(x.valor)), mk('span', txDado(x.rotulo))); return d; }), 'col-numeros'));
  if (g.lint.length) saida.push(grupo('lint', tx('Achados do lint'), g.lint.length, g.lint.map(x => item(x.texto))));
  if (g.outros.length) saida.push(mk('pre', g.outros.map(txDado).join('\n'), 'col-bruto'));
  return saida.length ? saida : [mk('p', tx('Nada para colher esta semana.'))];
}
const resumoDaColheita = (g) => {
  const n = (k, um, varios) => g[k].length ? `${g[k].length} ${g[k].length === 1 ? um : varios}` : '';
  return [n('propostas', tx('proposta'), tx('propostas')), n('erros', tx('erro que se repete'), tx('erros que se repetem')), n('skills', tx('skill falhou no teste'), tx('skills falharam no teste'))].filter(Boolean).join(', ');
};
const conversaDoLink = link => /[?&]abrir=([0-9a-f-]{8,64})/i.exec(link ?? '')?.[1] ?? null;
if (botao) {
  const el = (tag, texto, classe) => { const n = document.createElement(tag); if (texto !== undefined && texto !== null) n.textContent = texto; if (classe) n.className = classe; return n; };
  let csrf = '', conhecidas = null, fila = null, gaveta, fundo, avisos;
  // O que cada fonte trouxe na leitura anterior: só o que aparece depois da primeira soa.
  const lidos = {};
  const chaveDoCard = c => `card-${c.conversa ?? c.numero}:${c.tipo}`;
  function soarNovos(fontes) {
    const novos = [];
    for (const [fonte, itens] of Object.entries(fontes)) {
      if (!itens) continue; // a fonte não respondeu: fica a leitura anterior
      const chaves = itens.map(([chave]) => chave);
      for (const chave of chegaram(lidos[fonte], chaves)) novos.push({ chave, conversa: itens.find(([c]) => c === chave)[1] });
      lidos[fonte] = new Set(chaves);
    }
    if (novos.length) tocar('aviso', { chaves: novos.map(n => n.chave), conversa: novos.length === 1 ? novos[0].conversa : null });
  }
  let aprovacoes = [], nFila = 0, agentes = {}, lendoAgentes = null, temEsteira = false;
  // Configuração pendente (só o dono): { prontos, total, faltam, sessao } quando falta algum obrigatório; null quando não.
  let configuracao = null, configOff = false;
  // Pendências e avisos da Prospecção: só existem com o módulo ligado e para o dono.
  let prospeccao = [], prospAvisos = [], prospeccaoOff = false; // sem agente dela (o módulo desligado tira o tipo) ou 404: não pergunta
  // Cards que esperam o dono (pergunta, plano, PR pronta, travou): saem sozinhos quando o card anda. Só com um agente de esteira na
  // lista do dono (o módulo desligado tira a esteira dos agentes; quem não é o dono não lê /api/agentes), como a barra.
  let cardsEsperando = [];
  // Resultado de rotina, lembrete e alerta (ops/operacao/avisos.mjs): `novos` chegaram depois da última abertura da gaveta.
  let feed = [], novosAvisos = 0, avisosVistos = null, avisosMostrar = 8, destaque = 0;
  let colheita = null; // { grupos, resumo } depois da primeira leitura com a gaveta aberta
  // Item decidido fica na lista, no mesmo lugar, com o resultado, até a gaveta fechar. chave -> { modelo, texto, pos }
  const feitos = new Map();
  // Dispensados: chave -> versão, lidos de /api/sino/dispensados. Sem a rota (não é o dono, módulo antigo) não há × nem Limpar.
  let dispensados = new Map(), podeDispensar = false, limpar, linhaLimpa, prazoLimpa;
  const listados = new Map(); // chave -> modelo de cada item pintado, para o Limpar saber o que está na gaveta
  const oculto = m => podeDispensar && dispensado(m, dispensados);
  const modeloDaProposta = (p, multi) => itemDaProposta(p, { tipo: tipoDe(p), resumo: resumoDaProposta(p), multi, agentes, agora: Date.now() });
  const avisosVisiveis = () => feed.filter(a => !oculto(itemDoAviso(a)));
  const colheitaVisivel = () => colheita && !oculto(itemDaColheita(colheita.resumo));
  let caixaVoce, listaVoce, vazio, cabVoce, caixaSaber, filaCaixa, assinaturaVoce = '', assinaturaSaber = '';
  // Um pedido só, mesmo com o push e a presença pedindo juntos; e o mesmo /api/agente da Conversa (leitura-junta.mjs).
  let csrfLendo = null;
  // `{ renovar: true }`: o painel reiniciou e recusou o csrf guardado (decidir-aprovacao.mjs); lê o novo direto da rede.
  const pegarCsrf = async (o) => {
    if (o?.renovar) { const d = await (await fetch('/api/agente', { cache: 'no-store' })).json(); if (typeof d.csrf === 'string') csrf = d.csrf; return csrf; }
    return csrf || (csrf = await (csrfLendo ??= lerJunto('/api/agente').then(r => r.json()).then(d => d.csrf).finally(() => { csrfLendo = null; })));
  };
  escolherSozinho(pegarCsrf);
  const vivos = () => aprovacoes.filter(a => a.expira > Date.now());
  const ctx = () => ({ agentes, agora: Date.now() });

  function modelosVoce() {
    const c = ctx(), envios = new Map();
    for (const p of prospeccao.filter(x => x.tipo === 'envio')) { if (!envios.has(p.agente)) envios.set(p.agente, []); envios.get(p.agente).push(p); }
    return ordenar([
      ...(configuracao && !location.pathname.startsWith('/configuracoes') ? [itemDaConfiguracao(configuracao)] : []),
      ...vivos().map(a => itemDoPedido(a, c)),
      ...prospAvisos.map(a => itemDoAvisoDeProspeccao(a, c)),
      ...cardsEsperando.filter(cardNoSino).map(x => itemDoCardEsperando(x, c)),
      ...[...envios.values()].map(l => itemDosEnvios(l, c)),
      ...prospeccao.filter(x => x.tipo !== 'envio').map(p => itemDaPendenciaDeProspeccao(p, c)),
    ]).filter(m => !feitos.has(m.chave) && !oculto(m));
  }
  function contar() {
    const n = modelosVoce().length + nFila, novos = novosAvisos;
    contador.hidden = !n && !novos;
    contador.classList.toggle('n', n > 0); contador.classList.toggle('ponto', !n && novos > 0);
    contador.textContent = n ? (n > 9 ? '9+' : String(n)) : '';
    const partes = [];
    if (n) partes.push(tx`${n} ${n === 1 ? tx('coisa precisa') : tx('coisas precisam')} de você`);
    if (novos) partes.push(`${novos} ${novos === 1 ? tx('aviso novo') : tx('avisos novos')}`);
    botao.setAttribute('aria-label', partes.length ? tx`Notificações: ${partes.join(tx(' e '))}` : tx('Notificações'));
    if (cabVoce) { cabVoce.querySelector('.notif-n').textContent = n ? String(n) : ''; cabVoce.querySelector('.notif-dica').hidden = n < 2; }
    if (vazio) vazio.hidden = n > 0 || feitos.size > 0;
    if (limpar) { limpar.hidden = !podeDispensar; limpar.disabled = !(n || feitos.size || avisosVisiveis().length || colheitaVisivel()); }
  }

  // ---------- decisões ----------
  function resolver(m, texto) {
    const pos = [...listaVoce.children].findIndex(li => li.dataset.chave === m.chave);
    feitos.set(m.chave, { modelo: m, texto, pos: pos < 0 ? listaVoce.children.length : pos });
    contar(); pintarVoce();
  }
  const ocupar = (li, sim) => { for (const b of li?.querySelectorAll('.notif-pe button, .notif-dispensar') ?? []) b.disabled = sim; };
  const avisar = (li, texto) => { const r = li?.querySelector('.notif-retorno'); if (r) r.textContent = texto; };
  // Pedido de aprovação: no painel (conversa do próprio dono) quem decide é a conversa, então o clique leva até ela; nos outros
  // caminhos o POST decide e o servidor retoma. `evento` só no review aceito.
  async function decidirAprovacao(m, decisao, evento) {
    const a = m.pedido, li = listaVoce.querySelector(`[data-chave="${CSS.escape(m.chave)}"]`);
    if (a.caminho === 'painel' && !a.aprovador) { await decidirPedido(a, decisao, pegarCsrf); return; }
    ocupar(li, true); avisar(li, '');
    try {
      const { ok, erro } = await decidirPedido(a, decisao, pegarCsrf, evento);
      if (!ok) { avisar(li, erro || tx('Não foi possível concluir.')); ocupar(li, false); setTimeout(ler, 1500); return; }
      const texto = a.tipo === 'review'
        ? (decisao === 'aceitar' ? ESCOLHAS_DO_REVIEW.find(e => e.evento === evento)?.feito : tx('Review descartada. Nada vai ao GitHub; o rascunho fica lá.'))
        : m.feito?.[decisao];
      resolver(m, texto || (decisao === 'aceitar' ? tx('Aprovado.') : tx('Recusado.')));
      setTimeout(ler, 800);
    } catch { avisar(li, tx('O painel não respondeu.')); ocupar(li, false); }
  }
  async function decidirProspeccao(id, decisao) {
    const r = await fetch('/api/prospeccao/pendencias/decidir', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await pegarCsrf() }, body: JSON.stringify({ id, decisao }) });
    return r.ok ? { ok: true } : { ok: false, erro: (await r.json().catch(() => ({ erro: semJson(r.status) }))).erro || tx('Não foi possível concluir.'), status: r.status };
  }
  async function decidirPendencia(m, decisao, li) {
    ocupar(li, true); avisar(li, '');
    try {
      const r = await decidirProspeccao(m.pendencia.id, decisao);
      if (r.ok) { resolver(m, m.feito[decisao]); prospeccao = prospeccao.filter(x => x.id !== m.pendencia.id); return; }
      avisar(li, r.erro); if (r.status === 409) setTimeout(ler, 1500);
    } catch { avisar(li, tx('O painel não respondeu.')); }
    ocupar(li, false);
  }
  async function dispensar(m, x) {
    const li = x.closest('li'); ocupar(li, true);
    try {
      const r = await fetch('/api/prospeccao/avisos/visto', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await pegarCsrf() }, body: JSON.stringify({ id: m.aviso.id }) });
      // 404 = já visto em outra aba: some do mesmo jeito.
      if (r.ok || r.status === 404) { prospAvisos = prospAvisos.filter(a => a.id !== m.aviso.id); contar(); pintarVoce(); return; }
      avisar(li, (await r.json().catch(() => ({ erro: semJson(r.status) }))).erro || tx('Não foi possível concluir.'));
    } catch { avisar(li, tx('O painel não respondeu.')); }
    ocupar(li, false);
  }
  function acoesDe(m) {
    return {
      pri: (_, b) => {
        if (m.pri.acao === 'review') return abrirReview(m.pedido, { de: b, resumo: m.titulo, escolher: ev => decidirAprovacao(m, 'aceitar', ev), descartar: () => decidirAprovacao(m, 'recusar') });
        if (m.pri.acao === 'envios') return abrirEnvios(m, b);
        if (m.pendencia) return decidirPendencia(m, m.pri.acao, b.closest('li'));
        return decidirAprovacao(m, m.pri.acao);
      },
      sec: (_, b) => m.pendencia ? decidirPendencia(m, m.sec.acao, b.closest('li')) : decidirAprovacao(m, m.sec.acao),
      dispensar: m.dispensa ? dispensar : podeDispensar ? dispensarUm : undefined,
    };
  }

  // ---------- tirar do sino ----------
  const postar = async (rota, corpo) => {
    const r = await fetch(rota, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Painel-CSRF': await pegarCsrf() }, body: JSON.stringify(corpo) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({ erro: semJson(r.status) }))).erro || tx('Não foi possível concluir.'));
  };
  const emLotes = async (lista, f) => { for (let i = 0; i < lista.length; i += 300) await f(lista.slice(i, i + 300)); };
  function repintar() { contar(); pintarVoce(true); pintarSaber(true); fila?.atualizar(); }
  // Marca na hora (a lista não espera a rede); se o servidor recusa, volta como estava. Devolve as marcas de antes, para desfazer.
  async function dispensarModelos(modelos) {
    const itens = [...new Map(modelos.map(m => [m.chave, { chave: m.chave, versao: versaoDe(m) }])).values()];
    const antes = new Map(itens.map(i => [i.chave, dispensados.get(i.chave)]));
    for (const i of itens) dispensados.set(i.chave, i.versao);
    repintar();
    try { await emLotes(itens, lote => postar('/api/sino/dispensar', { itens: lote })); return { antes, itens }; }
    catch (e) { voltar(antes); throw e; }
  }
  function voltar(antes) {
    for (const [chave, versao] of antes) { if (versao === undefined) dispensados.delete(chave); else dispensados.set(chave, versao); }
    repintar();
  }
  async function dispensarUm(m, x) {
    const li = x.closest('li'), proximo = li?.nextElementSibling ?? li?.previousElementSibling;
    ocupar(li, true);
    try {
      await dispensarModelos([m]);
      const alvo = proximo?.isConnected ? proximo.querySelector('.notif-dispensar, button, a') : null;
      (alvo ?? gaveta.querySelector('.notif-x')).focus();
    } catch (e) { avisar(li, e.message || tx('O painel não respondeu.')); ocupar(li, false); }
  }
  function avisarLimpa(texto, desfazer) {
    clearTimeout(prazoLimpa);
    const t = el('span', texto); linhaLimpa.replaceChildren(t); linhaLimpa.hidden = false;
    if (desfazer) {
      const b = el('button', tx('Desfazer'), 'notif-desfazer'); b.type = 'button';
      b.addEventListener('click', () => { clearTimeout(prazoLimpa); linhaLimpa.hidden = true; linhaLimpa.replaceChildren(); desfazer(); });
      linhaLimpa.append(b); b.focus();
    }
    prazoLimpa = setTimeout(() => { linhaLimpa.hidden = true; linhaLimpa.replaceChildren(); }, 6000);
  }
  // Tudo o que está na gaveta agora, nos dois grupos (inclusive os avisos atrás de "Mostrar mais"). Sem pergunta: o Desfazer
  // fica 6 s na linha embaixo do cabeçalho.
  async function limparTudo() {
    const chaves = [...gaveta.querySelectorAll('.notif-scroll li.notif-item[data-chave]:not(.resolvido)')].map(li => li.dataset.chave);
    const modelos = [...chaves.map(c => listados.get(c)).filter(Boolean), ...avisosVisiveis().map(a => itemDoAviso(a, { agentes }))];
    const decididos = feitos.size; feitos.clear();
    if (!modelos.length) { if (decididos) repintar(); return; }
    limpar.disabled = true;
    try {
      const { antes, itens } = await dispensarModelos(modelos);
      avisarLimpa(tx('Notificações limpas.'), async () => {
        voltar(antes);
        try { await emLotes([...antes.keys()], lote => postar('/api/sino/desfazer', { chaves: lote })); }
        catch { for (const i of itens) dispensados.set(i.chave, i.versao); repintar(); avisarLimpa(tx('Não deu para desfazer.')); }
      });
    } catch (e) { avisarLimpa(e.message || tx('O painel não respondeu.')); contar(); }
  }
  async function lerDispensados() {
    try {
      const r = await fetch('/api/sino/dispensados', { cache: 'no-store' });
      // 403 (não é o dono) e 404 (servidor sem a rota): sem × nem Limpar. Outra falha (banco fora) guarda o que já tinha.
      if (r.status === 403 || r.status === 404) { podeDispensar = false; dispensados = new Map(); return; }
      if (!r.ok) return;
      const lista = (await r.json()).dispensados ?? [];
      dispensados = new Map(lista.filter(d => typeof d?.chave === 'string' && typeof d?.versao === 'string').map(d => [d.chave, d.versao]));
      podeDispensar = true;
    } catch {}
  }

  // ---------- pop-up das mensagens em ensaio ----------
  // Uma caixa por mensagem, todas marcadas: "Mandar N" aprova as marcadas e recusa as outras (só sai o que foi marcado).
  let popEnvios = null;
  function abrirEnvios(m, de) {
    if (!popEnvios) {
      popEnvios = el('dialog', undefined, 'rev-pop notif-msgs'); popEnvios.setAttribute('aria-labelledby', 'notif-msgs-titulo');
      popEnvios.addEventListener('click', e => { if (e.target === popEnvios) popEnvios.close(); });
      document.body.append(popEnvios);
    }
    const d = popEnvios, n = m.mensagens.length;
    const topo = el('header'), cab = el('div', undefined, 'rev-pop-cab'), x = el('button', '×', 'rev-pop-x');
    const h = el('h2', tx`${n === 1 ? tx('1 mensagem') : tx`${n} mensagens`} ${com('de', m.quem)}`, 'rev-pop-titulo'); h.id = 'notif-msgs-titulo';
    cab.append(h, el('p', tx('Só saem as marcadas. Desmarque as que não quer mandar.'), 'rev-pop-resumo'));
    x.type = 'button'; x.setAttribute('aria-label', tx('Fechar')); x.addEventListener('click', () => d.close()); topo.append(cab, x);
    const miolo = el('div', undefined, 'rev-pop-miolo notif-msgs-lista'); miolo.tabIndex = 0; miolo.setAttribute('aria-label', tx('Mensagens'));
    const mandar = el('button', '', 'rev-pop-pri'), nenhuma = el('button', tx('Não mandar nenhuma'), 'rev-pop-descartar'), retorno = el('p', undefined, 'notif-retorno');
    mandar.type = nenhuma.type = 'button'; retorno.setAttribute('role', 'status');
    const caixas = [];
    const rotular = () => {
      const k = caixas.filter(c => c.checked).length;
      mandar.textContent = !k ? tx('Marque ao menos uma') : k === n && n > 1 ? tx`Mandar as ${k}` : tx`Mandar ${k}`; mandar.disabled = !k;
    };
    for (const msg of m.mensagens) {
      const rotulo = el('label', undefined, 'notif-msg'), c = el('input'), quem = el('span');
      c.type = 'checkbox'; c.checked = true; c.value = String(msg.id); c.addEventListener('change', rotular); caixas.push(c);
      quem.append(el('b', msg.para), el('small', ` · ${msg.tipo}`));
      rotulo.append(c, quem, el('p', msg.texto)); miolo.append(rotulo);
    }
    rotular();
    const decidirTodas = async (aprovadas) => {
      mandar.disabled = nenhuma.disabled = true; retorno.textContent = tx('Mandando a decisão…');
      const erros = [];
      for (const msg of m.mensagens) {
        const r = await decidirProspeccao(msg.id, aprovadas.has(String(msg.id)) ? 'aprovar' : 'recusar').catch(() => ({ ok: false, erro: tx('O painel não respondeu.') }));
        if (r.ok) prospeccao = prospeccao.filter(p => p.id !== msg.id); else erros.push(`${msg.para}: ${r.erro}`);
      }
      if (erros.length) { retorno.textContent = erros.join(' '); nenhuma.disabled = false; rotular(); setTimeout(ler, 1500); return; }
      d.close(); const k = aprovadas.size;
      resolver(m, !k ? tx('Nenhuma mensagem sai.') : k === 1 ? tx('1 mensagem aprovada. Sai no próximo envio.') : tx`${k} mensagens aprovadas. Saem no próximo envio.`);
    };
    mandar.addEventListener('click', () => decidirTodas(new Set(caixas.filter(c => c.checked).map(c => c.value))));
    nenhuma.addEventListener('click', () => decidirTodas(new Set()));
    const acoes = el('div', undefined, 'rev-pop-acoes'); acoes.append(nenhuma, mandar);
    const pe = el('footer'); pe.append(retorno, acoes);
    d.replaceChildren(topo, miolo, pe);
    d.onclose = () => { if (de?.isConnected) de.focus(); };
    if (!d.open) d.showModal();
    miolo.focus();
  }

  // ---------- pintura ----------
  // Só repinta quando algo mudou (a leitura de 45 s e o relógio não tiram foco nem fecham o "Ver mais"); o foco e os
  // detalhes abertos voltam ao mesmo item.
  function pintarVoce(forcar = false) {
    if (!listaVoce) return;
    const vivosM = modelosVoce();
    const lista = [...vivosM];
    for (const [, f] of [...feitos].sort((a, b) => a[1].pos - b[1].pos)) lista.splice(Math.min(f.pos, lista.length), 0, { ...f.modelo, feitoTexto: f.texto });
    const assinatura = JSON.stringify([podeDispensar, lista.map(m => [m.chave, m.titulo, m.fazer, m.citacao, m.onde, m.vence, m.feitoTexto])]);
    if (!forcar && assinatura === assinaturaVoce) return;
    assinaturaVoce = assinatura;
    const foco = document.activeElement?.closest?.('#notif-voce li'), chaveFoco = foco?.dataset.chave, classeFoco = document.activeElement?.className;
    const abertos = new Set([...listaVoce.querySelectorAll('li details[open]')].map(d => d.closest('li').dataset.chave));
    listaVoce.replaceChildren(...lista.map(m => {
      listados.set(m.chave, m);
      const li = montarItem(m, acoesDe(m));
      if (abertos.has(m.chave)) li.querySelector('details')?.setAttribute('open', '');
      return li;
    }));
    if (chaveFoco) {
      const li = listaVoce.querySelector(`[data-chave="${CSS.escape(chaveFoco)}"]`);
      ((classeFoco && li?.querySelector(`.${CSS.escape(String(classeFoco).split(' ')[0])}`)) || li?.querySelector('button, a, summary') || li)?.focus?.();
    }
    vigiarPrazo(); contar();
  }
  const diaDe = q => { const d = new Date(q); d.setHours(0, 0, 0, 0); return d.getTime(); };
  function rotuloDia(q) {
    const hoje = diaDe(Date.now()), dia = diaDe(q);
    if (dia === hoje) return tx('Hoje');
    if (dia === hoje - 864e5) return tx('Ontem');
    const t = new Date(q).toLocaleDateString(locale, { weekday: 'long', day: '2-digit', month: '2-digit' });
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  let colheitaAberta = false;
  function pintarSaber(forcar = false) {
    if (!caixaSaber) return;
    const visiveis = avisosVisiveis(), comColheita = colheitaVisivel(), dispensar = podeDispensar ? dispensarUm : undefined;
    const assinatura = JSON.stringify([visiveis.slice(0, avisosMostrar).map(a => a.id), visiveis.length, destaque, comColheita && colheita.resumo, colheitaAberta, podeDispensar]);
    if (!forcar && assinatura === assinaturaSaber) return;
    assinaturaSaber = assinatura;
    const filhos = [el('h3', tx('Para saber'), 'notif-grupo-titulo')];
    let dia = null, ul = null;
    visiveis.slice(0, avisosMostrar).forEach((a, i) => {
      if (diaDe(a.quando) !== dia) { dia = diaDe(a.quando); filhos.push(el('p', rotuloDia(a.quando), 'notif-dia')); ul = el('ul', undefined, 'notif-itens'); filhos.push(ul); }
      const m = itemDoAviso(a, { novo: i < destaque, agentes }); listados.set(m.chave, m);
      ul.append(montarItem(m, { dispensar }));
    });
    if (visiveis.length > avisosMostrar) {
      const mais = el('button', tx`Mostrar mais ${Math.min(visiveis.length - avisosMostrar, 20)}`, 'notif-mostrar'); mais.type = 'button';
      mais.addEventListener('click', () => { avisosMostrar += 20; pintarSaber(); });
      filhos.push(mais);
    }
    if (comColheita) {
      filhos.push(el('p', tx('Esta semana'), 'notif-dia'));
      const mc = itemDaColheita(colheita.resumo); listados.set(mc.chave, mc);
      const ul2 = el('ul', undefined, 'notif-itens'), li = montarItem(mc, {
        sec: (_, b) => { colheitaAberta = !colheitaAberta; b.setAttribute('aria-expanded', String(colheitaAberta)); corpo.hidden = !colheitaAberta; },
        dispensar,
      });
      const corpo = el('div', undefined, 'notif-colheita-corpo'); corpo.id = 'notif-colheita-corpo'; corpo.hidden = !colheitaAberta; corpo.append(...colheita.grupos);
      const ver = li.querySelector('.notif-sec'); ver.setAttribute('aria-controls', corpo.id); ver.setAttribute('aria-expanded', String(colheitaAberta));
      li.classList.add('notif-colheita'); li.append(corpo); ul2.append(li); filhos.push(ul2);
    }
    caixaSaber.hidden = filhos.length === 1;
    caixaSaber.replaceChildren(...filhos);
  }
  // Pedido vencido some na hora; o relógio de 1 s só roda enquanto houver pedido na lista e repinta só o que mudou.
  let relogio = null;
  function vigiarPrazo() {
    if (!aprovacoes.length) { clearInterval(relogio); relogio = null; return; }
    if (relogio) return;
    relogio = setInterval(() => {
      if (vivos().length !== aprovacoes.length) aprovacoes = vivos();
      contar(); pintarVoce();
      if (!aprovacoes.length) { clearInterval(relogio); relogio = null; }
    }, 1000);
  }

  // ---------- leitura ----------
  async function lerAvisos() {
    try {
      const r = await fetch('/api/avisos', { cache: 'no-store' }); if (!r.ok) return;
      const d = await r.json(); feed = d.avisos ?? []; novosAvisos = gaveta?.classList.contains('aberta') ? 0 : d.novos ?? 0;
      if (avisosVistos && !gaveta?.classList.contains('aberta')) {
        const chegou = feed.filter(a => !avisosVistos.has(a.id));
        if (chegou.length) toast(chegou.length === 1 ? itemDoAviso(chegou[0]).titulo : tx`${chegou.length} avisos novos`);
      }
      avisosVistos = new Set(feed.map(a => a.id)); contar(); pintarSaber();
      soarNovos({ avisos: feed.map(a => [`aviso-${a.id}`, conversaDoLink(a.link)]) });
    } catch {}
  }
  async function marcarAvisosLidos() {
    if (!novosAvisos && !feed.length) return;
    novosAvisos = 0; contar();
    try { await pegarCsrf(); await fetch('/api/avisos/lidos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: '{}' }); } catch {}
  }
  // Nome e personagem de cada agente, para o rosto e o artigo, e se há esteira. Só o dono lê /api/agentes; sem ele, o id vira
  // nome. Uma leitura só, na abertura da página, dividida com a barra (leitura-junta.mjs).
  function lerAgentes() {
    return lendoAgentes ??= (async () => {
      try {
        const r = await lerJunto('/api/agentes'); if (r.status === 403) prospeccaoOff = true; if (!r.ok) return;
        const lista = (await r.json()).agentes ?? [];
        for (const a of lista) if (a?.id) agentes[a.id] = { nome: a.nome, personagem: a.personagem };
        temEsteira = lista.some(a => a && a.esteira !== undefined);
        prospeccaoOff = !lista.some(a => a?.tipo === 'prospeccao');
        assinaturaVoce = ''; pintarVoce(); assinaturaSaber = ''; pintarSaber();
      } catch {}
    })();
  }
  async function lerColheita() {
    try {
      const r = await fetch('/api/fila/colheita', { cache: 'no-store' }); if (!r.ok) return;
      const { texto, itens } = await r.json();
      // Semana sem nada (instalação nova, por exemplo): não há relatório para avisar.
      if (itens === 0 || typeof texto !== 'string' || !texto.trim()) { if (colheita) { colheita = null; pintarSaber(true); } return; }
      const g = agruparColheita(texto);
      colheita = { grupos: gruposDaColheita(g), resumo: resumoDaColheita(g) }; pintarSaber(true);
    } catch {}
  }
  function toast(texto) {
    botao.classList.remove('tem'); void botao.offsetWidth; botao.classList.add('tem');
    mostrarAviso(texto, { ms: 7000, acao: { texto: tx('Ver'), fazer: () => abrir() } });
  }
  // Fila compartilhada: cartão com o título em negrito e bullets; "Ver mais" abre o pop-up da proposta, ou a gaveta quando
  // são várias. Parado com o mouse em cima, não some.
  function toastDaProposta({ titulo, itens = [], id }) {
    botao.classList.remove('tem'); void botao.offsetWidth; botao.classList.add('tem');
    avisos ||= document.body.appendChild(el('div', undefined, 'notif-avisos'));
    const t = el('div', undefined, 'notif-cartao'); t.setAttribute('role', 'status');
    const some = () => { t.classList.add('saindo'); setTimeout(() => t.remove(), 250); };
    let prazo; const esperar = () => { prazo = setTimeout(some, 12000); };
    const x = el('button', '×', 'notif-cartao-x'); x.type = 'button'; x.setAttribute('aria-label', tx('Dispensar aviso')); x.addEventListener('click', some);
    const ver = el('button', tx('Ver mais'), 'notif-cartao-ver'); ver.type = 'button'; t.addEventListener('click', e => { if (e.target.closest('.notif-cartao-x')) return; some(); abrir(id); });
    t.append(el('strong', titulo));
    if (itens.length) { const ul = el('ul'); for (const i of itens) { const li = el('li'); if (i.rotulo) li.append(el('b', i.rotulo + ': ')); li.append(i.valor); ul.append(li); } t.append(ul); }
    t.append(ver, x);
    t.addEventListener('mouseenter', () => clearTimeout(prazo)); t.addEventListener('mouseleave', esperar);
    avisos.append(t); esperar();
  }
  function avisoDasPropostas(novas) {
    if (novas.length === 1) { const r = resumoDaProposta(novas[0]); return { titulo: r.titulo, itens: [{ rotulo: tx('Tipo'), valor: r.rotulo }, ...r.itens].slice(0, 3), id: novas[0].id }; }
    const itens = novas.slice(0, 3).map(p => ({ valor: resumoDaProposta(p).titulo }));
    if (novas.length > 3) itens.push({ valor: tx`e mais ${novas.length - 3}` });
    return { titulo: tx`${novas.length} novas propostas`, itens };
  }
  // Lida ao abrir a página e ao voltar à aba (não no relógio de 45 s): some sozinho quando os obrigatórios ficam prontos.
  // Sem toast: o número do sino já avisa, e um toast a cada página nova competiria com os avisos de verdade.
  async function lerConfiguracao() {
    if (configOff) return;
    try {
      const r = await fetch('/api/configuracoes', { cache: 'no-store' });
      if (r.status === 403 || r.status === 404) { configOff = true; configuracao = null; contar(); pintarVoce(); return; }
      if (!r.ok) return;
      const cfg = await r.json(), p = placar(cfg);
      configuracao = p.falta ? { prontos: p.prontos, total: p.total, faltam: OBRIGATORIOS.filter(k => contaNoPlacar(k, cfg) && !prontoDaConfig(k, cfg)), sessao: String(cfg.sessao || '0') } : null;
      contar(); pintarVoce();
    } catch {}
  }
  // `abertura === true`: a primeira leitura da página divide /api/aprovacoes/pendentes e /api/esteira/esperando com a barra e a Equipe (leitura-junta.mjs); as
  // outras (relógio, foco, depois de decidir) vão à rede. O evento do foco chega como argumento: por isso o `=== true`.
  async function ler(abertura) {
    try {
      lerAvisos();
      await lerAgentes();
      const [r, , ra, rp, rv, rc] = await Promise.all([fetch('/api/fila', { cache: 'no-store' }).catch(() => null), lerDispensados(), (abertura === true ? lerJunto('/api/aprovacoes/pendentes') : fetch('/api/aprovacoes/pendentes', { cache: 'no-store' })).catch(() => null), prospeccaoOff ? null : fetch('/api/prospeccao/pendencias', { cache: 'no-store' }).catch(() => null), prospeccaoOff ? null : fetch('/api/prospeccao/avisos', { cache: 'no-store' }).catch(() => null), temEsteira ? (abertura === true ? lerJunto('/api/esteira/esperando') : fetch('/api/esteira/esperando', { cache: 'no-store' })).catch(() => null) : null]);
      // Depois dos dispensados: o aviso da configuração confere se já foi tirado do sino.
      if (abertura !== undefined) lerConfiguracao();
      // Cada fonte vale por si: a fila de propostas que não abriu (banco fora, painel reiniciando) não segura os cards, os pedidos
      // e a Prospecção. Antes ela parava a leitura toda, e o card que já tinha andado ficava no sino.
      // 403: não é o dono, e o sino dele segue como sempre foi (só os avisos).
      if (r?.status === 403) return;
      const daFila = r?.ok ? await r.json().catch(() => null) : null;
      if (ra?.ok) aprovacoes = (await ra.json()).aprovacoes ?? [];
      // 404 (módulo desligado) e 403 (não é o dono) deixam a Prospecção fora do sino.
      if (rp?.status === 404) prospeccaoOff = true;
      prospeccao = rp?.ok ? (await rp.json().catch(() => ({}))).pendencias ?? [] : [];
      prospAvisos = rv?.ok ? (await rv.json().catch(() => ({}))).avisos ?? [] : [];
      cardsEsperando = rc?.ok ? (await rc.json().catch(() => ({}))).itens ?? [] : [];
      const pendentes = Array.isArray(daFila?.pendentes) ? daFila.pendentes : [], multipessoa = daFila?.multipessoa;
      if (daFila && !fila) nFila = pendentes.filter(p => !oculto(modeloDaProposta(p, multipessoa === true))).length;
      // Sem a fila desta vez, as propostas já conhecidas continuam conhecidas: na volta dela, nada vira "nova" à toa.
      const propostasConhecidas = daFila ? pendentes.map(p => p.id) : [...(conhecidas ?? [])].filter(id => !String(id).startsWith('aprov-'));
      const ids = new Set([...propostasConhecidas, ...aprovacoes.map(a => `aprov-${a.id}`)]);
      contar(); pintarVoce(); pintarSaber();
      if (conhecidas && !gaveta?.classList.contains('aberta')) {
        const novas = pendentes.filter(p => !conhecidas.has(p.id)), novosPedidos = aprovacoes.filter(a => !conhecidas.has(`aprov-${a.id}`));
        if (novosPedidos.length) toast(novosPedidos.length === 1 ? itemDoPedido(novosPedidos[0], ctx()).titulo : tx`${novosPedidos.length} pedidos esperando você`);
        else if (novas.length) {
          if (multipessoa === true) toastDaProposta(avisoDasPropostas(novas));
          else toast(novas.length === 1 ? tx`Nova proposta de @${novas[0].pessoa}` : tx`${novas.length} novas propostas para revisar`);
        }
      }
      conhecidas = ids;
      const comConversa = (lista, chave, conversaDe = () => null) => lista.map(x => [chave(x), conversaDe(x)]);
      soarNovos({
        pedidos: ra?.ok ? comConversa(aprovacoes, a => `aprov-${a.id}`, a => a.conversa ?? null) : null,
        propostas: daFila ? comConversa(pendentes, p => `fila-${p.id}`) : null,
        prospeccao: rp?.ok ? comConversa(prospeccao, p => `prosp-${p.id}`) : null,
        prospAvisos: rv?.ok ? comConversa(prospAvisos, a => `prosp-aviso-${a.id}`) : null,
        cards: rc?.ok ? comConversa(cardsEsperando.filter(cardNoSino), chaveDoCard, c => c.conversa ?? null) : null,
      });
      if (gaveta?.classList.contains('aberta')) fila?.atualizar();
    } catch {}
  }

  // ---------- push, no pé da gaveta ----------
  // O que fazer em cada falha de ativarPush (push.js). Os passos técnicos mostram o erro do navegador por baixo.
  const MOTIVO_PUSH = {
    negado: tx('O navegador bloqueou os avisos deste site. Clique no cadeado ao lado do endereço, ponha Notificações em Permitir e recarregue.'),
    'sem-resposta': tx('O pedido de permissão não foi respondido. No Chrome ele às vezes aparece só como um sino riscado na barra de endereço: clique nele e escolha Permitir.'),
    registro: tx('O navegador não registrou o serviço de avisos do painel. Recarregue a página e tente outra vez.'),
    chave: tx('O painel não entregou a chave dos avisos.'),
    inscricao: tx('O serviço de push do navegador recusou a inscrição. No Brave, ligue "Usar serviços do Google para mensagens push" em brave://settings/privacy.'),
    servidor: tx('O painel não guardou a inscrição deste aparelho.'),
  };
  function montarPush(caixa, ativarPush) {
    const bloqueado = Notification.permission === 'denied';
    const texto = el('p', bloqueado ? MOTIVO_PUSH.negado : tx('Receba estes avisos no celular, mesmo com o painel fechado.'), 'notif-push-texto');
    const msg = el('p', undefined, 'notif-push-msg'); msg.setAttribute('role', 'status'); msg.hidden = true;
    caixa.replaceChildren(texto);
    if (!bloqueado) {
      const ativar = el('button', tx('Ativar'), 'notif-push-ativar'); ativar.type = 'button';
      ativar.addEventListener('click', async () => {
        ativar.disabled = true; ativar.textContent = tx('Ativando…'); msg.hidden = true; caixa.classList.remove('erro');
        const r = await ativarPush({ csrf: pegarCsrf, pedirPermissao: true }).catch(e => ({ ok: false, motivo: 'registro', detalhe: String(e) }));
        if (r.ok) { caixa.classList.add('ok'); texto.textContent = tx('Avisos ativados neste aparelho.'); ativar.remove(); setTimeout(() => { caixa.hidden = true; }, 6000); return; }
        if (r.motivo === 'negado') { montarPush(caixa, ativarPush); return; }
        caixa.classList.add('erro'); ativar.disabled = false; ativar.textContent = tx('Tentar de novo');
        msg.replaceChildren(MOTIVO_PUSH[r.motivo] ?? tx('Não deu para ativar.'));
        if (r.detalhe) msg.append(el('code', r.detalhe));
        msg.hidden = false;
      });
      caixa.append(ativar, msg);
    }
    caixa.hidden = false;
  }

  async function montar() {
    fundo = el('div', undefined, 'notif-fundo'); gaveta = el('aside', undefined, 'notif vidro');
    gaveta.setAttribute('role', 'dialog'); gaveta.setAttribute('aria-modal', 'true'); gaveta.setAttribute('aria-labelledby', 'notif-titulo'); gaveta.tabIndex = -1;
    const cab = el('header'), x = el('button', '×', 'notif-x'); x.type = 'button'; x.setAttribute('aria-label', tx('Fechar notificações'));
    const t = el('h2', tx('Notificações')); t.id = 'notif-titulo';
    limpar = el('button', tx('Limpar'), 'notif-limpar'); limpar.type = 'button'; limpar.hidden = !podeDispensar; limpar.title = tx('Tira tudo do sino; nada é aprovado nem recusado');
    limpar.addEventListener('click', limparTudo);
    cab.append(t, limpar, x);
    linhaLimpa = el('p', undefined, 'notif-limpo'); linhaLimpa.setAttribute('role', 'status'); linhaLimpa.hidden = true;
    caixaVoce = el('section', undefined, 'notif-grupo voce'); caixaVoce.setAttribute('aria-labelledby', 'notif-h-voce');
    cabVoce = el('h3', tx('Precisa de você '), 'notif-grupo-titulo'); cabVoce.id = 'notif-h-voce';
    cabVoce.append(el('span', '', 'notif-n'), el('span', tx('o mais urgente primeiro'), 'notif-dica'));
    listaVoce = el('ul', undefined, 'notif-itens'); listaVoce.id = 'notif-voce';
    filaCaixa = el('div', undefined, 'notif-lista');
    vazio = el('p', tx('Nada esperando por você.'), 'notif-vazio');
    caixaVoce.append(cabVoce, listaVoce, filaCaixa, vazio);
    caixaSaber = el('section', undefined, 'notif-grupo saber'); caixaSaber.hidden = true;
    const push = el('div', undefined, 'notif-push'); push.hidden = true;
    import('/push.js').then(async ({ pushPossivel, pushAtivo, ativarPush }) => {
      if (!pushPossivel() || await pushAtivo()) return;
      montarPush(push, ativarPush);
    }).catch(() => {});
    const rolagem = el('div', undefined, 'notif-scroll');
    rolagem.append(caixaVoce, caixaSaber, push);
    gaveta.append(cab, linhaLimpa, rolagem); document.body.append(fundo, gaveta);
    pintarVoce(true); pintarSaber(true); contar();
    x.addEventListener('click', fechar); fundo.addEventListener('click', fechar);
    gaveta.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const f = [...gaveta.querySelectorAll('button:not(:disabled),a[href],summary,[tabindex]:not([tabindex="-1"])')].filter(n => n.offsetParent !== null); if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    const { criarFila } = await import('/fila.js'); await pegarCsrf();
    fila = criarFila({ container: filaCaixa, csrf: () => csrf, sino: { modelo: (p, o) => itemDaProposta(p, { ...o, agentes, agora: Date.now() }), oculto,
      montar: (m, a) => { listados.set(m.chave, m); return montarItem(m, { ...a, ...(podeDispensar && { dispensar: dispensarUm }) }); } },
      aoMudar: n => { nFila = n; contar(); }, aoExpirar: () => { location.href = '/entrar'; },
      aoResolver: () => { conhecidas = null; ler(); } });
  }
  async function abrir(idProposta) {
    if (!gaveta) await montar();
    fundo.classList.add('aberta'); gaveta.classList.add('aberta'); botao.setAttribute('aria-expanded', 'true');
    document.body.classList.add('notif-aberta'); destaque = novosAvisos; avisosMostrar = 8; pintarSaber(true);
    lerAgentes(); lerColheita();
    const lendo = fila.atualizar(); marcarAvisosLidos(); gaveta.querySelector('.notif-x').focus();
    // Espera a leitura: sem ela, a que termina por último trocaria "já foi resolvida" por "Nenhuma proposta pendente".
    if (idProposta) { await lendo; await fila.abrirProposta(idProposta); }
  }
  function fechar() {
    if (!gaveta?.classList.contains('aberta')) return;
    fundo.classList.remove('aberta'); gaveta.classList.remove('aberta'); botao.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('notif-aberta'); botao.focus();
    // O que foi decidido sai da lista ao fechar; aberto de novo, o sino mostra só o que ainda espera.
    if (feitos.size) { feitos.clear(); pintarVoce(true); }
    clearTimeout(prazoLimpa); if (linhaLimpa) { linhaLimpa.hidden = true; linhaLimpa.replaceChildren(); }
  }
  botao.addEventListener('click', () => gaveta?.classList.contains('aberta') ? fechar() : abrir());
  // Com um pop-up aberto (proposta, review, mensagens), o Esc fecha só ele e a gaveta fica.
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) fechar(); });
  // Item "Propostas" do menu: abre a gaveta sem recarregar a página. Com tecla de abrir em outra aba, o link segue normal.
  document.addEventListener('click', e => {
    const item = e.target.closest?.('#trilho [data-s="fila"]');
    if (!item || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); abrir();
  });
  let timer;
  const ligar = () => { clearInterval(timer); timer = setInterval(ler, 45000); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInterval(timer); else { ler(); ligar(); } });
  window.addEventListener('focus', ler);
  // A página que viu um card mudar (conversa.js) pede a releitura na hora; vários pedidos juntos viram uma leitura só.
  let pedidoDoCard;
  document.addEventListener('painel-sino', () => { clearTimeout(pedidoDoCard); pedidoDoCard = setTimeout(() => ler(), 250); });
  ler(true); ligar();
  vigiarBanco();
  // Toque no push de proposta (`?fila` ou `?fila=<id>`): abre a gaveta (e o pop-up dela, com id) e tira o parâmetro do endereço.
  const pedido = new URLSearchParams(location.search);
  if (pedido.has('fila')) { const idProposta = pedido.get('fila') || undefined; pedido.delete('fila'); history.replaceState(null, '', location.pathname + (pedido.size ? `?${pedido}` : '') + location.hash); abrir(idProposta); }
  // Push (ops/operacao/push.mjs): a aba aberta avisa que está aqui, e quem já deu permissão renova a inscrição.
  import('/push.js').then(({ inscreverPush, manterPresenca }) => {
    manterPresenca({ csrf: pegarCsrf });
    inscreverPush({ csrf: pegarCsrf }).catch(() => {});
  }).catch(() => {});
}
