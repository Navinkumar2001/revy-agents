// Página do WhatsApp: sonda o estado a cada 5 s e redesenha. Todo texto do servidor entra por textContent.
const PERIODO_MS = 5000;
const $ = id => document.getElementById(id);
let rodada = 0;
let sondando = false;

const SITUACAO = { rodando: 'rodando', ok: 'concluído', falhou: 'falhou', interrompido: 'interrompido pelo reinício' };

function quando(valor) {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

// O que só quem instalou usa (variável, comando) fica recolhido em "Detalhes"; a frase de cima é para o dono.
function dica(partes) {
  const dom = $('zap-dica');
  dom.replaceChildren();
  if (!partes) { $('zap-detalhes').hidden = true; return; }
  for (const p of partes) {
    if (p.codigo) { const c = document.createElement('code'); c.textContent = p.codigo; dom.append(c); }
    else dom.append(p);
  }
  $('zap-detalhes').hidden = false;
}

function linhaDoPedido(rotulo, pedido, { emCurso }) {
  const linha = document.createElement('div'); linha.className = 'zap-pedido';
  const r = document.createElement('b'); r.textContent = rotulo;
  const texto = document.createElement('p'); texto.className = 'zap-texto'; texto.textContent = pedido.texto ?? '';
  const meta = document.createElement('small');
  const situacao = SITUACAO[pedido.situacao] ?? String(pedido.situacao ?? '');
  const hora = quando(emCurso ? pedido.inicio : (pedido.fim ?? pedido.inicio));
  meta.textContent = hora ? `${situacao}, ${emCurso ? 'desde' : 'em'} ${hora}` : situacao;
  linha.append(r, texto, meta);
  if (pedido.resumo) { const s = document.createElement('p'); s.className = 'zap-resumo'; s.textContent = pedido.resumo; linha.append(s); }
  return linha;
}

function desenharPedidos(pedido, { lido }) {
  const lista = $('zap-pedidos'); lista.replaceChildren();
  const atual = pedido?.atual, ultimo = pedido?.ultimo;
  if (atual) lista.append(linhaDoPedido('Em andamento', atual, { emCurso: true }));
  if (ultimo) lista.append(linhaDoPedido('Último', ultimo, { emCurso: false }));
  if (atual || ultimo) return;
  const vazio = document.createElement('p'); vazio.className = 'zap-vazio';
  vazio.textContent = lido
    ? 'Nenhum pedido ainda. No chat, peça "roda a prospecção" e ele aparece aqui.'
    : 'Os pedidos aparecem aqui quando a prospecção responder.';
  lista.append(vazio);
}

function estadoDaPilula(texto, s) { const p = $('zap-estado'); p.textContent = texto; p.dataset.s = s; }

function desenhar(estado) {
  const e = estado?.whatsapp, msg = $('zap-msg'), qr = $('zap-qr');
  const parear = e === 'qr';
  $('zap-parear').hidden = !parear;
  if (e === 'conectado') {
    estadoDaPilula('Conectado', 'conectado');
    msg.textContent = 'O WhatsApp está conectado e responde sozinho a quem escrever.'; dica(null);
  } else if (parear) {
    estadoDaPilula('Esperando o celular', 'qr');
    msg.textContent = ''; dica(null);
  } else if (e === 'carregando') {
    estadoDaPilula('Conectando…', 'carregando');
    msg.textContent = 'A prospecção está abrindo o WhatsApp. Leva alguns segundos.'; dica(null);
  } else if (estado?.erro === 'sem-acesso') {
    estadoDaPilula('Sem acesso', 'fora');
    msg.textContent = 'Só o dono do painel vê o WhatsApp da prospecção.'; dica(null);
  } else if (estado?.erro === 'sem-token') {
    estadoDaPilula('Não configurada', 'fora');
    msg.textContent = 'O painel ainda não foi ligado à prospecção. Avise quem instalou o Revy Agents.';
    dica(['Defina ', { codigo: 'PROSPECCAO_TOKEN' }, ' nos dois arquivos .env (o do Revy Agents e o do serviço) e reinicie o painel.']);
  } else if (estado?.erro === 'token-invalido') {
    estadoDaPilula('Acesso recusado', 'fora');
    msg.textContent = 'A prospecção recusou o acesso do painel. Avise quem instalou o Revy Agents.';
    dica(['Confira se ', { codigo: 'PROSPECCAO_TOKEN' }, ' é o mesmo nos dois arquivos .env.']);
  } else {
    estadoDaPilula('Fora do ar', 'fora');
    msg.textContent = 'A prospecção não respondeu. Avise quem instalou o Revy Agents.';
    dica(['No servidor: ', { codigo: 'systemctl --user list-units "*prospeccao*"' }]);
  }
  if (parear) { rodada += 1; qr.src = `/api/whatsapp/qr?${rodada}`; qr.hidden = false; }
  else { qr.hidden = true; qr.removeAttribute('src'); }
  desenharPedidos(estado?.pedido, { lido: Boolean(estado?.pedido) });
}

// O QR pode trocar entre o estado e a imagem (404 por um instante): some a imagem quebrada até a próxima sonda.
$('zap-qr').addEventListener('error', () => $('zap-qr').classList.add('falhou'));
$('zap-qr').addEventListener('load', () => $('zap-qr').classList.remove('falhou'));

async function atualizar() {
  if (sondando) return; // resposta lenta não se sobrepõe à próxima sonda
  sondando = true;
  try {
    const r = await fetch('/api/whatsapp/estado', { cache: 'no-store' });
    if (r.status === 401) { location.href = '/entrar'; return; }
    if (r.status === 403) { desenhar({ whatsapp: 'fora', erro: 'sem-acesso' }); return; }
    desenhar(r.ok ? await r.json() : { whatsapp: 'fora' });
  } catch {
    desenhar({ whatsapp: 'fora' });
  } finally {
    sondando = false;
  }
}

atualizar();
setInterval(atualizar, PERIODO_MS);
