// Cópia do backup noturno (o .tgz.gbb, já cifrado) num bucket S3 fora desta máquina: o R2 da Cloudflare.
// Sem SDK: a assinatura v4 da AWS em HMAC do node:crypto e o fetch do Node, como o alerta.mjs faz com o SMTP.
//
// Config pelo ambiente (o .env). Sem as quatro primeiras, o backup fica só na pasta local:
//   BACKUP_S3_ENDPOINT   https://<conta>.r2.cloudflarestorage.com (o ID da conta aparece no painel do R2)
//   BACKUP_S3_BUCKET     nome do bucket, privado, só para isto
//   BACKUP_S3_CHAVE      o Access Key ID de um token de API do R2 com acesso só a esse bucket
//   BACKUP_S3_SEGREDO    o Secret Access Key desse token
//   BACKUP_S3_REGIAO     opcional, padrão auto (é o que o R2 usa)
//
// Endereço no estilo caminho (<endpoint>/<bucket>/<chave>). Erros saem com causa fixa: nem
// chave, nem segredo, nem resposta do servidor vão para o email.
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const TEMPO_MS = 10 * 60 * 1000;

export function configDaNuvem(ambiente = process.env) {
  const v = (nome) => ambiente[nome]?.trim() || undefined;
  const endpoint = v("BACKUP_S3_ENDPOINT")?.replace(/\/+$/, "");
  const bucket = v("BACKUP_S3_BUCKET");
  const chave = v("BACKUP_S3_CHAVE");
  const segredo = v("BACKUP_S3_SEGREDO");
  if (!endpoint || !bucket || !chave || !segredo || !endpoint.startsWith("https://")) return null;
  return { endpoint, bucket, chave, segredo, regiao: v("BACKUP_S3_REGIAO") ?? "auto" };
}

const sha256 = (dados) => createHash("sha256").update(dados).digest("hex");
const hmac = (chave, texto) => createHmac("sha256", chave).update(texto).digest();
// Codificação da AWS: tudo menos A-Z a-z 0-9 - _ . ~ vira %XX.
const codificar = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

// Cabeçalhos assinados de um pedido (AWS Signature Version 4, serviço s3).
// `cabecalhos` são os extras que entram na assinatura; host, x-amz-date e x-amz-content-sha256 sempre entram.
export function assinar({ chave, segredo, regiao, metodo, url, cabecalhos = {}, hashCorpo, agora = Date.now() }) {
  const amzData = new Date(agora).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const dia = amzData.slice(0, 8);
  const todos = { ...Object.fromEntries(Object.entries(cabecalhos).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), host: url.host, "x-amz-content-sha256": hashCorpo, "x-amz-date": amzData };
  const nomes = Object.keys(todos).sort();
  const caminho = url.pathname.split("/").map((p) => codificar(decodeURIComponent(p))).join("/") || "/";
  const query = [...url.searchParams].map(([k, v]) => [codificar(k), codificar(v)]).sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&");
  const canonico = [metodo, caminho, query, ...nomes.map((n) => `${n}:${todos[n]}`), "", nomes.join(";"), hashCorpo].join("\n");
  const escopo = `${dia}/${regiao}/s3/aws4_request`;
  const paraAssinar = ["AWS4-HMAC-SHA256", amzData, escopo, sha256(canonico)].join("\n");
  const chaveDeAssinatura = hmac(hmac(hmac(hmac(`AWS4${segredo}`, dia), regiao), "s3"), "aws4_request");
  const assinatura = createHmac("sha256", chaveDeAssinatura).update(paraAssinar).digest("hex");
  const { host: _host, ...semHost } = todos;
  return { ...semHost, authorization: `AWS4-HMAC-SHA256 Credential=${chave}/${escopo}, SignedHeaders=${nomes.join(";")}, Signature=${assinatura}` };
}

export const falha = (causa) => Object.assign(new Error(causa), { causaFixa: true });

async function pedido(cfg, metodo, chaveObjeto, { query = "", corpo, buscar = fetch } = {}) {
  const url = new URL(`${cfg.endpoint}/${codificar(cfg.bucket)}${chaveObjeto ? `/${codificar(chaveObjeto)}` : ""}${query}`);
  const headers = assinar({ ...cfg, metodo, url, hashCorpo: sha256(corpo ?? ""), cabecalhos: {} });
  try {
    return await buscar(url.href, { method: metodo, headers, body: corpo, signal: AbortSignal.timeout(TEMPO_MS) });
  } catch {
    throw falha("nuvem fora do alcance");
  }
}

// Sobe o arquivo com o próprio nome como chave e confere pelo HEAD que o tamanho bate.
export async function enviarArquivo(cfg, arquivo, { buscar } = {}) {
  const corpo = readFileSync(arquivo);
  const chave = basename(arquivo);
  const r = await pedido(cfg, "PUT", chave, { corpo, buscar });
  if (!r.ok) throw falha(`envio para a nuvem recusado (HTTP ${r.status})`);
  const h = await pedido(cfg, "HEAD", chave, { buscar });
  if (!h.ok || Number(h.headers.get("content-length")) !== corpo.length) throw falha("o arquivo na nuvem não tem o tamanho do local");
  return { chave, bytes: corpo.length };
}

export async function listarObjetos(cfg, prefixo, { buscar } = {}) {
  const r = await pedido(cfg, "GET", "", { query: `?list-type=2&prefix=${codificar(prefixo)}`, buscar });
  if (!r.ok) throw falha(`listagem da nuvem recusada (HTTP ${r.status})`);
  const xml = await r.text();
  return [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
}

export async function apagarObjeto(cfg, chave, { buscar } = {}) {
  const r = await pedido(cfg, "DELETE", chave, { buscar });
  if (!r.ok && r.status !== 404) throw falha(`remoção na nuvem recusada (HTTP ${r.status})`);
}

// openclaw<sufixo>-AAAA-MM-DD.tgz: o perfil padrão (vazio) não tem sufixo. O backup.mjs nomeia o arquivo com o mesmo sufixo.
export const sufixoDo = (perfil) => (perfil ? `-${perfil}` : "");

// Mesma retenção da pasta local: ficam as `manter` noites mais novas deste perfil. Devolve quantas saíram.
export async function podarNuvem(cfg, perfil, manter, { buscar } = {}) {
  const padrao = new RegExp(`^openclaw${sufixoDo(perfil.replace(/[^A-Za-z0-9_-]/g, ""))}-\\d{4}-\\d{2}-\\d{2}\\.tgz(\\.gbb)?$`);
  const velhos = (await listarObjetos(cfg, `openclaw${sufixoDo(perfil)}-`, { buscar })).filter((k) => padrao.test(k)).sort().reverse().slice(manter);
  for (const k of velhos) await apagarObjeto(cfg, k, { buscar });
  return velhos.length;
}
