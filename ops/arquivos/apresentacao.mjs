// Modelo "apresentacao": PDF e HTML em páginas 16:9 (1280 x 720), uma ideia por página.
// Peças: capa, divisória, cartões de número, colunas, pares, tabela, gráfico, preço, fotos e encerramento.
// As cores e fontes vêm do design de quem pediu (lerTokens). O conteúdo já chega validado por validarConteudo (arquivos.mjs), com conferirPaginas.
import { esc, fmt, formatosDaTabela, numerica, ehNumero, svgGrafico, totaisTabela } from "./arquivos.mjs";

const ENFASE = /\*([^*\n]+)\*/g;
// "O plano, linha a *linha*": a palavra entre asteriscos sai em serifa itálica.
const enfase = (s) => esc(s).replace(ENFASE, "<em>$1</em>");
// No parágrafo, "**trecho**" sai em negrito.
const NEGRITO = /\*\*([^*\n]+)\*\*/g;
const negrito = (s) => esc(s).replace(NEGRITO, "<strong>$1</strong>");
const semEnfase = (s) => (typeof s === "string" ? s.replace(NEGRITO, "$1").replace(ENFASE, "$1") : s);

// Linhas de tabela por página; com nota ou conclusão sobra menos espaço.
const LINHAS_PAGINA = 13;

// Outros formatos (Word, planilha, PowerPoint, relatório A4) ainda não têm as peças da apresentação:
// elas viram itens e parágrafos, para nenhum conteúdo se perder.
export function comoRelatorio(c) {
  return {
    ...c,
    titulo: semEnfase(c.titulo),
    ...(c.subtitulo ? { subtitulo: semEnfase(c.subtitulo) } : {}),
    secoes: c.secoes.map(({ foto, fotoLado, mosaico, ...s }) => {
      const itens = [...(s.itens ?? [])];
      for (const x of s.numeros ?? []) itens.push(`${x.valor}: ${x.rotulo}${x.detalhe ? ` (${x.detalhe})` : ""}`);
      for (const x of s.colunas ?? []) itens.push(`${x.rotulo ? `${x.rotulo}, ` : ""}${x.titulo}${x.texto ? `: ${x.texto}` : ""}`);
      for (const x of s.pares ?? []) itens.push(`${x.termo}: ${x.texto}`);
      if (s.preco) for (const x of [...s.preco.linhas, s.preco.total]) itens.push(`${x.rotulo}: ${x.valor}`);
      const paragrafos = (s.paragrafos ?? []).map(semEnfase);
      const fotos = [foto, fotoLado, ...(mosaico ?? [])].filter(Boolean);
      const legendas = fotos.map((f) => `Imagem${f.legenda ? `: ${f.legenda}` : ""}`);
      for (const t of [...legendas, s.preco?.nota, s.tabela?.nota, s.conclusao]) if (t) paragrafos.push(t);
      const r = { ...s, ...(s.titulo ? { titulo: semEnfase(s.titulo) } : {}) };
      if (itens.length) r.itens = itens;
      if (paragrafos.length) r.paragrafos = paragrafos;
      return r;
    }),
  };
}

// Tabela longa vira páginas seguidas com o mesmo título; resultado, total e nota só na última.
function paginas(secoes) {
  const saida = [];
  for (const s of secoes) {
    const t = s.tabela;
    const cabe = LINHAS_PAGINA - (t?.nota ? 2 : 0) - (s.conclusao ? 2 : 0) - (s.paragrafos?.length ?? 0);
    if (!t || t.linhas.length <= cabe) { saida.push(s); continue; }
    for (let i = 0; i < t.linhas.length; i += cabe) {
      const ultima = i + cabe >= t.linhas.length;
      const tabela = { ...t, linhas: t.linhas.slice(i, i + cabe), destaques: (t.destaques ?? []).filter((d) => d >= i && d < i + cabe).map((d) => d - i) };
      if (!ultima) { delete tabela.resultado; delete tabela.total; delete tabela.nota; }
      tabela.totaisDe = t;
      saida.push({ ...s, tabela, ...(i ? { paragrafos: undefined, titulo: s.titulo, continua: true } : {}), ...(ultima ? {} : { conclusao: undefined }) });
    }
  }
  return saida;
}

function tabela(t) {
  const formatos = formatosDaTabela(t.totaisDe ?? t);
  const n = (j, v) => (numerica(formatos[j]) || ehNumero(v) ? ' class="n"' : "");
  const destaques = new Set(t.destaques ?? []);
  const ultima = t.linhas.length - 1;
  const corpo = t.linhas.map((l, i) => {
    const classe = t.resultado && i === ultima ? "resultado" : destaques.has(i) ? "destaque" : "";
    return `<tr${classe ? ` class="${classe}"` : ""}>${l.map((v, j) => `<td${n(j, v)}>${esc(fmt(v, formatos[j]))}</td>`).join("")}</tr>`;
  }).join("");
  const totais = t.total ? totaisTabela(t.totaisDe ?? t) : null;
  const pe = totais ? `<tfoot><tr>${totais.map((v, j) => (j === 0 ? "<td>Total</td>" : `<td${n(j, v)}>${v === null ? "" : esc(fmt(v, formatos[j]))}</td>`)).join("")}</tr></tfoot>` : "";
  return `${t.legenda ? `<p class="legenda">${esc(t.legenda)}</p>` : ""}<table><thead><tr>${t.colunas.map((c, j) => `<th scope="col"${numerica(formatos[j]) ? ' class="n"' : ""}>${esc(c)}</th>`).join("")}</tr></thead><tbody>${corpo}</tbody>${pe}</table>${t.nota ? `<p class="nota">${esc(t.nota)}</p>` : ""}`;
}

function bloco(s, k) {
  if (s.tabela) return tabela(s.tabela);
  if (s.grafico) return `<figure>${s.grafico.titulo || s.grafico.legenda ? `<figcaption>${esc(s.grafico.titulo ?? s.grafico.legenda)}</figcaption>` : ""}${svgGrafico(s.grafico, k)}</figure>`;
  if (s.numeros) return `<div class="numeros" style="--n:${s.numeros.length}">${s.numeros.map((x) => `<div class="cartao${x.destaque ? " destaque" : ""}"><p class="valor">${esc(x.valor)}</p><p class="nome">${esc(x.rotulo)}</p>${x.detalhe ? `<p class="detalhe">${esc(x.detalhe)}</p>` : ""}</div>`).join("")}</div>`;
  if (s.colunas) return `<div class="colunas" style="--n:${s.colunas.length}">${s.colunas.map((x) => `<div class="coluna">${x.rotulo ? `<p class="rot">${esc(x.rotulo)}</p>` : ""}<p class="nome">${esc(x.titulo)}</p>${x.texto ? `<p class="detalhe">${esc(x.texto)}</p>` : ""}</div>`).join("")}</div>`;
  if (s.mosaico) return `<div class="mosaico m${s.mosaico.length}">${s.mosaico.map((f) => `<div class="tile"><img src="${f.uri}" alt="${esc(f.legenda ?? "")}">${f.legenda ? `<p class="leg">${esc(f.legenda)}</p>` : ""}</div>`).join("")}</div>`;
  if (s.pares) return `<dl class="pares">${s.pares.map((x) => `<div><dt>${esc(x.termo)}</dt><dd>${esc(x.texto)}</dd></div>`).join("")}</dl>`;
  if (s.preco) {
    const linha = (x) => `<div class="linha"><span>${esc(x.rotulo)}</span><span>${esc(x.valor)}</span></div>`;
    return `<div class="preco">${s.preco.linhas.map(linha).join("")}<div class="linha total"><span>${esc(s.preco.total.rotulo)}</span><span>${esc(s.preco.total.valor)}</span></div>${s.preco.nota ? `<p class="detalhe">${esc(s.preco.nota)}</p>` : ""}</div>`;
  }
  return "";
}

const diagonal = (classe) => `<svg class="diagonal ${classe}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="100" x2="100" y2="0"/></svg>`;

export function htmlApresentacao(c, k) {
  const f = k.fontes, cor = k.cores;
  const face = (nome, arq, estilo, peso) => (arq ? `@font-face{font-family:"${nome}";src:url(${arq.uri}) format("${arq.formato}");font-weight:${peso};font-style:${estilo}}` : "");
  const fontes = [face(f.texto, k.fonteTexto, "normal", "300 800"), face(f.titulo, k.fonteTitulo, "italic", "400")].filter(Boolean).join("\n");
  const rodape = c.rodape ?? [k.marca, c.rotulo?.split("·")[0].trim() || semEnfase(c.titulo)].filter(Boolean).join(" · ");
  const logo = k.logoUri ? `<img class="logo" src="${k.logoUri}" alt="${esc(k.marca ?? "")}">` : "";

  const capa = `<section class="pg capa escuro">
<div class="capa-topo">${logo}${c.data ? `<span>${esc(c.data)}</span>` : ""}</div>
<div class="capa-meio">${c.rotulo ? `<p class="rotulo">${esc(c.rotulo)}</p>` : ""}<h1>${enfase(c.titulo)}</h1>${c.subtitulo ? `<p class="sub">${enfase(c.subtitulo)}</p>` : ""}</div>
<div class="capa-pe">${(c.detalhes ?? []).map((d) => `<div><p class="rot">${esc(d.rotulo)}</p><p>${esc(d.texto)}</p></div>`).join("")}${c.autor ? `<div><p class="rot">&nbsp;</p><p>${esc(c.autor)}</p></div>` : ""}</div>
${diagonal("capa-linha")}</section>`;

  let numero = 1;
  const corpo = paginas(c.secoes).map((s) => {
    numero++;
    const pe = `<footer><span>${esc(rodape)}</span><span>${String(numero).padStart(2, "0")}</span></footer>`;
    if (s.tipo === "divisoria") {
      return `<section class="pg divisoria escuro"><div class="div-meio">${s.rotulo ? `<p class="rotulo">${esc(s.rotulo)}</p>` : ""}<span class="traco"></span><h2>${enfase(s.titulo)}</h2><span class="traco"></span></div>${pe}</section>`;
    }
    if (s.foto) {
      return `<section class="pg foto-inteira escuro"><img class="fundo" src="${s.foto.uri}" alt="${esc(s.foto.legenda ?? "")}"><div class="veu"></div><div class="sobre">${s.rotulo ? `<p class="rotulo">${esc(s.rotulo)}</p>` : ""}${s.titulo ? `<h2>${enfase(s.titulo)}</h2>` : ""}${s.foto.legenda ? `<p class="leg">${esc(s.foto.legenda)}</p>` : ""}</div>${pe}</section>`;
    }
    if (s.fotoLado) {
      const f = s.fotoLado, direita = f.lado === "direita";
      const paragrafos = (s.paragrafos ?? []).map((p) => `<p class="texto">${negrito(p)}</p>`).join("");
      const itens = s.itens ? `<ul>${s.itens.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "";
      return `<section class="pg foto-lado${direita ? " invertida" : ""}"><div class="foto"><img src="${f.uri}" alt="${esc(f.legenda ?? "")}">${f.legenda ? `<p class="leg">${esc(f.legenda)}</p>` : ""}</div><div class="painel"><span class="traco"></span>${s.rotulo ? `<p class="rotulo">${esc(s.rotulo)}</p>` : ""}${s.titulo ? `<h2>${enfase(s.titulo)}</h2>` : ""}${paragrafos}${itens}</div>${pe}</section>`;
    }
    const tipo = s.mosaico ? "com-mosaico" : s.tabela ? "com-tabela" : s.grafico ? "com-grafico" : s.numeros ? "com-numeros" : s.pares ? "com-pares" : s.colunas ? "com-colunas" : s.preco ? "com-preco" : "so-texto";
    const paragrafos = (s.paragrafos ?? []).map((p) => `<p class="texto">${negrito(p)}</p>`).join("");
    const itens = s.itens ? `<ul>${s.itens.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "";
    const temBloco = tipo !== "so-texto";
    // Com bloco, o parágrafo fica colado ao título e o bloco desce; só com texto, o texto desce.
    const cabeca = `<div class="cabeca">${s.rotulo ? `<p class="rotulo">${esc(s.rotulo)}</p>` : ""}${s.titulo ? `<h2>${enfase(s.titulo)}${s.continua ? ' <span class="cont">(continuação)</span>' : ""}</h2>` : ""}${temBloco ? paragrafos : ""}</div>`;
    return `<section class="pg ${tipo}${s.escuro ? " escuro" : ""}">${cabeca}<div class="corpo">${temBloco ? "" : paragrafos}${itens}${bloco(s, k)}</div>${s.conclusao ? `<p class="conclusao">${esc(s.conclusao)}</p>` : ""}${pe}</section>`;
  }).join("\n");

  const enc = c.encerramento;
  const fim = enc ? `<section class="pg encerramento">${logo}<div class="enc-meio"><h2>${enfase(enc.titulo)}</h2><span class="regua"></span>${enc.nome ? `<p class="nome">${esc(enc.nome)}</p>` : ""}${(enc.linhas ?? []).map((l) => `<p class="detalhe">${esc(l)}</p>`).join("")}</div>${diagonal("enc-linha")}</section>` : "";

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">
<meta name="viewport" content="width=1280">
<title>${esc(semEnfase(c.titulo))}</title>
<style>
${fontes}
@page{size:1280px 720px;margin:0}
*{box-sizing:border-box}
body{margin:0;background:#d9d9d6;color:${cor.texto};font:400 15px/1.55 "${f.texto}",system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
p{margin:0}
em{font-family:"${f.titulo}","Iowan Old Style",serif;font-style:italic;font-weight:400;letter-spacing:0}
.pg{position:relative;width:1280px;height:720px;margin:24px auto;overflow:hidden;background:${cor.superficie};padding:84px 96px 76px;display:flex;flex-direction:column;break-after:page;box-shadow:0 10px 40px rgba(0,0,0,.12)}
.pg.escuro{background:${cor.verde};color:#fff}
.escuro .logo{filter:brightness(0) invert(1)}
.rotulo{font-size:12px;color:${cor.verdeMedio};margin-bottom:14px}
.escuro .rotulo{color:rgba(255,255,255,.72)}
h1,h2{margin:0;font-weight:400;letter-spacing:-.01em;color:${cor.verde};text-wrap:balance}
.escuro h1,.escuro h2{color:#fff}
h2{font-size:38px;line-height:1.18;max-width:30ch}
.cabeca .texto{margin-top:20px;font-size:15px}
strong{font-weight:600}
h2 em{font-size:1.06em}
h2 .cont{font-size:14px;color:${cor.textoSecundario};letter-spacing:0}
.corpo{flex:1;display:flex;flex-direction:column;justify-content:flex-end;gap:20px;margin-top:32px;min-height:0}
.com-tabela .corpo,.com-grafico .corpo,.com-numeros .corpo,.com-mosaico .corpo,.com-colunas .corpo,.so-texto .corpo{justify-content:flex-start}
.texto{font-size:16px;line-height:1.6;max-width:64ch}
.escuro .texto{color:rgba(255,255,255,.88)}
ul{margin:0;padding:0;list-style:none;columns:2;column-gap:48px;max-width:980px}
li{font-size:14px;padding:8px 0;border-top:1px solid ${cor.borda};break-inside:avoid}
.escuro li{border-color:rgba(255,255,255,.18)}
footer{position:absolute;left:96px;right:96px;bottom:32px;display:flex;justify-content:space-between;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${cor.textoSecundario}}
.escuro footer{color:rgba(255,255,255,.5)}
.conclusao{margin-top:20px;background:${cor.verde};color:#fff;padding:14px 20px;font-size:13px;line-height:1.5}
.escuro .conclusao{background:rgba(255,255,255,.08)}
.legenda{font-size:12px;color:${cor.textoSecundario}}
table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
th{background:${cor.verde};color:#fff;text-align:left;padding:9px 12px;font-size:10px;font-weight:500;text-transform:uppercase;letter-spacing:.14em}
td{padding:7px 12px;border-bottom:1px solid ${cor.borda};vertical-align:top}
tr.destaque td{font-weight:600;background:${cor.fundo}}
tr.resultado td,tfoot td{font-weight:600;background:${cor.verde};color:#fff;border-bottom:0}
.n{text-align:right}
.nota{font-size:11px;font-style:italic;color:${cor.textoSecundario};line-height:1.5;margin-top:4px}
figure{margin:0;max-width:880px}
figcaption{font-size:11px;text-transform:uppercase;letter-spacing:.14em;color:${cor.textoSecundario};margin-bottom:8px}
.numeros{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:16px}
.cartao{background:${cor.fundo};border-top:3px solid ${cor.laranja};padding:26px 24px 30px;min-height:220px}
.cartao .valor{font:italic 400 54px/1.05 "${f.titulo}","Iowan Old Style",serif;color:${cor.texto};margin-bottom:22px;white-space:nowrap}
.cartao.destaque{background:${cor.verde};color:#fff}
.cartao.destaque .valor{color:${cor.laranja}}
.nome{font-size:15px;font-weight:500;margin-bottom:6px}
.detalhe{font-size:13px;line-height:1.5;color:${cor.textoSecundario}}
.escuro .detalhe,.cartao.destaque .detalhe{color:rgba(255,255,255,.7)}
.colunas{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:24px}
.coluna{border-top:1px solid ${cor.textoSecundario};padding-top:14px}
.coluna .detalhe{font-size:14px}
.escuro .coluna{border-color:rgba(255,255,255,.4)}
.coluna .rot,.capa-pe .rot{font-size:11px;color:${cor.verdeMedio};margin-bottom:6px}
.com-pares{display:grid;grid-template-columns:38% 1fr;grid-template-rows:1fr;column-gap:56px}
.com-pares .cabeca{align-self:start}
.com-pares .corpo{margin-top:0;justify-content:center}
.pares{margin:0;display:grid;gap:0}
.pares div{display:grid;grid-template-columns:170px 1fr;gap:24px;padding:14px 0;border-top:1px solid ${cor.borda}}
.pares dt{font-size:15px;font-weight:500}
.pares dd{margin:0;font-size:13px;line-height:1.5;color:${cor.textoSecundario}}
.preco{max-width:640px}
.preco .linha{display:flex;justify-content:space-between;align-items:baseline;padding:12px 0;border-top:1px solid ${cor.borda};font-size:14px}
.escuro .preco .linha{border-color:rgba(255,255,255,.3)}
.preco .total{font-size:20px;border-bottom:1px solid ${cor.borda}}
.escuro .preco .total{border-bottom-color:rgba(255,255,255,.3)}
.preco .total span:last-child{font-size:52px;font-weight:300;letter-spacing:-.02em}
.preco .detalhe{margin-top:14px}
.foto-inteira{padding:0}
.foto-inteira .fundo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.foto-inteira .veu{position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.62),rgba(0,0,0,0) 55%)}
.foto-inteira .sobre{position:absolute;left:96px;right:96px;bottom:84px;color:#fff}
.foto-inteira .sobre h2{font-size:42px;max-width:24ch}
.foto-inteira .rotulo{color:rgba(255,255,255,.8)}
.leg{font-size:12px;line-height:1.4;color:rgba(255,255,255,.88)}
.foto-inteira .leg{margin-top:12px}
.foto-inteira footer{z-index:1}
.foto-lado{padding:0;flex-direction:row}
.foto-lado.invertida{flex-direction:row-reverse}
.foto-lado .foto{position:relative;flex:0 0 62%;height:100%}
.foto-lado .foto img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.foto-lado .foto .leg{position:absolute;left:32px;bottom:28px;right:32px;text-shadow:0 1px 6px rgba(0,0,0,.6)}
.foto-lado .painel{flex:1;display:flex;flex-direction:column;justify-content:center;padding:84px 56px 76px}
.foto-lado .traco{margin:0 0 22px}
.foto-lado h2{font-size:32px;max-width:none}
.foto-lado .texto{font-size:14px;margin-top:18px;max-width:none}
.foto-lado ul{columns:1;margin-top:20px}
.foto-lado li{border:0;padding:3px 0;font-size:13px}
.foto-lado li::before{content:"— ";color:${cor.laranja}}
.foto-lado footer{left:calc(62% + 56px);right:56px}
.foto-lado.invertida footer{left:56px;right:calc(62% + 56px)}
.mosaico{flex:1;min-height:0;display:grid;gap:12px;grid-template-columns:1fr 1fr;grid-template-rows:1fr}
.mosaico.m3{grid-template-columns:1.5fr 1fr;grid-template-rows:1fr 1fr}
.mosaico.m3 .tile:first-child{grid-row:span 2}
.mosaico.m4{grid-template-rows:1fr 1fr}
.tile{position:relative;overflow:hidden;min-height:0}
.tile img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.tile .leg{position:absolute;left:0;right:0;bottom:0;padding:22px 14px 10px;background:linear-gradient(to top,rgba(0,0,0,.55),rgba(0,0,0,0))}
.com-mosaico .conclusao{margin-top:16px}
.capa{padding:72px 96px}
.capa-topo{display:flex;justify-content:space-between;align-items:center;font-size:12px;color:rgba(255,255,255,.75)}
.capa .logo{height:22px;width:auto}
.capa-meio{margin-top:auto}
.capa h1{font-size:58px;font-weight:300;line-height:1.08;max-width:20ch}
.capa .sub{font-size:18px;margin-top:18px;color:rgba(255,255,255,.85)}
.capa-pe{display:flex;gap:56px;margin-top:64px;font-size:13px;color:rgba(255,255,255,.85);min-height:20px}
.capa-pe .rot{color:rgba(255,255,255,.72);text-transform:uppercase;letter-spacing:.14em;font-size:10px}
.diagonal{position:absolute;pointer-events:none}
.diagonal line{stroke-width:1;vector-effect:non-scaling-stroke}
.capa-linha{right:0;bottom:0;width:46%;height:72%}
.capa-linha line{stroke:rgba(255,255,255,.22)}
.divisoria .div-meio{margin:auto 0}
.traco{display:block;width:44px;height:2px;background:${cor.laranja};margin:22px 0}
.divisoria h2{font:italic 400 66px/1.1 "${f.titulo}","Iowan Old Style",serif;color:${cor.laranja};max-width:20ch}
.encerramento{padding:72px 96px}
.encerramento .logo{height:18px;width:auto;align-self:flex-start}
.enc-meio{margin:auto 0}
.encerramento h2{font-size:38px;max-width:22ch}
.regua{display:block;width:420px;height:1px;background:${cor.textoSecundario};margin:48px 0 24px}
.encerramento .nome{font-size:18px;font-weight:400;color:${cor.verde}}
.enc-linha{right:0;bottom:0;width:22%;height:40%}
.enc-linha line{stroke:${cor.verde}}
@media print{body{background:none}.pg{margin:0;box-shadow:none}}
</style></head>
<body>
${capa}
${corpo}
${fim}
</body></html>
`;
}
