// WhatsApp pessoal: a conta da própria pessoa, que o agente dela lê e por onde responde. Não é o canal da Revy
// (ops/canal/whatsapp.mjs) nem a prospecção (ops/conexoes/prospeccao.mjs): sessão, pasta, rotas e tabelas são outras.
// Aqui ficam os nomes, os limites e os dois arquivos que o serviço escreve:
//   <casa>/<pastaDados>/whatsapp-pessoal/<workspace>/   fora do workspace e do backup, 0700: a sessão de cada pessoa (quem
//                                                       tem esses arquivos tem o WhatsApp dela) e servico.json (porta e token)
//   estado/whatsapp-pessoal.json                        sem segredo: { <pessoa>: { final, desde, situacao } }
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { lerCliente, moduloLigado } from "../../comum/cliente.mjs";
import { gravarAtomico, lerJson } from "../../comum/util.mjs";
import { donoDe } from "../../pessoas/pessoa.mjs";

// Como a conta se chama nas listas de contas dos agentes, e o módulo e o serviço dela.
export const CONTA = "whatsapp";
export const MODULO = "whatsappPessoal";
export const SERVICO = "whatsapp-pessoal";

export const DIAS_GUARDADOS = 90;
export const GUARDA_MS = DIAS_GUARDADOS * 86_400_000;
export const ENVIOS_POR_HORA = 20;
export const MAX_TEXTO_ENVIO = 2000;
// O que uma leitura devolve ao agente, no total.
export const MAX_SAIDA = 12_000;

const SLUG = /^[a-z][a-z0-9-]{0,39}$/;
export const pessoaValida = (p) => typeof p === "string" && SLUG.test(p);
// Por ora só o dono da instalação conecta o próprio WhatsApp. Com mais de um dono no registro, vale um só (o mesmo de
// donoDe): uma marca na Revy ou num agente, que são de todos os donos, nunca abre o WhatsApp de outro.
export const donoDoWhatsapp = (pessoas, p) => pessoaValida(p) && pessoas?.[p]?.dono === true && donoDe(pessoas) === p;

// As tools desta conta nos dois harness: whatsapp_<pessoa>__x no OpenClaw, whatsapp__x no pedido do Claude Code e
// mcp__whatsapp__x no próprio Claude Code.
export const DO_WHATSAPP = /^(mcp__)?whatsapp(_[a-z0-9-]+)?__/i;
export const ENVIO_WHATSAPP = /^(mcp__)?whatsapp(_[a-z0-9-]+)?__acao_enviar_mensagem$/i;

// Um workspace por pasta: duas instalações na mesma máquina não dividem sessão.
export function pastaDoServico(raiz, { casa = homedir(), env = process.env } = {}) {
  if (env.WHATSAPP_PESSOAL_PASTA) return resolve(env.WHATSAPP_PESSOAL_PASTA);
  let real = resolve(raiz);
  try { real = realpathSync(real); } catch { /* ainda não existe */ }
  if (process.platform === "win32") real = real.toLowerCase();
  return join(casa, ...lerCliente(raiz).pastaDados.split(/[\\/]/), "whatsapp-pessoal", createHash("sha256").update(real).digest("hex").slice(0, 12));
}

export function pastaDaSessao(pasta, pessoa) {
  if (!pessoaValida(pessoa)) throw new Error("pessoa inválida");
  return join(pasta, "sessoes", pessoa);
}

export function criarPastaPrivada(pasta) {
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  try { chmodSync(pasta, 0o700); } catch { /* Windows: vale a permissão da pasta da pessoa */ }
  return pasta;
}

// Segredo nasce 0600 já no temporário: entre gravar e mudar a permissão ninguém lê.
export function gravarPrivado(arquivo, conteudo) {
  criarPastaPrivada(dirname(arquivo));
  const temporario = `${arquivo}.tmp`;
  rmSync(temporario, { force: true });
  writeFileSync(temporario, conteudo, { mode: 0o600 });
  renameSync(temporario, arquivo);
}

export const temSessao = (pasta, pessoa) => existsSync(join(pastaDaSessao(pasta, pessoa), "creds.json"));
export function apagarSessao(pasta, pessoa) { rmSync(pastaDaSessao(pasta, pessoa), { recursive: true, force: true }); }

const arquivoSituacao = (raiz) => join(raiz, "estado", "whatsapp-pessoal.json");
// "ligada": o agente pode usar (mesmo com a rede caída agora). As outras três: a pessoa precisa voltar à tela.
export const SITUACOES = Object.freeze(["ligada", "deslogada", "recusada", "substituida"]);

export function lerSituacoes(raiz) {
  const dado = lerJson(arquivoSituacao(raiz));
  if (!dado || typeof dado !== "object" || Array.isArray(dado)) return {};
  return Object.fromEntries(Object.entries(dado).filter(([p, v]) => pessoaValida(p) && v && typeof v === "object" && /^\d{4}$/.test(v.final) && SITUACOES.includes(v.situacao))
    .map(([p, v]) => [p, { final: v.final, desde: Number.isFinite(v.desde) ? v.desde : null, situacao: v.situacao }]));
}

export function gravarSituacao(raiz, pessoa, valor) {
  if (!pessoaValida(pessoa)) throw new Error("pessoa inválida");
  const todas = lerSituacoes(raiz);
  if (valor) todas[pessoa] = valor; else delete todas[pessoa];
  gravarAtomico(arquivoSituacao(raiz), JSON.stringify(todas, null, 2));
}

export const conectado = (raiz, pessoa) => lerSituacoes(raiz)[pessoa]?.situacao === "ligada";
// Quem tem a conta, para a config do gateway, o Claude Code e as telas. Deslogada também conta: a tool existe e diz ao
// agente que a pessoa precisa reconectar.
export const pessoasComConta = (raiz) => (moduloLigado(MODULO, raiz) ? Object.keys(lerSituacoes(raiz)).sort() : []);
export const rotuloDaConta = (raiz, pessoa) => { const s = lerSituacoes(raiz)[pessoa]; return s ? `WhatsApp, final ${s.final}` : "WhatsApp"; };

export function lerServico(pasta) {
  try {
    const s = JSON.parse(readFileSync(join(pasta, "servico.json"), "utf8"));
    return Number.isInteger(s?.porta) && typeof s.token === "string" && s.token.length >= 32 ? { porta: s.porta, token: s.token, pid: s.pid } : null;
  } catch { return null; }
}

const FORA = "O WhatsApp não respondeu. Tente de novo em um minuto.";
// Chamada ao serviço, de quem roda na mesma máquina (painel e MCP). Erro do serviço vira Error com a frase dele e `status`.
export async function chamarServico(pasta, rota, dados, { buscar = fetch, prazoMs = 30_000 } = {}) {
  const s = lerServico(pasta);
  if (!s) throw Object.assign(new Error(FORA), { status: 503 });
  let r, corpo;
  try {
    r = await buscar(`http://127.0.0.1:${s.porta}${rota}`, { method: "POST", headers: { authorization: `Bearer ${s.token}`, "content-type": "application/json" }, body: JSON.stringify(dados), signal: AbortSignal.timeout(prazoMs) });
    corpo = await r.json();
  } catch { throw Object.assign(new Error(FORA), { status: 503 }); }
  if (!r.ok) throw Object.assign(new Error(typeof corpo?.erro === "string" ? corpo.erro : FORA), { status: r.status });
  return corpo;
}
