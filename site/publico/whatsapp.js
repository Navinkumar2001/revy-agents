// Página do WhatsApp: sonda o estado a cada 5 s e redesenha. Todo texto do servidor entra por textContent.
const PERIODO_MS = 5000;
const $ = id => document.getElementById(id);
let rodada = 0;

const SITUACAO = { rodando: 'rodando', ok: 'concluído', falhou: 'falhou', interrompido: 'interrompido' };

function desde(valor) {
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function dica(dom, partes) {
  dom.replaceChildren();
  if (!partes) { dom.hidden = true; return; }
  for (const p of partes) {
    if (p.codigo) { const c = document.createElement('code'); c.textContent = p.codigo; dom.append(c); }
    else dom.append(p);
  }
  dom.hidden = false;
}

function cartao(titulo, pedido, { inicio }) {
  const caixa = document.createElement('div'); caixa.className = 'zap-pedido';
  const t = document.createElement('b'); t.textContent = titulo;
  const texto = document.createElement('p'); texto.textContent = pedido.texto ?? '';
  const meta = document.createElement('small');
  const partes = [SITUACAO[pedido.situacao] ?? String(pedido.situacao ?? '')];
  if (inicio && pedido.inicio !== undefined && desde(pedido.inicio)) partes.push(`desde ${desde(pedido.inicio)}`);
  meta.textContent = partes.join(' · ');
  caixa.append(t, texto, meta);
  if (pedido.resumo) { const r = document.createElement('p'); r.textContent = pedido.resumo; caixa.append(r); }
  return caixa;
}

function vazio(texto) { const p = document.createElement('p'); p.className = 'zap-vazio'; p.textContent = texto; return p; }

function desenharPedidos(pedido) {
  const lista = $('zap-pedidos'); lista.replaceChildren();
  const atual = pedido?.atual, ultimo = pedido?.ultimo;
  lista.append(atual ? cartao('Em andamento', atual, { inicio: true }) : vazio('Nenhum pedido em andamento.'));
  lista.append(ultimo ? cartao('Último pedido', ultimo, { inicio: false }) : vazio('Ainda não houve pedido.'));
}

function desenhar(estado) {
  const linha = $('zap-estado'), qr = $('zap-qr');
  const e = estado?.whatsapp;
  linha.dataset.s = e ?? 'fora';
  if (e === 'conectado') { linha.textContent = 'Conectado'; dica($('zap-dica'), null); }
  else if (e === 'qr') { linha.textContent = 'Leia o QR em WhatsApp > Aparelhos conectados'; dica($('zap-dica'), null); }
  else if (e === 'carregando') { linha.textContent = 'Carregando'; dica($('zap-dica'), null); }
  else {
    linha.dataset.s = 'fora';
    if (estado?.erro === 'sem-token') {
      linha.textContent = 'Sem token configurado';
      dica($('zap-dica'), ['Defina ', { codigo: 'PROSPECCAO_TOKEN' }, ' nos dois arquivos .env (o do painel e o do serviço).']);
    } else if (estado?.erro === 'token-invalido') {
      linha.textContent = 'Token recusado pelo serviço';
      dica($('zap-dica'), ['Confira se ', { codigo: 'PROSPECCAO_TOKEN' }, ' é o mesmo nos dois arquivos .env.']);
    } else {
      linha.textContent = 'Serviço fora';
      dica($('zap-dica'), ['Na VPS: ', { codigo: 'systemctl --user status lacerda-prospeccao' }]);
    }
  }
  if (e === 'qr') { rodada += 1; qr.src = `/api/whatsapp/qr?${rodada}`; qr.hidden = false; }
  else { qr.hidden = true; qr.removeAttribute('src'); }
  desenharPedidos(estado?.pedido);
}

async function atualizar() {
  try {
    const r = await fetch('/api/whatsapp/estado', { cache: 'no-store' });
    if (r.status === 401) { location.href = '/entrar'; return; }
    desenhar(r.ok ? await r.json() : { whatsapp: 'fora' });
  } catch {
    desenhar({ whatsapp: 'fora' });
  }
}

atualizar();
setInterval(atualizar, PERIODO_MS);
