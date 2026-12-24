// A conta criada na tela "Criar conta" (estado/conexoes/conta.json, fora do git): o email ou usuário que o dono escolheu. Vale no
// campo de entrar no lugar do id do perfil dele, que nasce na instalação ("dono") antes de alguém dizer o nome. No computador da
// pessoa ela pode deixar para depois, e aí o arquivo só diz isso.
import { arquivoConexao } from "../comum/caminhos.mjs";
import { erro, gravarAtomico, lerJson } from "../comum/util.mjs";
import { definirSenha, lerSenhas, MIN_SENHA } from "./senha.mjs";
import { desligarGoogle, lerGoogle, ligarGoogle, usuarioDoEmail } from "./google.mjs";

/** Ninguém criou senha nem ligou o Google: a instalação ainda não é de ninguém. Arquivo ilegível lança, e não conta como "sem". */
export const semConta = (raiz) => !Object.keys(lerSenhas(raiz)).length && !Object.keys(lerGoogle(raiz).contas).length;

const limpar = (texto) => String(texto ?? "").trim().toLowerCase().slice(0, 254);
const lerConta = (raiz) => lerJson(arquivoConexao(raiz, "conta")) ?? {};
const gravarConta = (raiz, conta) => gravarAtomico(arquivoConexao(raiz, "conta"), JSON.stringify(conta) + "\n", 0o600);
const NOME = /^[^\s<>"'&]{2,}$/;

/** O perfil de quem digitou isto no campo de entrar: o nome da conta, o email do Google ligado ou o próprio id. */
export function perfilDoUsuario(raiz, texto) {
  const digitado = limpar(texto), conta = lerConta(raiz);
  return digitado && conta.usuario === digitado && typeof conta.pessoa === "string" ? conta.pessoa : usuarioDoEmail(raiz, digitado);
}

/** O email da conta Google ligada a esta pessoa, ou null. */
export function emailDoGoogle(raiz, pessoa) { try { return lerGoogle(raiz).contas[pessoa]?.email ?? null; } catch { return null; } }
const nomeDaConta = (raiz, pessoa) => { const conta = lerConta(raiz); return conta.pessoa === pessoa && typeof conta.usuario === "string" ? conta.usuario : null; };

/** O que a pessoa digita para entrar: o nome escolhido na conta, o email do Google ligado ou, sem eles, o id. */
export const usuarioDaPessoa = (raiz, pessoa) => nomeDaConta(raiz, pessoa) ?? (emailDoGoogle(raiz, pessoa) || pessoa);

const conferirTamanho = (senha) => { if (typeof senha !== "string" || [...senha].length < MIN_SENHA) throw erro(400, `A senha precisa de pelo menos ${MIN_SENHA} caracteres.`); };

/** A senha da instalação que ainda não tem uma. */
export function criarSenha(raiz, pessoa, senha) {
  conferirTamanho(senha);
  definirSenha(raiz, pessoa, senha);
}

export function criarConta(raiz, pessoa, { usuario, senha }) {
  const nome = limpar(usuario);
  if (!NOME.test(nome)) throw erro(400, "Use um email ou um usuário sem espaços.");
  conferirTamanho(senha);
  gravarConta(raiz, { pessoa, usuario: nome });
  definirSenha(raiz, pessoa, senha); // por último: com a senha no disco a conta existe e o código de instalação morre
}

/** A primeira conta, com o Google no lugar da senha. Nada espera no meio: de duas voltas juntas, a segunda já encontra a conta. */
export function criarContaComGoogle(raiz, pessoa, { sub, email }) {
  if (!semConta(raiz)) throw erro(409, "Esta instalação já tem conta. Entre com ela.");
  ligarGoogle(raiz, pessoa, { sub, email });
}

/** Tira o Google. O email que a pessoa digitava segue valendo no campo de entrar, agora com a senha. */
export function tirarGoogle(raiz, pessoa) {
  const usuario = usuarioDaPessoa(raiz, pessoa);
  desligarGoogle(raiz, pessoa);
  const conta = lerConta(raiz);
  if (usuario !== pessoa && NOME.test(usuario) && (conta.pessoa ?? pessoa) === pessoa) gravarConta(raiz, { pessoa, usuario });
}

/** "Agora não", na primeira abertura no computador da pessoa: vale para a instalação, e a pergunta não volta sozinha. */
export const deixarParaDepois = (raiz) => gravarConta(raiz, { ...lerConta(raiz), depois: new Date().toISOString() });
export const ficouParaDepois = (raiz) => typeof lerConta(raiz).depois === "string";
