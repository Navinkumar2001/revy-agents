// Banco fora do ar: uma faixa fixa no pé, em toda página com a barra. Sem ela o painel abria vazio ("nada esperando por
// você") e a mensagem enviada nessa hora se perdia sem ninguém saber por quê. Some sozinha quando o banco volta.
import { tx } from './idioma.mjs';

const NORMAL_MS = 45_000, FORA_MS = 8_000;

// O que a faixa diz, sem DOM. `comando` só vem para o dono, onde há um comando que resolve (GET /api/banco).
export function textoDoBanco({ banco, comando } = {}) {
  if (banco !== 'fora') return null;
  return { titulo: tx('O banco de dados está fora do ar.'), texto: tx('O que você enviar agora pode não ficar guardado.'), ...(comando && { ajuda: tx('Para ligar, rode na pasta do motor:'), comando }) };
}

export function vigiarBanco({ buscar = (...a) => fetch(...a), documento = document, agendar = setTimeout, cancelar = clearTimeout } = {}) {
  let faixa = null, relogio, lendo = false;
  function pintar(t) {
    if (!t) { faixa?.remove(); faixa = null; return; }
    if (faixa) return;
    const el = (tag, texto) => { const n = documento.createElement(tag); if (texto) n.textContent = texto; return n; };
    faixa = el('div'); faixa.id = 'aviso-banco'; faixa.setAttribute('role', 'alert');
    const frase = el('p'); frase.append(el('b', t.titulo), ` ${t.texto}`);
    faixa.append(frase);
    if (t.comando) { const p = el('p'); p.append(`${t.ajuda} `, el('code', t.comando)); faixa.append(p); }
    documento.body.append(faixa);
  }
  async function conferir() {
    if (lendo) return;
    lendo = true; cancelar(relogio);
    let espera = NORMAL_MS;
    try {
      const r = await buscar('/api/banco', { cache: 'no-store' });
      // Painel reiniciando ou sessão vencida não dizem nada sobre o banco: a faixa fica como está.
      if (r.ok) { const t = textoDoBanco(await r.json()); pintar(t); if (t) espera = FORA_MS; }
    } catch { /* sem rede */ } finally { lendo = false; }
    if (faixa) espera = FORA_MS;
    if (!documento.hidden) relogio = agendar(conferir, espera);
  }
  documento.addEventListener('visibilitychange', () => { if (documento.hidden) cancelar(relogio); else conferir(); });
  // Depois da abertura, para não disputar com as leituras da página.
  relogio = agendar(conferir, 1_200);
  return { conferir };
}
