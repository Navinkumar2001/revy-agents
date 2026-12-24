// A aba Monitor dos Ajustes: Consumo, Saúde, Erros e Atividade, lidos do mesmo /api/estado do Mapa (só o dono). Cor só
// onde diz algo: a marca do serviço nas cores dela, o rosto do agente, o ponto e o rótulo do estado.
import { locale, tx } from './idioma.mjs';
import { FUSO } from './fuso.mjs';
import { marcaFonte } from '/galaxia.mjs';
import { nomeDoModelo, dolar } from '/modelos-ui.js';
import { mostrarAviso } from '/toast.mjs';
import { botao, cartao, esc, inicial, ler, linha, pedir, pintarCores, rosto, selo, svg } from '/ajustes-pecas.mjs';

const ABAS = [['consumo', tx('Consumo')], ['saude', tx('Saúde')], ['erros', tx('Erros')], ['atividade', tx('Atividade')]];
const quando = (iso) => (iso ? new Intl.DateTimeFormat(locale, { timeZone: FUSO, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '');
const PONTO = { ok: 'ok', atencao: 'atencao', problema: 'problema' };
const ESTADO_TXT = { ok: tx('Funcionando'), atencao: tx('Atenção'), problema: tx('Com problema'), 'sem-informacao': tx('Desligado') };
const ORIGEM = { cron: tx('Rotina'), tool: tx('Ferramenta'), timer: tx('Relógio das rotinas'), agente: tx('Agente'), mcps: tx('Conexões') };
const PROVEDOR = { 'opencode-go': 'OpenCode Go', opencode: 'OpenCode', deepseek: 'DeepSeek' };
const PAPEL = { principal: tx('Principal'), reserva: tx('Reserva'), outro: tx('Fora da configuração') };

// A pastilha com a marca oficial (galaxia.mjs); sem marca, o ícone da linha num tom.
// Nomes que o registro de uso dá a um app cuja marca o motor guarda com outro nome.
const APELIDOS = { gmail: 'email', googledrive: 'drive' };
function marca(id, modelo, reserva = 'ligar', tom = 'azul', imagem) {
  const m = marcaFonte(APELIDOS[id] ?? id, modelo) ?? (imagem ? marcaFonte(id, modelo, imagem) : null);
  if (!m) return selo(reserva, tom);
  return `<span class="aj-marca${m.clara ? ' clara' : ''}" aria-hidden="true"><svg viewBox="${esc(m.vb)}">${m.miolo}</svg></span>`;
}

export function montarMonitor(lugar, { sub, aoMudarSub }) {
  let estado = null, pessoas = new Map(), agentes = new Map(), liberando = null;
  const nomeDe = (id) => pessoas.get(id) ?? id;
  const faceDe = (id) => agentes.get(id) ?? null;
  const vazio = (t) => `<p class="aj-vazio">${t}</p>`;

  const consumo = () => {
    const u = estado.consumo;
    if (!u) return cartao(vazio(tx('Sem bloco de consumo.')));
    const barra = (f) => { const pct = Math.min(100, Math.round((f ?? 0) * 100)); return `<div class="aj-barra ${pct >= 95 ? 'cheio' : pct >= 80 ? 'quase' : ''}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><b data-p="${pct}"></b></div>`; };
    const linhas = u.pessoas.map((p) => {
      const nome = nomeDe(p.id), extra = p.teto.extraHoje ? tx` · ${dolar(p.teto.extraHoje)} a mais hoje` : '';
      const texto = p.hoje ? tx`${dolar(p.hoje.usd)} de ${dolar(p.teto.usdPorDia)}${extra}` : tx('Sem leitura do uso de hoje.');
      const nota = p.estourou && p.teto.bloqueia ? `<em class="aj-estado problema">${tx('Parou por hoje')}</em>` : !p.teto.bloqueia ? `<em class="aj-nota-curta">${tx('O dono não é bloqueado')}</em>` : '';
      const liberar = `<span class="aj-acao">${p.teto.bloqueia ? botao('liberar', tx('Liberar mais'), '', ` data-v="${esc(p.id)}" aria-expanded="${liberando === p.id}"`) : ''}</span>`;
      const form = liberando === p.id ? `<div class="aj-liberar">${botao('hoje', tx('Só hoje: + US$ 0,50'), 'cheio', ` data-v="${esc(p.id)}"`)}<label>${tx('Teto de todo dia, em dólar')}<input inputmode="decimal" id="aj-teto" value="${esc(String(p.teto.usdPorDia - (p.teto.extraHoje || 0)).replace('.', ','))}"></label>${botao('teto', tx('Mudar teto'), '', ` data-v="${esc(p.id)}"`)}</div>` : '';
      return `<div class="aj-linha aj-uso">${inicial(p.id, nome)}<div class="aj-txt"><b>${esc(nome)}</b><span>${texto}</span>${nota}</div>${barra(p.fracao)}${liberar}${form}</div>`;
    }).join('');
    const porModelo = new Map();
    for (const p of u.pessoas) for (const m of p.hoje?.porModelo ?? []) { const a = porModelo.get(m.modelo) ?? { usd: 0, respostas: 0 }; a.usd += m.usd; a.respostas += m.respostas; porModelo.set(m.modelo, a); }
    const modelos = [...porModelo].sort((a, b) => b[1].usd - a[1].usd).map(([ref, m]) => linha(marca('modelo', ref, 'modelo', 'roxo'), esc(nomeDoModelo(ref)), m.respostas === 1 ? tx('1 resposta') : tx`${m.respostas} respostas`, `<span class="aj-valor">${dolar(m.usd)}</span>`)).join('');
    const provedores = u.provedores.map((p) => {
      const saldo = p.estado === 'falha' ? tx('Falha na medição') : p.saldo ? tx`${dolar(p.saldo.valor)} de saldo` : (p.motivo || tx('sem medição'));
      const detalhe = [PAPEL[p.papel] ?? p.papel, String(p.modelo ?? '').split('/').slice(1).join('/')].filter(Boolean).join(' · ');
      return linha(marca(p.id, p.modelo, 'modelo', 'roxo'), esc(PROVEDOR[p.id] ?? p.id), esc(detalhe), `<span class="aj-valor ${p.abaixoDoPiso || p.estado === 'falha' ? 'ruim' : ''}">${esc(saldo)}</span>`);
    }).join('');
    return cartao(linhas || vazio(tx('Nenhuma pessoa cadastrada.')), { titulo: tx('Hoje por pessoa'), lado: u.total ? `<span class="aj-valor">${dolar(u.total.usd)}</span>` : '' })
      + cartao(modelos || vazio(tx('Nenhum uso registrado hoje.')), { titulo: tx('Hoje por modelo') })
      + (provedores ? cartao(provedores, { titulo: tx('Provedores') }) : '');
  };

  const ICONE_SAUDE = { telegram: 'telegram', 'canal-whatsapp': 'whatsapp' };
  const DE_SAUDE = { agente: ['agentes', 'coral'], rotinas: ['relogio', 'laranja'], avisos: ['sino', 'amarelo'], config: ['ajustes', 'azul'] };
  const saude = () => {
    const s = estado.saude;
    if (!s) return cartao(vazio(tx('Sem leitura da saúde.')));
    return cartao(s.itens.map((i) => {
      const [icone, tom] = DE_SAUDE[i.id] ?? ['ligar', 'ciano'];
      return linha(ICONE_SAUDE[i.id] ? marca(ICONE_SAUDE[i.id]) : selo(icone, tom), esc(i.nome), esc(i.texto), `<span class="aj-estado ${PONTO[i.estado] ?? 'sem'}"><i></i>${ESTADO_TXT[i.estado] ?? ESTADO_TXT['sem-informacao']}</span>`);
    }).join(''), { titulo: esc(s.resumo) });
  };

  const erros = () => {
    const g = estado.errosRepetidos ?? [];
    return cartao(g.map((e) => {
      const quem = e.pessoas.map(nomeDe).join(', ');
      return linha(selo(e.origem === 'cron' || e.origem === 'timer' ? 'relogio' : e.origem === 'mcps' ? 'ligar' : 'agentes', 'coral'), `${esc(ORIGEM[e.origem] ?? e.origem)}: ${esc(e.tipo)}`,
        esc([quem, tx`Primeira: ${quando(e.primeira)}. Última: ${quando(e.ultima)}.`].filter(Boolean).join('. ')), `<span class="aj-valor ruim">${e.total}×</span>`);
    }).join('') || vazio(tx('Nenhum erro registrado nos últimos 7 dias.')), { titulo: tx('Nesta semana') });
  };

  const atividade = () => {
    const crons = new Map((estado.crons ?? []).map((c) => [c.id, c]));
    const fontes = new Map((estado.conexoes ?? []).map((f) => [f.id, f]));
    const linhas = (estado.atividade ?? []).map((e) => {
      const rotina = e.cronId ? crons.get(e.cronId) : null, agente = rotina ? faceDe(rotina.agente ?? 'revy') : null;
      const fonte = e.fonte && e.fonte !== 'brain' ? e.fonte : null;
      const desenho = agente ? rosto(agente) : fonte ? marca(fonte, null, 'ligar', 'ciano', fontes.get(fonte)?.marca) : selo(e.origem === 'cron' || e.origem === 'timer' ? 'relogio' : 'agentes', 'laranja');
      const nome = rotina ? (rotina.nome || tx('Rotina')) : fonte ? (fontes.get(fonte)?.nome ?? fonte) : (ORIGEM[e.origem] ?? e.origem);
      const texto = [agente?.nome, e.pessoa ? nomeDe(e.pessoa) : tx('Sistema'), quando(e.quando)].filter(Boolean).join(' · ');
      const [classe, rotulo] = e.status === 'falha' ? ['problema', tx('Falhou')] : e.status === 'entregue' ? ['ok', tx('Feito')] : ['sem', tx('Sem entrega')];
      return linha(desenho, esc(nome), esc(texto), `<span class="aj-estado ${classe}"><i></i>${rotulo}</span>`);
    }).join('');
    return cartao(linhas || vazio(tx('Nenhuma atividade registrada.')), { titulo: tx('Atividade recente') });
  };

  const CORPO = { consumo, saude, erros, atividade };
  const pintar = () => {
    const atual = CORPO[sub] ? sub : 'consumo';
    lugar.innerHTML = `<div class="aj-seg" role="group" aria-label="${tx('Monitor')}">${ABAS.map(([k, t]) => `<button type="button" data-a="sub" data-v="${k}" aria-pressed="${k === atual}">${t}</button>`).join('')}</div>`
      + (estado ? CORPO[atual]() : cartao(vazio(tx('Lendo…'))));
    pintarCores(lugar);
  };
  const carregar = async () => {
    const [e, ag] = await Promise.all([ler('/api/estado'), ler('/api/agentes').catch(() => ({ agentes: [] }))]);
    estado = e; pessoas = new Map((e.pessoas ?? []).map((p) => [p.id, p.nome])); agentes = new Map(ag.agentes.map((a) => [a.id, a]));
    pintar();
  };
  const liberar = async (id, modo, usd) => {
    if (!(usd > 0 && usd <= 1000)) return mostrarAviso(tx('Use um valor entre 0,01 e 1000.'));
    try { await pedir('/api/consumo/liberar', { pessoa: id, modo, usd }); liberando = null; mostrarAviso(tx('Liberado.')); await carregar(); }
    catch (e) { mostrarAviso(e.message, { ms: 8000 }); }
  };
  lugar.onclick = (ev) => {
    const b = ev.target.closest('[data-a]'); if (!b) return;
    const v = b.dataset.v;
    if (b.dataset.a === 'sub') { sub = v; liberando = null; aoMudarSub(v); pintar(); lugar.querySelector(`[data-v="${v}"]`)?.focus(); }
    else if (b.dataset.a === 'liberar') { liberando = liberando === v ? null : v; pintar(); lugar.querySelector('#aj-teto')?.focus(); }
    else if (b.dataset.a === 'hoje') liberar(v, 'hoje', 0.5);
    else if (b.dataset.a === 'teto') liberar(v, 'teto', Number(lugar.querySelector('#aj-teto').value.replace(',', '.')));
  };
  pintar();
  return carregar().catch((e) => { lugar.innerHTML = cartao(vazio(esc(e.message))); });
}
