// Design da pessoa: tirar cores e fontes de um PPTX de exemplo, mostrar o resumo e guardar em
// privado/<pessoa>/design/ (tokens.json no mesmo formato de Resources/design/tokens.json, mais o logo).
// Nada aqui lê ou grava fora da área privada de quem pediu: a pessoa vem do servidor MCP, nunca do pedido.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, posix } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { CORES_RESERVA, FAMILIA, HEX, TOKENS_PADRAO, dimensoesImagem, lerTokens, pastaDoDesign } from "./arquivos.mjs";
import { caminhoPrivado } from "./documentos.mjs";
import { gravarAtomico } from "../comum/util.mjs";

const MAX_EXEMPLO = 20 * 1024 * 1024;
const MAX_LOGO = 5 * 1024 * 1024;
const MAX_ENTRADAS = 3000;
const MAX_DESCOMPRIMIDO = 150 * 1024 * 1024;
const MAX_PARTE = 12 * 1024 * 1024;
const MAX_EXEMPLOS_GUARDADOS = 10;
const PREVIA_VALE_MS = 60 * 60 * 1000;
const SLOTS = Object.keys(CORES_RESERVA);
const EXT_LOGO = { png: "png", jpg: "jpg", jpeg: "jpg", webp: "webp" };

const hex = (c) => c.toUpperCase();
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const paraHex = (v) => `#${v.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
const misturar = (a, b, t) => { const x = rgb(a), y = rgb(b); return paraHex(x.map((v, i) => v + (y[i] - v) * t)); };
const luz = (h) => { const [r, g, b] = rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// ---------------------------------------------------------------------------
// PPTX: abrir sem cair em zip bomb e ler o tema
// ---------------------------------------------------------------------------

// Duas passadas: a primeira só soma o que o zip declara (sem descomprimir nada); a segunda descomprime só o que importa.
function abrirPptx(buf, querer) {
  const dados = new Uint8Array(buf);
  if (dados[0] !== 0x50 || dados[1] !== 0x4b) throw new Error("esse arquivo não é um PPTX (zip)");
  let entradas = 0, total = 0, suspeito = null;
  try {
    unzipSync(dados, { filter: (f) => {
      entradas++; total += f.originalSize;
      if (f.originalSize > 1024 * 1024 && f.originalSize / Math.max(1, f.size) > 200) suspeito = f.name;
      return false;
    } });
  } catch { throw new Error("arquivo corrompido ou não é um PPTX"); }
  if (entradas > MAX_ENTRADAS || total > MAX_DESCOMPRIMIDO || suspeito) throw new Error("o PPTX é grande ou comprimido demais para abrir com segurança");
  try {
    return unzipSync(dados, { filter: (f) => querer(f.name) && f.originalSize <= MAX_PARTE });
  } catch { throw new Error("arquivo corrompido ou não é um PPTX"); }
}

const texto = (z, nome) => (z[nome] ? strFromU8(z[nome]) : "");
const resolverRel = (de, alvo) => posix.normalize(posix.join(posix.dirname(de), alvo));
function relacoes(z, parte) {
  const xml = texto(z, `${posix.dirname(parte)}/_rels/${posix.basename(parte)}.rels`);
  const mapa = {};
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1], alvo = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && alvo && !/TargetMode="External"/.test(m[0])) mapa[id] = resolverRel(parte, alvo);
  }
  return mapa;
}

const NOMES_COR = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"];
function coresDoTema(xml) {
  const bloco = /<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/.exec(xml)?.[0] ?? "";
  const r = {};
  for (const n of NOMES_COR) {
    const m = new RegExp(`<a:${n}>\\s*<a:(?:srgbClr val|sysClr val="[^"]*" lastClr)="([0-9A-Fa-f]{6})"`).exec(bloco);
    if (m) r[n] = hex(`#${m[1]}`);
  }
  return r;
}
const fonteDoTema = (xml, lado) => /<a:latin typeface="([^"]*)"/.exec(new RegExp(`<a:${lado}Font>[\\s\\S]*?</a:${lado}Font>`).exec(xml)?.[0] ?? "")?.[1] ?? null;

// Logo "óbvio": uma só imagem (png/jpg) pequena no mestre ou nos layouts, e não um fundo. Mais de uma, ou nenhuma, não se adivinha.
function logoDoTema(z, tamanhoSlide) {
  const partes = Object.keys(z).filter((n) => /^ppt\/slide(Master|Layout)s\/slide(Master|Layout)\d+\.xml$/.test(n));
  const alvos = new Set();
  let grande = false;
  for (const parte of partes) {
    const rels = relacoes(z, parte);
    for (const m of texto(z, parte).matchAll(/<p:pic\b[\s\S]*?<\/p:pic>/g)) {
      const id = /r:embed="([^"]+)"/.exec(m[0])?.[1], alvo = id && rels[id];
      if (!alvo || !/\.(png|jpe?g)$/i.test(alvo) || !z[alvo]) continue;
      const ext = /<a:ext cx="(\d+)" cy="(\d+)"/.exec(m[0]);
      const parte2 = ext && tamanhoSlide ? (Number(ext[1]) * Number(ext[2])) / (tamanhoSlide.cx * tamanhoSlide.cy) : 1;
      if (parte2 > 0.15) { grande = true; continue; }
      alvos.add(alvo);
    }
  }
  if (alvos.size !== 1 || z[[...alvos][0]].length > MAX_LOGO) return { logo: null, motivo: alvos.size > 1 ? "há mais de uma imagem nos modelos de slide" : grande ? "as imagens do modelo são grandes (fundo), não um logo" : "não achei imagem de logo nos modelos de slide" };
  const nome = [...alvos][0], bytes = z[nome];
  if (!dimensoesImagem(Buffer.from(bytes))) return { logo: null, motivo: "a imagem do modelo não é um png ou jpg que eu consiga abrir" };
  return { logo: { nome, bytes, ext: EXT_LOGO[nome.split(".").pop().toLowerCase()] }, motivo: null };
}

// Tema real do PPTX: cores, fontes e, se for óbvio, o logo. Sem modelo olhar imagem.
export function temaDoPptx(buf) {
  const z = abrirPptx(buf, (n) => /^ppt\/(presentation\.xml|theme\/theme\d+\.xml|slideMasters\/(_rels\/)?slideMaster\d+\.xml(\.rels)?|slideLayouts\/(_rels\/)?slideLayout\d+\.xml(\.rels)?|media\/[^/]+)$/.test(n));
  const mestre = Object.keys(z).filter((n) => /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/(\d+)\.xml/)[1]) - parseInt(b.match(/(\d+)\.xml/)[1]))[0];
  if (!mestre) throw new Error("o PPTX não tem modelo de slide (slideMaster)");
  const temaRel = Object.values(relacoes(z, mestre)).find((a) => /^ppt\/theme\/theme\d+\.xml$/.test(a)) ?? "ppt/theme/theme1.xml";
  const xml = texto(z, temaRel);
  if (!xml) throw new Error("o PPTX não tem tema (cores e fontes)");
  const cores = coresDoTema(xml);
  if (!cores.dk1 || !cores.lt1) throw new Error("não consegui ler as cores do tema do PPTX");
  const pres = /<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(texto(z, "ppt/presentation.xml"));
  const { logo, motivo } = logoDoTema(z, pres ? { cx: Number(pres[1]), cy: Number(pres[2]) } : null);
  return { cores, fontes: { titulo: fonteDoTema(xml, "major"), texto: fonteDoTema(xml, "minor") }, logo, semLogo: motivo };
}

// ---------------------------------------------------------------------------
// Do tema para os dez lugares de cor do design
// ---------------------------------------------------------------------------

// Escurece (ou clareia) até a cor passar no contraste pedido contra `fundo`.
function ate(cor, fundo, minimo, alvo) {
  let c = cor;
  for (let i = 0; i < 20 && contraste(c, fundo) < minimo; i++) c = misturar(c, alvo, 0.12);
  return c;
}

// verde = fundo escuro das páginas (letra branca em cima); laranja = cor de destaque; o resto sai deles e do texto.
export function coresDoDesign(t) {
  const avisos = [];
  const BRANCO = "#FFFFFF", PRETO = "#000000";
  const superficie = luz(t.lt1) > 0.7 ? t.lt1 : BRANCO;
  const texto = contraste(t.dk1, superficie) >= 7 ? t.dk1 : "#111111";
  const acentos = ["accent1", "accent2", "accent3", "accent4", "accent5", "accent6"].map((n) => t[n]).filter(Boolean);
  const candidatosVerde = [t.dk2, ...acentos, t.dk1].filter(Boolean);
  let verde = candidatosVerde.find((c) => contraste(c, BRANCO) >= 4.5);
  if (!verde) { verde = ate(candidatosVerde[0] ?? texto, BRANCO, 4.5, PRETO); avisos.push("escureci a cor principal para o texto branco ficar legível"); }
  const fundo = t.lt2 && contraste(texto, t.lt2) >= 7 && luz(t.lt2) > 0.5 ? t.lt2 : misturar(superficie, texto, 0.06);
  const sobraAcento = acentos.filter((c) => c !== verde);
  const nota = (c) => Math.min(contraste(c, verde), contraste(c, fundo) * 1.5);
  // A primeira cor de destaque do tema que aparece sobre o fundo escuro e sobre o claro; senão a que mais aparece.
  let laranja = sobraAcento.find((c) => contraste(c, verde) >= 3 && contraste(c, fundo) >= 1.5) ?? [...sobraAcento].sort((a, b) => nota(b) - nota(a))[0] ?? misturar(verde, BRANCO, 0.5);
  if (contraste(laranja, verde) < 3) { laranja = ate(laranja, verde, 3, BRANCO); avisos.push("clareei a cor de destaque para aparecer sobre o fundo escuro"); }
  const verdeMedio = ate(sobraAcento.find((c) => c !== laranja && contraste(c, superficie) >= 4.5) ?? misturar(verde, superficie, 0.2), superficie, 4.5, verde);
  const textoSecundario = ate(misturar(texto, superficie, 0.45), fundo, 4.5, texto);
  return {
    cores: { verde, verdeMedio, marrom: misturar(texto, superficie, 0.25), marromEscuro: texto, laranja, fundo, superficie, texto, textoSecundario, borda: misturar(texto, superficie, 0.88) },
    avisos,
  };
}

const fonteValida = (f) => (typeof f === "string" && FAMILIA.test(f.trim()) ? f.trim() : null);

export function propostaDoTema(tema) {
  const { cores, avisos } = coresDoDesign(tema.cores);
  const fontes = {}, titulo = fonteValida(tema.fontes.titulo), corpo = fonteValida(tema.fontes.texto);
  if (corpo) fontes.texto = corpo; else avisos.push("a fonte do texto do PPTX não é um nome que eu consiga usar; fica a padrão");
  if (titulo) fontes.titulo = titulo; else avisos.push("a fonte do título do PPTX não é um nome que eu consiga usar; fica a padrão");
  if (fontes.texto || fontes.titulo) avisos.push("as fontes só aparecem no PDF se estiverem instaladas na máquina que gera; sem elas entra uma parecida");
  return { cores, fontes, avisos };
}

// ---------------------------------------------------------------------------
// Validação do que a pessoa (ou o modelo) manda
// ---------------------------------------------------------------------------

function validarCores(c, onde = "cores") {
  if (c === undefined) return {};
  if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error(`${onde}: precisa ser um objeto { ${SLOTS.join(", ")} } com cores no formato #RRGGBB`);
  const r = {};
  for (const [k, v] of Object.entries(c)) {
    if (!SLOTS.includes(k)) throw new Error(`${onde}.${k}: não existe; use ${SLOTS.join(", ")}`);
    if (typeof v !== "string" || !HEX.test(v.trim())) throw new Error(`${onde}.${k}: use uma cor no formato #RRGGBB (por exemplo #1F2A3A)`);
    r[k] = hex(v.trim());
  }
  return r;
}

function validarFontes(f) {
  if (f === undefined) return {};
  if (!f || typeof f !== "object" || Array.isArray(f)) throw new Error("fontes: precisa ser um objeto { texto, titulo, tituloEstilo }");
  const r = {};
  for (const k of ["texto", "titulo"]) if (f[k] !== undefined) {
    if (!fonteValida(f[k])) throw new Error(`fontes.${k}: nome de fonte só com letras, números, espaço e hífen (até 40 caracteres)`);
    r[k] = f[k].trim();
  }
  if (f.tituloEstilo !== undefined) {
    if (f.tituloEstilo !== "normal" && f.tituloEstilo !== "italic") throw new Error('fontes.tituloEstilo: use "normal" ou "italic"');
    r.tituloEstilo = f.tituloEstilo;
  }
  return r;
}

// O que precisa ser verdade para as páginas ficarem legíveis; devolve a lista do que falhou.
export function problemasDeContraste(c) {
  const p = [];
  const ok = (a, b, min, texto) => { if (contraste(c[a], c[b]) < min) p.push(`${a} e ${b}: ${texto}`); };
  ok("verde", "superficie", 4.5, "a cor principal também é usada em títulos sobre a página; escolha um tom mais escuro");
  if (contraste(c.verde, "#FFFFFF") < 4.5) p.push("verde: o fundo escuro leva letra branca; escolha um tom mais escuro");
  ok("texto", "superficie", 4.5, "o texto precisa contrastar com a página");
  ok("texto", "fundo", 4.5, "o texto precisa contrastar com o fundo dos cartões");
  ok("textoSecundario", "superficie", 4.5, "o texto de apoio precisa contrastar com a página");
  ok("laranja", "verde", 3, "a cor de destaque precisa aparecer sobre o fundo escuro");
  return [...new Set(p)];
}

// ---------------------------------------------------------------------------
// Guardar
// ---------------------------------------------------------------------------

const nomeDe = (caminho) => caminho.split("/").pop();
const pessoaOk = (pessoa) => { if (typeof pessoa !== "string" || !/^[a-z][a-z0-9-]*$/.test(pessoa)) throw new Error("pessoa inválida"); };

function lerPrivado(raiz, pessoa, caminho, max, rotulo) {
  if (typeof caminho !== "string" || !caminho.trim()) throw new Error(`${rotulo}: informe o caminho do arquivo, como o aviso do anexo mostra (arquivos/...)`);
  const limpo = caminho.trim().replaceAll("\\", "/");
  if (!limpo.startsWith("arquivos/")) throw new Error(`${rotulo}: só arquivos da sua pasta privada (arquivos/...)`);
  const abs = caminhoPrivado(raiz, pessoa, limpo);
  if (statSync(abs).size > max) throw new Error(`${rotulo}: o arquivo passa de ${max / 1024 / 1024} MB`);
  return { limpo, abs, bytes: readFileSync(abs) };
}

function resumo(d) {
  const linhas = [
    `Cores: principal (fundo escuro) ${d.cores.verde}, destaque ${d.cores.laranja}, texto ${d.cores.texto}, fundo dos cartões ${d.cores.fundo}, página ${d.cores.superficie}.`,
    `Fontes: texto ${d.fontes.texto}, títulos ${d.fontes.titulo}${d.fontes.tituloEstilo === "italic" ? " em itálico" : ""}.`,
    d.logo ? `Logo: ${d.logo.origem}.` : "Logo: nenhum.",
    d.marca ? `Nome no rodapé: ${d.marca}.` : "",
  ].filter(Boolean);
  return linhas.join("\n");
}

// Monta o design completo (base: o atual da pessoa, ou o padrão; depois o exemplo; depois o que ela corrigiu).
function montar(raiz, pessoa, { exemplo, cores, fontes, marca, logo }) {
  const atual = lerTokens(raiz, pessoa);
  const base = atual.origem === "pessoa" ? atual : { cores: TOKENS_PADRAO.cores, fontes: TOKENS_PADRAO.fontes };
  const d = {
    cores: { ...base.cores }, fontes: { texto: base.fontes.texto, titulo: base.fontes.titulo, tituloEstilo: base.fontes.tituloEstilo ?? "normal" },
    marca: atual.origem === "pessoa" ? atual.marca : null, logo: atual.origem === "pessoa" && atual.logoArquivo ? { origem: "o que já estava guardado", bytes: readFileSync(atual.logoArquivo), ext: atual.logoArquivo.split(".").pop().toLowerCase(), mantido: true } : null,
    avisos: [], exemploCaminho: null, exemploBytes: null,
  };
  if (exemplo !== undefined) {
    const e = lerPrivado(raiz, pessoa, exemplo, MAX_EXEMPLO, "exemplo");
    if (!/\.pptx$/i.test(e.limpo)) throw new Error("exemplo: só PPTX tem tema que eu leio sozinho. De PDF ou imagem, pergunte as cores e a fonte à pessoa e passe em cores e fontes");
    const tema = temaDoPptx(e.bytes), t = propostaDoTema(tema);
    Object.assign(d.cores, t.cores);
    for (const k of ["texto", "titulo"]) if (t.fontes[k]) d.fontes[k] = t.fontes[k];
    d.avisos.push(...t.avisos);
    d.exemploCaminho = e.limpo; d.exemploBytes = e.bytes;
    if (tema.logo) d.logo = { origem: "tirado do modelo de slide do exemplo", bytes: Buffer.from(tema.logo.bytes), ext: tema.logo.ext };
    else d.avisos.push(`sem logo: ${tema.semLogo}. Peça o arquivo do logo`);
  }
  Object.assign(d.cores, validarCores(cores));
  Object.assign(d.fontes, validarFontes(fontes));
  if (marca !== undefined) {
    if (typeof marca !== "string") throw new Error("marca: precisa ser texto");
    const m = marca.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 60);
    d.marca = m || null;
  }
  if (logo !== undefined) {
    const l = lerPrivado(raiz, pessoa, logo, MAX_LOGO, "logo");
    const ext = EXT_LOGO[l.limpo.split(".").pop().toLowerCase()];
    if (!ext || !dimensoesImagem(l.bytes)) throw new Error("logo: precisa ser uma imagem png, jpg ou webp que eu consiga abrir");
    d.logo = { origem: `a imagem ${nomeDe(l.limpo)}`, bytes: l.bytes, ext };
  }
  const problemas = problemasDeContraste(d.cores);
  if (problemas.length) throw new Error(`as cores não ficam legíveis nas páginas: ${problemas.join("; ")}`);
  return d;
}

const impressao = (d) => createHash("sha256").update(JSON.stringify({ c: d.cores, f: d.fontes, m: d.marca, e: d.exemploCaminho })).update(d.logo?.bytes ?? "").digest("hex");

// Sem `confirmado`: só mostra o resumo e lembra do que mostrou. Com `confirmado: true`: grava, mas só o que foi mostrado.
export function guardarDesign({ raiz, pessoa, confirmado, ...pedido }, agora = Date.now()) {
  pessoaOk(pessoa);
  if (pedido.exemplo === undefined && pedido.cores === undefined && pedido.fontes === undefined && pedido.logo === undefined && pedido.marca === undefined) throw new Error("diga de onde vem o design: exemplo (um PPTX de arquivos/), cores, fontes, marca ou logo");
  const d = montar(raiz, pessoa, pedido);
  const pasta = pastaDoDesign(raiz, pessoa), previa = join(pasta, ".previa.json"), marcaDoPedido = impressao(d);
  const avisos = d.avisos.length ? `\nAtenção:\n${d.avisos.map((a) => `- ${a}`).join("\n")}` : "";
  if (confirmado !== true) {
    mkdirSync(pasta, { recursive: true });
    gravarAtomico(previa, JSON.stringify({ impressao: marcaDoPedido, em: agora }));
    return `PRÉVIA, nada foi guardado ainda. Mostre este resumo à pessoa e pergunte se pode guardar:\n${resumo(d)}${avisos}\nSe ela disser sim, chame guardar_design de novo com os mesmos argumentos e confirmado: true. Se corrigir algo, passe a correção em cores, fontes, marca ou logo.`;
  }
  let vista = null;
  try { vista = JSON.parse(readFileSync(previa, "utf8")); } catch { /* nunca mostrou */ }
  if (!vista || vista.impressao !== marcaDoPedido || agora - vista.em > PREVIA_VALE_MS) throw new Error("antes de guardar, mostre o resumo à pessoa: chame guardar_design sem confirmado, espere o sim e chame de novo com os mesmos argumentos");
  mkdirSync(pasta, { recursive: true });
  const tokens = {
    cores: d.cores,
    fontes: { texto: d.fontes.texto, titulo: d.fontes.titulo, tituloEstilo: d.fontes.tituloEstilo },
    espacamento: { pagina: 32, secao: 24, bloco: 12 },
    ...(d.marca ? { marca: d.marca } : {}),
  };
  if (d.logo) {
    const nome = `logo.${d.logo.ext}`;
    if (!d.logo.mantido || !existsSync(join(pasta, nome))) gravarAtomico(join(pasta, nome), d.logo.bytes);
    tokens.logo = `privado/${pessoa}/design/${nome}`;
  }
  if (d.exemploBytes) {
    const destino = join(raiz, "privado", pessoa, "arquivos", "exemplos");
    const nome = nomeDe(d.exemploCaminho).replace(/^recebido-\d{4}-\d\d-\d\d-/, "");
    mkdirSync(destino, { recursive: true });
    if (!existsSync(join(destino, nome)) && readdirSync(destino).length < MAX_EXEMPLOS_GUARDADOS) copyFileSync(join(raiz, "privado", pessoa, d.exemploCaminho), join(destino, nome));
  }
  gravarAtomico(join(pasta, "tokens.json"), `${JSON.stringify(tokens, null, 2)}\n`);
  try { writeFileSync(previa, "{}"); } catch { /* a prévia só vale uma vez */ }
  return `Design guardado. A partir de agora as apresentações e os arquivos que eu gerar para você usam:\n${resumo(d)}${avisos}`;
}

// O que a pessoa tem hoje, e, de um exemplo, o que dá para tirar dele.
export async function designDoExemplo({ raiz, pessoa, caminho }) {
  pessoaOk(pessoa);
  if (caminho === undefined || caminho === null || caminho === "") {
    const t = lerTokens(raiz, pessoa);
    const dir = join(raiz, "privado", pessoa, "arquivos", "exemplos");
    const exemplos = existsSync(dir) ? readdirSync(dir).sort() : [];
    const quem = { pessoa: "o seu design guardado", instalacao: "o design da instalação (você ainda não guardou o seu)", padrao: "o design padrão do sistema (nenhum guardado ainda)" }[t.origem];
    return `Em uso: ${quem}.\n${resumo({ cores: t.cores, fontes: t.fontes, marca: t.marca, logo: t.logoArquivo ? { origem: "guardado" } : null })}\nExemplos guardados (ler_documento em arquivos/exemplos/<nome>): ${exemplos.length ? exemplos.join(", ") : "nenhum"}.`;
  }
  const e = lerPrivado(raiz, pessoa, caminho, MAX_EXEMPLO, "caminho");
  const ext = e.limpo.split(".").pop().toLowerCase();
  if (ext === "pptx") {
    const tema = temaDoPptx(e.bytes), p = propostaDoTema(tema);
    const d = { cores: { ...TOKENS_PADRAO.cores, ...p.cores }, fontes: { texto: p.fontes.texto ?? TOKENS_PADRAO.fontes.texto, titulo: p.fontes.titulo ?? TOKENS_PADRAO.fontes.titulo, tituloEstilo: "normal" }, logo: tema.logo ? { origem: "tirado do modelo de slide" } : null };
    const problemas = problemasDeContraste(d.cores);
    return `Tema do PPTX ${nomeDe(e.limpo)} (lido do arquivo, não da imagem):\n${resumo(d)}\n${tema.logo ? "" : `Sem logo óbvio: ${tema.semLogo}. Peça o logo.\n`}${p.avisos.length ? `Atenção:\n${p.avisos.map((a) => `- ${a}`).join("\n")}\n` : ""}${problemas.length ? `Não ficam legíveis: ${problemas.join("; ")}\n` : ""}Para guardar: mostre este resumo à pessoa e chame guardar_design com exemplo: "${e.limpo}" (sem confirmado, depois com confirmado: true após o sim).`;
  }
  if (ext === "pdf") return "PDF não traz as cores de forma que eu leia com segurança. Não invente: pergunte à pessoa a cor principal, a de destaque e a fonte (nome ou hex) e use guardar_design com cores e fontes. O texto do PDF você lê com ler_documento.";
  if (EXT_LOGO[ext]) {
    const dim = dimensoesImagem(e.bytes);
    return dim ? `Imagem ${dim.w}x${dim.h}. Se for o logo: guardar_design com logo: "${e.limpo}". As cores não saem de uma imagem com segurança: pergunte-as à pessoa.` : "Esse arquivo não é uma imagem que eu consiga abrir.";
  }
  throw new Error("use um PPTX (tiro o tema), um PDF (só o texto, pergunte as cores) ou uma imagem png/jpg/webp (logo)");
}
