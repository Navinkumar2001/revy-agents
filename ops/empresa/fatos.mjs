// Linha de fato: "- AAAA-MM-DD [tipo · até D · fonte · link https://… · não conferido · substituído D · resolvido D]: texto (via @x) (conf. D)"
export const TIPOS = ["responsável", "etapa", "prazo", "pendência", "decisão", "contato", "contrato", "regra"];
export const UNICOS = ["responsável", "etapa", "contrato"];
export const DO_CLIENTE = ["contato", "contrato"];
export const COM_DATA = ["prazo", "pendência"];

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const CABECA = /^- (\d{4}-\d{2}-\d{2})(?: \[(.*?)\])?:(?: (.*))?$/;
const CONF = /\s*\(conf\. (\d{4}-\d{2}-\d{2})\)$/;
const LINK = /^link https:\/\/[^\s\[\]]+$/;
const VIA = /\s*\(via (?:@(\S+?)|(coleta))\)$/;

export function lerFato(linha) {
  const m = CABECA.exec(linha);
  if (!m) return null;
  const f = { data: m[1], tipo: "nota", ate: null, fonte: null, link: null, conferido: true, substituido: null, resolvido: null, texto: "", autor: null, conf: null };
  for (const p of m[2] ? m[2].split(" · ") : []) {
    if (p.startsWith("até ") && DIA.test(p.slice(4))) f.ate = p.slice(4);
    else if (p.startsWith("substituído ") && DIA.test(p.slice(12))) f.substituido = p.slice(12);
    else if (p.startsWith("resolvido ") && DIA.test(p.slice(10))) f.resolvido = p.slice(10);
    else if (LINK.test(p) && !f.link) f.link = p.slice(5);
    else if (p === "não conferido") f.conferido = false;
    else if (TIPOS.includes(p) && f.tipo === "nota") f.tipo = p;
    else f.fonte = f.fonte ? `${f.fonte} · ${p}` : p;
  }
  let t = m[3] ?? "";
  const c = CONF.exec(t);
  if (c) { f.conf = c[1]; t = t.replace(CONF, ""); }
  const v = VIA.exec(t);
  if (v) { f.autor = v[1] ?? v[2]; t = t.replace(VIA, ""); }
  f.texto = t;
  return f;
}

export function escreverFato(f) {
  const tags = [f.tipo !== "nota" && f.tipo, f.ate && `até ${f.ate}`, f.fonte, f.link && `link ${f.link}`, !f.conferido && "não conferido", f.substituido && `substituído ${f.substituido}`, f.resolvido && `resolvido ${f.resolvido}`].filter(Boolean);
  const via = f.autor ? ` (via ${f.autor === "coleta" ? "coleta" : `@${f.autor}`})` : "";
  const conf = f.conf ? ` (conf. ${f.conf})` : "";
  return `- ${f.data}${tags.length ? ` [${tags.join(" · ")}]` : ""}:${f.texto ? " " : ""}${f.texto}${via}${conf}`;
}

const dias = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

export function situacao(f, hoje) {
  if (!COM_DATA.includes(f.tipo) || !f.ate || f.resolvido) return { classe: "visto", dias: null };
  const d = dias(f.ate, hoje);
  return { classe: d < 0 ? "atrasado" : d <= 7 ? "perto" : "ok", dias: d };
}

export function fatosDe(texto) {
  return texto.split("\n").flatMap((l, i) => { const f = lerFato(l); return f ? [{ ...f, indice: i + 1, cru: l.replace(/\r$/, "") }] : []; });
}
