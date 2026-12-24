// "Entrar com Google" do painel: a chave que o dono criou no Google Cloud e a conta Google ligada a cada pessoa.
// Fica em estado/conexoes/google-login.json (0600, fora do git), ao lado das senhas. O segredo nunca volta para a tela.
// Quem entra é a conta Google ligada por alguém que já estava dentro do painel: o email sozinho não abre nada, vale o `sub`
// (o número da conta no Google, que não muda nem passa para outra pessoa).
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { arquivoConexao, relConexao } from "../comum/caminhos.mjs";
import { ehObjeto, erro, gravarAtomico } from "../comum/util.mjs";
import { lerPessoas } from "./pessoa.mjs";

export const ARQUIVO_GOOGLE = relConexao("google-login");
const ID = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/, SEGREDO = /^[\w-]{16,128}$/, SUB = /^[0-9]{5,64}$/;

// { app: { id, segredo } | null, contas: { pessoa: { sub, email } } }. Arquivo estragado lança: quem chama decide.
export function lerGoogle(raiz) {
  const arquivo = arquivoConexao(raiz, "google-login");
  if (!existsSync(arquivo)) return { app: null, contas: {} };
  let d;
  try { d = JSON.parse(readFileSync(arquivo, "utf8")); } catch { d = null; }
  if (!ehObjeto(d) || !ehObjeto(d.contas ?? {})) throw new Error(`${ARQUIVO_GOOGLE} corrompido`);
  return { app: ID.test(d.app?.id) && SEGREDO.test(d.app?.segredo) ? { id: d.app.id, segredo: d.app.segredo } : null, contas: d.contas ?? {} };
}

function gravar(raiz, dados) {
  const arquivo = arquivoConexao(raiz, "google-login");
  mkdirSync(dirname(arquivo), { recursive: true });
  gravarAtomico(arquivo, JSON.stringify(dados, null, 2) + "\n", 0o600);
  try { chmodSync(arquivo, 0o600); } catch { /* Windows */ }
}

// O arquivo que o Google dá em "Fazer download do JSON". `retorno` é o endereço deste painel: se faltar na chave, o Google
// recusaria só lá na frente, com uma página de erro dele.
export function lerChaveDoGoogle(texto, retorno) {
  let d;
  try { d = JSON.parse(String(texto ?? "")); } catch { throw erro(400, "Esse arquivo não é a chave do Google. Use o JSON que ele oferece para baixar."); }
  if (ehObjeto(d?.installed)) throw erro(400, "Essa chave é de app para computador. No Google, crie uma do tipo Aplicativo da Web.");
  const id = d?.web?.client_id, segredo = d?.web?.client_secret;
  if (!ID.test(id) || !SEGREDO.test(segredo)) throw erro(400, "Esse arquivo não é a chave do Google. Use o JSON que ele oferece para baixar.");
  if (!Array.isArray(d.web.redirect_uris) || !d.web.redirect_uris.includes(retorno)) throw erro(400, `No Google, a chave precisa ter este endereço de redirecionamento: ${retorno}`);
  return { id, segredo };
}

export const guardarApp = (raiz, { id, segredo }) => gravar(raiz, { ...lerGoogle(raiz), app: { id, segredo } });

// Uma conta Google abre o perfil de uma pessoa só.
export function ligarGoogle(raiz, pessoa, { sub, email }) {
  if (lerPessoas(raiz)[pessoa]?.dono !== true) throw erro(403, "Só o dono entra no painel.");
  if (!SUB.test(sub)) throw erro(400, "O Google não disse qual é a conta.");
  const d = lerGoogle(raiz);
  if (Object.entries(d.contas).some(([p, c]) => p !== pessoa && c?.sub === sub)) throw erro(409, "Essa conta do Google já abre o perfil de outra pessoa.");
  gravar(raiz, { ...d, contas: { ...d.contas, [pessoa]: { sub, email: String(email ?? "").slice(0, 254).toLowerCase() } } });
}

export function desligarGoogle(raiz, pessoa) {
  const d = lerGoogle(raiz), contas = { ...d.contas };
  delete contas[pessoa];
  gravar(raiz, { ...d, contas });
}

// A pessoa que essa conta Google abre, ou null. Como na senha, quem deixou de ser dono não entra.
export function quemEntraComGoogle(raiz, sub) {
  if (!SUB.test(sub)) return null;
  const pessoa = Object.entries(lerGoogle(raiz).contas).find(([, c]) => c?.sub === sub)?.[0];
  return pessoa && lerPessoas(raiz)[pessoa]?.dono === true ? pessoa : null;
}

// No campo de entrar vale o email da conta Google ligada no lugar do usuário. Sem achar, devolve o que veio.
export function usuarioDoEmail(raiz, texto) {
  if (!texto.includes("@")) return texto;
  try { return Object.entries(lerGoogle(raiz).contas).find(([, c]) => c?.email === texto)?.[0] ?? texto; } catch { return texto; }
}
