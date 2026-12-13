// O nível do card: quanta conferência ele passa. O Grill escolhe, o dono troca pela tela e o servidor só sobe, quando o card
// mexe em arquivo sensível. Funções puras; quem grava é o criarEsteira (esteira.mjs).
export const NIVEIS = Object.freeze(["rapida", "normal", "cuidadosa"]);

// Card antigo, ou com o Grill ainda aberto, não tem nível: vale `normal`.
export const nivelDo = (card) => (NIVEIS.includes(card?.nivel) ? card.nivel : "normal");
// Sem Produto nem Design.
export const enxuto = (card) => nivelDo(card) === "rapida" || card?.tamanho === "pequeno" || card?.tipo === "refactor";

const SENSIVEIS = new Set([
  "auth", "oauth", "authentication", "authorization", "autenticacao", "autorizacao", "login", "senha", "senhas", "password", "passwords",
  "sessao", "sessoes", "session", "sessions", "segredo", "segredos", "secret", "secrets", "credencial", "credenciais", "credentials", "cifra", "crypto",
  "permissao", "permissoes", "permission", "permissions", "aprovacao", "approval",
  "migracao", "migracoes", "migration", "migrations", "deploy",
]);
const WORKFLOWS = ".github/workflows/";
const FORA = /\.(?:css|md|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot)$/i;
const TESTE = /(?:[._-](?:test|spec)\.[a-z]+|^test_[^/]*\.py)$/i;
// "site/servidor/OAuthClient.mjs" -> site, servidor, o, auth, client, mjs, oauth (o nome sem partir as maiúsculas também conta).
function palavras(caminho) {
  const limpo = caminho.normalize("NFD").replace(/\p{M}/gu, "");
  const partido = limpo.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return `${partido} ${limpo}`.toLowerCase().split(/[^a-z]+/).filter(Boolean);
}
const prefixo = (p) => String(p).replace(/\\/g, "/").replace(/^(?:\.?\/)+/, "").toLowerCase();

// Os caminhos (relativos ao repo) que obrigam a conferência completa. `extras`: prefixos que o projeto acrescenta
// (`esteira.sensivel` do config/cliente.json); neles conta qualquer tipo de arquivo.
export function sensiveis(arquivos, extras = []) {
  const doProjeto = extras.map(prefixo).filter(Boolean);
  return arquivos.filter((a) => {
    if (a.startsWith(WORKFLOWS) || doProjeto.some((p) => a.toLowerCase().startsWith(p))) return true;
    const nome = a.split("/").pop();
    if (FORA.test(nome) || TESTE.test(nome)) return false;
    return palavras(a).some((p) => SENSIVEIS.has(p));
  });
}
