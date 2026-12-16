// A vitrine da prévia: a imagem 1080×1350 que o lead recebe. Fundo escuro do molde em cima, "mesa" clara embaixo, o nome
// da loja grande, a linha da nota do Google, o site num notebook e num celular, e a assinatura de quem fez.
// Um HTML só para todos os moldes; as cores e fontes vêm do bloco `vitrine` do molde.json (`tokensDaVitrine`).
// Texto do lead entra escapado; token de molde passa por um formato fechado antes de virar CSS.

export const LARGURA = 1080;
export const ALTURA = 1350;

/** Sem bloco `vitrine` no molde.json: neutro, para molde de outra instalação continuar gerando. */
export const TOKENS_PADRAO = Object.freeze({
  dark: "#17191C", paper: "#ECECE9", ink: "#141517", muted: "#55585C", destaque: "#E0A43A",
  display: "'Instrument Sans', sans-serif", texto: "'Instrument Sans', sans-serif", peso: 600, tracking: "-0.02em", caixa: "none",
  fontes: "https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&display=block",
});

const COR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const FAMILIA = /^[A-Za-z0-9 ,'-]{1,120}$/;
const TRACKING = /^(?:0|-?(?:\d+|\d*\.\d+)(?:em|px))$/;
const FONTES = /^https:\/\/fonts\.googleapis\.com\/css2\?[A-Za-z0-9+:;@,.&=_%-]{1,400}$/;
const CAIXAS = ["none", "uppercase"];
const NOTA_ALTA = 4.5;

const confere = {
  dark: (v) => COR.test(v), paper: (v) => COR.test(v), ink: (v) => COR.test(v), muted: (v) => COR.test(v), destaque: (v) => COR.test(v),
  display: (v) => FAMILIA.test(v), texto: (v) => FAMILIA.test(v), peso: (v) => Number.isInteger(v) && v >= 100 && v <= 900 && v % 100 === 0,
  tracking: (v) => TRACKING.test(v), caixa: (v) => CAIXAS.includes(v), fontes: (v) => FONTES.test(v),
};

/** O bloco `vitrine` do molde.json com os padrões no que faltar. Campo fora do formato: erro com o nome do campo. */
export function tokensDaVitrine(bruto) {
  if (bruto === undefined || bruto === null) return { ...TOKENS_PADRAO };
  if (typeof bruto !== "object" || Array.isArray(bruto)) throw new Error("molde: vitrine deve ser um objeto");
  const tokens = { ...TOKENS_PADRAO };
  for (const [campo, valor] of Object.entries(bruto)) {
    if (!Object.hasOwn(confere, campo)) throw new Error(`molde: vitrine.${campo} desconhecido`);
    if (!confere[campo](valor)) throw new Error(`molde: vitrine.${campo} fora do formato`);
    tokens[campo] = valor;
  }
  return tokens;
}

export function escapar(s) {
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const numero = new Intl.NumberFormat("pt-BR");

/**
 * O miolo da linha da nota, já escapado, ou null para sumir com a linha.
 * Nota alta: "<b>4,8</b> no Google, 132 avaliações em Canoas". Nota baixa (como em `fraseNota`): só as avaliações.
 * Sem nota nem avaliações: só a cidade, sem a estrela. Sem nada: null.
 */
export function linhaDaNota({ nota, avaliacoes, cidade }) {
  const n = Number(nota), a = Number(avaliacoes);
  const temNota = Number.isFinite(n) && n > 0 && n <= 5;
  const temAval = Number.isInteger(a) && a > 0;
  const c = String(cidade ?? "").trim();
  const emCidade = c ? ` em ${escapar(c)}` : "";
  const aval = temAval ? `${numero.format(a)} ${a === 1 ? "avaliação" : "avaliações"}` : "";
  if (temNota && n >= NOTA_ALTA) {
    const forte = `<b>${n.toFixed(1).replace(".", ",")}</b> no Google`;
    return { estrela: true, html: aval ? `${forte}, ${aval}${emCidade}` : `${forte}${emCidade}` };
  }
  if (aval) return { estrela: true, html: `${aval} no Google${emCidade}` };
  if (c) return { estrela: false, html: escapar(c) };
  return null;
}

/** Quem assina: uma linha curta. Fora disso, a vitrine sai sem nome. */
export function assinaturaSegura(nome) {
  const s = typeof nome === "string" ? nome.trim() : "";
  return s.length >= 2 && s.length <= 60 && !/[\r\n\t]/.test(s) ? s : null;
}

/**
 * O HTML da vitrine. `pc` e `cel`: caminhos (mesma origem) dos renders do site, 1440×900 e 390×844.
 * `dados = { nome, nota, avaliacoes, cidade, assinatura }`; `tokens` vem de `tokensDaVitrine`.
 */
export function montarHtmlVitrine({ tokens, dados, pc, cel }) {
  const t = tokensDaVitrine(tokens);
  const nome = String(dados.nome ?? "");
  const tamanho = nome.length > 28 ? 84 : nome.length > 18 ? 104 : 118;
  const nota = linhaDaNota(dados);
  const quem = assinaturaSegura(dados.assinatura);
  const linhaNota = nota
    ? `<p class="nota">${nota.estrela ? `<span class="estrelas" aria-hidden="true">★</span>` : ""}<span>${nota.html}</span></p>`
    : "";
  const assina = quem ? `Prévia feita para vocês por <b>${escapar(quem)}</b>` : "Prévia feita para vocês";
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<link href="${escapar(t.fontes)}" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0}
body{width:${LARGURA}px;height:${ALTURA}px;overflow:hidden;background:${t.dark};font-family:${t.texto};color:${t.paper};position:relative}
.mesa{position:absolute;left:0;right:0;bottom:0;height:520px;background:${t.paper}}
.topo{position:absolute;left:84px;right:84px;top:92px}
.nome{font-family:${t.display};font-weight:${t.peso};font-size:${tamanho}px;line-height:.95;letter-spacing:${t.tracking};text-transform:${t.caixa};text-wrap:balance;max-width:880px}
.nota{display:flex;align-items:center;gap:14px;margin-top:30px;font-size:30px;font-weight:500;opacity:.92}
.nota b{font-weight:600}
.estrelas{color:${t.destaque};font-size:28px;letter-spacing:3px}
.note{position:absolute;left:66px;top:440px;width:880px}
.tela{position:relative;background:#0c0d0e;border-radius:22px 22px 6px 6px;padding:16px 16px 18px}
.tela img{display:block;width:100%;height:auto;border-radius:6px}
.cam{position:absolute;top:6px;left:50%;width:6px;height:6px;margin-left:-3px;border-radius:50%;background:#2a2c2f}
.base{height:24px;margin:0 -46px;background:linear-gradient(#d9dadc,#b9bbbe);border-radius:2px 2px 20px 20px;position:relative}
.base:before{content:"";position:absolute;left:50%;top:0;width:150px;margin-left:-75px;height:9px;background:#a9abae;border-radius:0 0 10px 10px}
.sombra-note{position:absolute;left:20px;top:1010px;width:920px;height:40px;border-radius:50%;background:rgba(0,0,0,.28);filter:blur(22px)}
.cel{position:absolute;left:760px;top:560px;width:272px;padding:11px;background:#0c0d0e;border-radius:44px;box-shadow:0 40px 60px -20px rgba(0,0,0,.55),inset 0 0 0 2px #2b2d30}
.cel .vidro{background:#fff;border-radius:34px;padding-top:40px;overflow:hidden}.cel img{display:block;width:100%}
.ilha{position:absolute;top:22px;left:50%;width:74px;height:22px;margin-left:-37px;border-radius:12px;background:#0c0d0e}
.assina{position:absolute;left:84px;bottom:64px;font-size:24px;color:${t.muted};font-weight:500}
.assina b{color:${t.ink};font-weight:600}
</style></head><body>
<div class="mesa"></div>
<div class="topo">
  <h1 class="nome">${escapar(nome)}</h1>
  ${linhaNota}
</div>
<div class="sombra-note"></div>
<div class="note"><div class="tela"><span class="cam"></span><img src="${escapar(pc)}" alt=""></div><div class="base"></div></div>
<div class="cel"><div class="vidro"><img src="${escapar(cel)}" alt=""></div><span class="ilha"></span></div>
<p class="assina">${assina}</p>
</body></html>`;
}
