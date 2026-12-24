// A conta criada na tela "Criar conta" de um servidor (estado/conexoes/conta.json, fora do git): o email ou usuário que o dono
// escolheu. Vale no campo de entrar no lugar do id do perfil dele, que nasce na instalação ("dono") antes de alguém dizer o nome.
import { arquivoConexao } from "../comum/caminhos.mjs";
import { erro, gravarAtomico, lerJson } from "../comum/util.mjs";
import { definirSenha, lerSenhas, MIN_SENHA } from "./senha.mjs";
import { lerGoogle, usuarioDoEmail } from "./google.mjs";

/** Ninguém criou senha nem ligou o Google: a instalação ainda não é de ninguém. Arquivo ilegível lança, e não conta como "sem". */
export const semConta = (raiz) => !Object.keys(lerSenhas(raiz)).length && !Object.keys(lerGoogle(raiz).contas).length;

const limpar = (texto) => String(texto ?? "").trim().toLowerCase().slice(0, 254);
const lerConta = (raiz) => lerJson(arquivoConexao(raiz, "conta")) ?? {};

/** O perfil de quem digitou isto no campo de entrar: o nome da conta, o email do Google ligado ou o próprio id. */
export function perfilDoUsuario(raiz, texto) {
  const digitado = limpar(texto), conta = lerConta(raiz);
  return digitado && conta.usuario === digitado && typeof conta.pessoa === "string" ? conta.pessoa : usuarioDoEmail(raiz, digitado);
}

/** O que a pessoa digita para entrar: o nome escolhido na conta ou, sem ela, o id. */
export function usuarioDaPessoa(raiz, pessoa) {
  const conta = lerConta(raiz);
  return conta.pessoa === pessoa && typeof conta.usuario === "string" ? conta.usuario : pessoa;
}

const conferirTamanho = (senha) => { if (typeof senha !== "string" || [...senha].length < MIN_SENHA) throw erro(400, `A senha precisa de pelo menos ${MIN_SENHA} caracteres.`); };

/** A senha da instalação que ainda não tem uma. */
export function criarSenha(raiz, pessoa, senha) {
  conferirTamanho(senha);
  definirSenha(raiz, pessoa, senha);
}

export function criarConta(raiz, pessoa, { usuario, senha }) {
  const nome = limpar(usuario);
  if (!/^[^\s<>"'&]{2,}$/.test(nome)) throw erro(400, "Use um email ou um usuário sem espaços.");
  conferirTamanho(senha);
  gravarAtomico(arquivoConexao(raiz, "conta"), JSON.stringify({ pessoa, usuario: nome }) + "\n", 0o600);
  definirSenha(raiz, pessoa, senha); // por último: com a senha no disco a conta existe e o código de instalação morre
}
