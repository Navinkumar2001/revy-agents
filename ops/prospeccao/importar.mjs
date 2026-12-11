// Importador do formato antigo (estado.json, wa-guarda.json e prints/) para as tabelas do agente de Prospecção.
// Genérico: o que é de um dono (nichos, listas, persona, nomes das variáveis antigas) vem do arquivo de mapa, que fica
// no workspace e não tem dado de lead nem segredo.
// A origem só é lida. Rodar de novo não duplica nem desfaz o que mudou depois: lead já importado, nicho, lista, texto e
// chave PIX que já existem ficam como estão.
//
// Uso: node ops/prospeccao/importar.mjs --agente <id> --origem <pasta dados> --mapa <arquivo>
//        [--textos <pasta references>] [--env-antigo <arquivo>] [--seco]
// Sai só JSON de contagens: nunca telefone, nome de loja, texto nem a chave, inclusive nos erros.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, parseEnv } from "node:util";
import { idValido, lerAgentes, tipoDoAgente } from "../agente/agentes.mjs";
import { bancoPreguicoso } from "../comum/banco.mjs";
import { lerCliente } from "../comum/cliente.mjs";
import { definirVariavel, lerVariaveis } from "../comum/env-arquivo.mjs";
import { raizDoMotor, raizDoWorkspace } from "../comum/raizes.mjs";
import { erro, escapar } from "../comum/util.mjs";
import { pastaDaProspeccao } from "./config.mjs";
import { ETAPAS, TIPOS_ENVIO, hashDoTexto } from "./etapas.mjs";
import { inserirLead, mudarLead } from "./leads.mjs";
import { lerListas, salvarListas, travarAgente, validarListas, validarNicho } from "./nichos.mjs";
import { chaveTelefone, normalizar } from "./regras.mjs";
import { validarTexto } from "./textos.mjs";

const MAX_MENSAGENS = 500;
const ESTADOS_DO_NICHO = ["rascunho", "ativo", "pausado"];
// Campos do lead antigo copiados com o mesmo nome. Ausente ou null fica de fora: vale o padrão da tabela.
const COPIADOS = [
  "nome", "instagram", "telefone", "cidade", "nota", "avaliacoes", "foto", "grupo", "motivo", "etapa", "motivoPerda",
  "precoAtual", "assumida", "previa", "print", "abordadaEm", "lembreteEm", "followUpEm", "exemploEm", "printEm",
  "ultimaDelaEm", "audioEm", "respostaDe", "notas",
];
// O que identifica o lead não muda numa atualização (e mudar o telefone poderia bater num índice único).
const IDENTIDADE = new Set(["placeId", "instagram", "telefone", "chaveTelefone", "telefoneRepetido"]);

export const variavelDoPix = (agente) => `PROSPECCAO_PIX_${agente.toUpperCase().replaceAll("-", "_")}`;

const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const contarPor = (lista, campo) => lista.reduce((n, l) => ({ ...n, [l[campo]]: (n[l[campo]] ?? 0) + 1 }), {});

// A chave PIX num texto: a grafia guardada casa sempre, mesmo colada em letra ou número. Além dela, a chave como alguém
// a digitaria: os mesmos caracteres, com ou sem separador entre eles, fora de um número maior (e de uma palavra maior, se
// a chave tem letra). O que não é separador (o @ de um e-mail) tem de estar lá. Chave curta casaria à toa: só a guardada.
// Sem diferenciar maiúscula: `enviadasPelaIA` vem em minúsculas.
function regexDaChave(pix) {
  if ((pix.match(/[\p{L}\p{N}]/gu) ?? []).length < 8) return new RegExp(escapar(pix), "gi");
  const caracteres = pix.replace(/[\s.\-/()+]/g, "");
  const vizinho = /^\d+$/.test(caracteres) ? "\\d" : "[\\p{L}\\p{N}]";
  const digitada = [...caracteres].map(escapar).join("[\\s.\\-/()+]*");
  return new RegExp(`\\+?(?:${escapar(pix)}|(?<!${vizinho})${digitada}(?!${vizinho}))`, "giu");
}

// Troca a chave PIX por `{{pix}}` em todo texto de `v`.
function semChave(v, pix) {
  if (!pix) return v;
  const chave = regexDaChave(pix);
  const trocar = (x) => {
    if (typeof x === "string") return x.replace(chave, "{{pix}}");
    if (Array.isArray(x)) return x.map(trocar);
    return objeto(x) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, trocar(y)])) : x;
  };
  return trocar(v);
}

function conferirMapa(mapa) {
  if (!objeto(mapa)) throw erro(400, "O mapa deve ser um objeto.");
  const nichos = (mapa.nichos ?? []).map(({ estado, ...dados }) => {
    if (!ESTADOS_DO_NICHO.includes(estado)) throw erro(400, "O estado do nicho deve ser rascunho, ativo ou pausado.");
    return { estado, dados: validarNicho(dados) };
  });
  if (!nichos.some((n) => n.dados.slug === mapa.nichoPadrao)) throw erro(400, "O nichoPadrao do mapa deve ser um dos nichos dele.");
  const listas = validarListas({ ...mapa.listas, ...(mapa.persona && { persona: mapa.persona }) });
  return { nichos, listas };
}

function planejarLead(id, antigo, { mapa, canalDe, pix }) {
  const nicho = antigo.nicho ?? mapa.nichoPadrao;
  const lead = { placeId: id, canal: canalDe(nicho), nicho, importado: true };
  for (const campo of COPIADOS) if (antigo[campo] != null) lead[campo] = antigo[campo];
  lead.nome ??= antigo.tituloWa ?? id;
  const aguardando = antigo[mapa.campos?.aguardandoDono ?? "aguardandoDono"];
  if (aguardando != null) lead.aguardandoDono = aguardando;
  for (const campo of ["notas", "motivoPerda", "previa", "aguardandoDono"]) if (lead[campo] != null) lead[campo] = semChave(lead[campo], pix);
  lead.enviadasPelaIA = semChave(antigo.enviadasPelaIA ?? [], pix).map((t) => ({ hash: hashDoTexto(t), versao: normalizar(t) }));
  lead.chaveTelefone = chaveTelefone(lead.telefone);
  return lead;
}

// Conversas gravadas com sufixo de aparelho no jid (`:2@`) viram uma só, sem repetir mensagem.
function juntarJids(conversas) {
  const juntas = new Map();
  for (const [jid, c] of Object.entries(conversas)) {
    const certo = jid.replace(/:\d+@/, "@");
    const d = juntas.get(certo) ?? { jid: certo, telefone: null, nome: null, lidaAte: 0, mensagens: new Map() };
    d.telefone ??= c.telefone;
    d.nome ??= c.nome;
    d.lidaAte = Math.max(d.lidaAte, c.lidaAte ?? 0);
    for (const m of c.mensagens ?? []) if (!d.mensagens.has(m.id)) d.mensagens.set(m.id, m);
    juntas.set(certo, d);
  }
  return [...juntas.values()].map((c) => ({ ...c, mensagens: [...c.mensagens.values()].sort((a, b) => a.ts - b.ts) }));
}

// O lead da conversa: pelo telefone (gravado, ou os dígitos do jid quando ele é um número). Se mais de um tem o mesmo,
// fica quem já foi abordado: quem só está na fila não tem conversa. O nome só vale em @lid sem telefone nenhum e quando
// um lead só tem esse nome: na dúvida a conversa é ignorada, porque pode ser particular ou de outra loja.
function acharLead(conversa, leads, titulos) {
  const doJid = conversa.jid.endsWith("@s.whatsapp.net") ? conversa.jid.split("@")[0] : null;
  const chave = chaveTelefone(conversa.telefone) ?? chaveTelefone(doJid);
  if (chave) {
    const donos = leads.filter((l) => l.chaveTelefone === chave);
    return donos.find((l) => l.etapa !== "fila") ?? donos[0] ?? null;
  }
  if (conversa.telefone || !conversa.nome || !conversa.jid.endsWith("@lid")) return null;
  const nome = normalizar(conversa.nome);
  const xaras = leads.filter((l) => normalizar(l.nome) === nome || titulos.get(l.placeId) === nome);
  return xaras.length === 1 ? xaras[0] : null;
}

const paraMensagem = (m, pix) => ({
  msg_id: m.id, de_mim: m.deMim === true, texto: semChave(m.texto ?? null, pix), ts: m.ts, ao_vivo: m.vivo === true,
  ...(m.servidor && { servidor: m.servidor }),
});

/**
 * Lê a origem já carregada e monta tudo que `aplicar` grava, sem tocar em disco nem banco. `prints` são os nomes dos
 * arquivos da pasta; `textos` é `[{ chave, texto }]`. `contagens` é a saída do modo seco.
 */
export function planejar({ estado, guarda, mapa, pix, prints, textos = [] }) {
  const { nichos, listas } = conferirMapa(mapa);
  const canais = new Map(nichos.map((n) => [n.dados.slug, n.dados.canal]));
  const canalDe = (slug) => canais.get(slug) ?? "whatsapp";
  const antigos = Object.entries(estado.conversas ?? {});
  const leads = antigos.map(([id, antigo]) => planejarLead(id, antigo, { mapa, canalDe, pix }));
  const semEtapa = leads.filter((l) => !ETAPAS.includes(l.etapa)).length;
  if (semEtapa) throw erro(400, `${semEtapa} lead(s) da origem com etapa desconhecida.`);

  const chaves = new Set();
  for (const l of leads) {
    l.telefoneRepetido = l.chaveTelefone !== null && chaves.has(l.chaveTelefone);
    if (l.chaveTelefone) chaves.add(l.chaveTelefone);
  }

  const porId = new Map(leads.map((l) => [l.placeId, l]));
  const envios = [];
  let enviosSemLead = 0;
  for (const [i, e] of (estado.envios ?? []).entries()) {
    const lead = porId.get(e.id);
    if (!lead) { enviosSemLead++; continue; }
    if (!TIPOS_ENVIO.includes(e.tipo)) throw erro(400, `O envio ${i} da origem tem tipo desconhecido.`);
    envios.push({ lead: e.id, tipo: e.tipo, data: e.data, canal: lead.canal, nicho: lead.nicho, chave: `imp:${i}` });
    // Já recebeu a proposta: conta como lembrado e não ganha um lembrete novo.
    if (lead.etapa === "abordada" && (e.tipo === "segunda" || e.tipo === "lembrete")) lead.lembreteEm ??= `${e.data}T12:00:00-03:00`;
  }

  const titulos = new Map(antigos.filter(([, c]) => c.tituloWa).map(([id, c]) => [id, normalizar(c.tituloWa)]));
  const conversas = [];
  let conversasIgnoradas = 0;
  for (const c of juntarJids(guarda.conversas ?? {})) {
    const lead = acharLead(c, leads, titulos);
    if (!lead) { conversasIgnoradas++; continue; }
    conversas.push({ jid: c.jid, lead: lead.placeId, telefone: c.telefone, nome: c.nome, lidaAte: c.lidaAte, mensagens: c.mensagens.slice(-MAX_MENSAGENS).map((m) => paraMensagem(m, pix)) });
  }

  const doLead = prints.filter((p) => p.endsWith(".png") && porId.has(p.slice(0, -".png".length)));
  for (const t of textos) validarTexto(t);
  return {
    leads, envios, conversas, prints: doLead, nichos, listas, textos: semChave(textos, pix),
    contagens: {
      leads: leads.length, porEtapa: contarPor(leads, "etapa"), porNicho: contarPor(leads, "nicho"),
      envios: envios.length, enviosSemLead, conversasCasadas: conversas.length, conversasIgnoradas,
      prints: doLead.length, telefoneRepetido: leads.filter((l) => l.telefoneRepetido).map((l) => l.placeId),
    },
  };
}

// Grava o lead e devolve o id. Já importado ou já fora da fila: fica como está, porque dali em diante quem manda é o
// agente novo. Achado antes pela Busca e ainda na fila: recebe o histórico da origem.
async function gravarLead(tx, agente, lead, contas) {
  const { rows } = await tx.consultar("select id, agente, importado, etapa from prospeccao_leads where place_id = $1", [lead.placeId]);
  const atual = rows[0];
  if (atual && atual.agente !== agente) throw erro(409, `Um lead da origem já é do agente ${atual.agente}. Nada foi importado.`);
  if (atual) {
    const id = Number(atual.id);
    if (atual.importado) return id;
    if (atual.etapa !== "fila") { contas.mantidos++; return id; }
    await mudarLead(tx, id, (l) => { for (const [campo, v] of Object.entries(lead)) if (!IDENTIDADE.has(campo)) l[campo] = v; });
    contas.leads.atualizados++;
    return id;
  }
  // Outro lead do banco já tem esse telefone: entra com a marca, como as duplicatas da própria origem.
  const id = await inserirLead(tx, { ...lead, agente }) ?? await inserirLead(tx, { ...lead, agente, telefoneRepetido: true });
  if (id === null) throw erro(409, "Um lead da origem tem o mesmo Instagram de outro já gravado. Nada foi importado.");
  contas.leads.novos++;
  return id;
}

async function gravarConversa(tx, agente, c, lead, contas) {
  const nova = await tx.consultar(
    `insert into prospeccao_conversas (agente, jid, lead, telefone, nome, lida_ate) values ($1, $2, $3, $4, $5, $6)
     on conflict (agente, jid) do nothing returning id`, [agente, c.jid, lead, c.telefone, c.nome, c.lidaAte]);
  contas.conversas += nova.rowCount;
  const id = nova.rows[0]?.id
    ?? (await tx.consultar("update prospeccao_conversas set lead = coalesce(lead, $3) where agente = $1 and jid = $2 returning id", [agente, c.jid, lead])).rows[0].id;
  const { rowCount } = await tx.consultar(
    `insert into prospeccao_mensagens (conversa, msg_id, de_mim, texto, ts, ao_vivo, servidor)
     select $1, m.* from jsonb_to_recordset($2::jsonb) as m(msg_id text, de_mim boolean, texto text, ts bigint, ao_vivo boolean, servidor jsonb)
     on conflict do nothing`, [id, JSON.stringify(c.mensagens)]);
  contas.mensagens += rowCount;
}

// Só o que falta: nicho pelo slug, lista vazia, texto sem versão nenhuma.
async function gravarPadroes(tx, agente, { nichos, listas, textos }) {
  // A mesma trava do Configurar, e antes dos nichos, na mesma ordem dele (agente, depois nicho): uma lista ou um nicho
  // salvo na tela enquanto a importação roda não é apagado por ela, e as duas nunca esperam uma pela outra.
  await travarAgente(tx, agente);
  for (const { estado, dados } of nichos) {
    await tx.consultar(
      `insert into prospeccao_nichos (agente, slug, nome, estado, dados) values ($1, $2, $3, $4, $5)
       on conflict (agente, slug) do nothing`, [agente, dados.slug, dados.nome, estado, JSON.stringify(dados)]);
  }
  const atuais = await lerListas(tx, agente);
  const faltam = Object.entries(listas).filter(([k, v]) => v?.length && !atuais[k]?.length);
  if (faltam.length) await salvarListas(tx, agente, { ...atuais, ...Object.fromEntries(faltam) });
  for (const { chave, texto } of textos) {
    await tx.consultar(
      `insert into prospeccao_textos (agente, chave, versao, texto, autor)
       select $1::text, $2::text, 1, $3::text, 'importacao'
       where not exists (select 1 from prospeccao_textos where agente = $1 and chave = $2)
       on conflict do nothing`, [agente, chave, texto]);
  }
}

/**
 * Grava o plano inteiro numa transação e conta só o que entrou agora; `mantidos` são os leads da Busca que já tinham
 * saído da fila. Nada aqui captura 23505: duplicata é `on conflict`.
 */
export function aplicar(banco, plano, { agente }) {
  return banco.transacao(async (q) => {
    const tx = { consultar: q };
    const contas = { leads: { novos: 0, atualizados: 0 }, mantidos: 0, envios: 0, conversas: 0, mensagens: 0 };
    await gravarPadroes(tx, agente, plano);
    const ids = new Map();
    for (const lead of plano.leads) ids.set(lead.placeId, await gravarLead(tx, agente, lead, contas));
    for (const e of plano.envios) {
      const { rowCount } = await tx.consultar(
        `insert into prospeccao_envios (agente, canal, lead, tipo, nicho, estado, data, chave_importacao)
         values ($1, $2, $3, $4, $5, 'enviado', $6, $7) on conflict (agente, chave_importacao) do nothing`,
        [agente, e.canal, ids.get(e.lead), e.tipo, e.nicho, e.data, e.chave]);
      contas.envios += rowCount;
    }
    for (const c of plano.conversas) await gravarConversa(tx, agente, c, ids.get(c.lead), contas);
    return contas;
  });
}

// A mensagem do JSON.parse cita um pedaço do arquivo, que aqui é dado de lead.
function lerJsonDaOrigem(arquivo) {
  const texto = readFileSync(arquivo, "utf8");
  try { return JSON.parse(texto); } catch { throw erro(400, `${basename(arquivo)} não é um JSON válido.`); }
}

/**
 * Importa a pasta `origem` pelo arquivo `mapa`. `seco`: só conta, sem gravar nada nem usar o banco. De verdade, devolve
 * as mesmas contagens com `leads`, `envios`, `conversas` e `mensagens` do que entrou nesta rodada.
 */
export async function importar({ raiz, banco, home, agente, origem, mapa: arquivoDoMapa, textos: pastaDosTextos, envAntigo, seco = false, avisar = console.error }) {
  const mapa = lerJsonDaOrigem(arquivoDoMapa);
  const antigas = envAntigo ? parseEnv(readFileSync(envAntigo, "utf8")) : {};
  const { pix: nomeDoPix, linkExemplo } = mapa.variaveis ?? {};
  const pix = antigas[nomeDoPix]?.trim() || null;
  if (!seco && nomeDoPix && !pix) throw erro(400, `Falta ${nomeDoPix} no env antigo: sem ela, a chave PIX entraria no banco sem ser trocada.`);
  if (!pastaDosTextos && Object.keys(mapa.textos ?? {}).length) avisar("aviso: textos não importados; passe --textos <pasta references>");
  const link = antigas[linkExemplo]?.trim();
  if (link) for (const n of mapa.nichos ?? []) if (n.slug === mapa.nichoPadrao) n.link = link;

  const guarda = join(origem, "wa-guarda.json");
  const prints = join(origem, "prints");
  const plano = planejar({
    estado: lerJsonDaOrigem(join(origem, "estado.json")),
    guarda: existsSync(guarda) ? lerJsonDaOrigem(guarda) : {},
    mapa, pix,
    prints: existsSync(prints) ? readdirSync(prints) : [],
    textos: pastaDosTextos ? Object.entries(mapa.textos ?? {}).map(([arquivo, chave]) => ({ chave, texto: readFileSync(join(pastaDosTextos, basename(arquivo)), "utf8") })) : [],
  });
  const foraDoMapa = Object.keys(plano.contagens.porNicho).filter((slug) => !plano.nichos.some((n) => n.dados.slug === slug));
  if (foraDoMapa.length) avisar(`aviso: nicho fora do mapa, tratado como WhatsApp: ${foraDoMapa.join(", ")}`);
  if (seco) return plano.contagens;

  const { mantidos, ...gravado } = await aplicar(banco, plano, { agente });
  if (mantidos) avisar(`aviso: ${mantidos} lead(s) já trabalhados no painel ficaram como estão`);
  try {
    const destino = resolve(pastaDaProspeccao(lerCliente(raiz), home, agente), "prints");
    if (plano.prints.length) mkdirSync(destino, { recursive: true });
    for (const p of plano.prints) if (!existsSync(join(destino, p))) copyFileSync(join(prints, p), join(destino, p));
    // Chave que o dono já trocou no painel não volta para a antiga.
    if (pix && !lerVariaveis(raiz)[variavelDoPix(agente)]) definirVariavel(raiz, variavelDoPix(agente), pix);
  } catch (e) {
    throw erro(500, `O banco já foi gravado, mas os prints ou a chave PIX não (${e.code ?? "erro"}). Rode de novo para completar.`);
  }
  return { ...plano.contagens, ...gravado };
}

const USO = "Uso: node ops/prospeccao/importar.mjs --agente <id> --origem <pasta dados> --mapa <arquivo> [--textos <pasta references>] [--env-antigo <arquivo>] [--seco]";

// O Postgres cita o valor recusado na mensagem; aqui sai só o código e o lugar. `severity` só vem em erro dele.
function fraseDoErro(e) {
  if (!e.status && e.severity) return `O banco recusou a importação (${[e.code, e.table, e.column ?? e.constraint].filter(Boolean).join(", ")}). Nada foi gravado.`;
  return e.message;
}

async function principal(argv) {
  let o;
  try {
    const texto = { type: "string" };
    o = parseArgs({ args: argv, options: { agente: texto, origem: texto, mapa: texto, textos: texto, "env-antigo": texto, seco: { type: "boolean" } } }).values;
  } catch { o = {}; }
  if (!idValido(o.agente) || !o.origem || !o.mapa) { console.error(USO); return 2; }
  const raiz = raizDoWorkspace();
  let banco;
  try {
    if (!o.seco && tipoDoAgente(lerAgentes(raiz)[o.agente]) !== "prospeccao") throw erro(404, `${o.agente} não é um agente de prospecção neste workspace.`);
    if (!o.seco) banco = await bancoPreguicoso({ raiz, motor: raizDoMotor() })();
    const contagens = await importar({ raiz, banco, home: homedir(), agente: o.agente, origem: o.origem, mapa: o.mapa, textos: o.textos, envAntigo: o["env-antigo"], seco: o.seco });
    console.log(JSON.stringify(contagens, null, 2));
    return 0;
  } catch (e) {
    console.error(fraseDoErro(e));
    return 1;
  } finally { await banco?.fechar(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await principal(process.argv.slice(2));
