// O nível do card: quanta conferência ele passa. O Grill escolhe, o dono troca pela tela e o servidor só sobe, quando o card
// mexe em arquivo sensível. Funções puras; quem grava é o criarEsteira (esteira.mjs).
export const NIVEIS = Object.freeze(["rapida", "normal", "cuidadosa"]);

// Card antigo, ou com o Grill ainda aberto, não tem nível: vale `normal`.
export const nivelDo = (card) => (NIVEIS.includes(card?.nivel) ? card.nivel : "normal");
// Sem Produto nem Design.
export const enxuto = (card) => nivelDo(card) === "rapida" || card?.tamanho === "pequeno" || card?.tipo === "refactor";

export const abaixo = (a, b) => NIVEIS.indexOf(a) < NIVEIS.indexOf(b);

// Até a primeira PR, com o card ainda andando.
export const ESTADOS_COM_TROCA = Object.freeze(["grill", "spec-para-aprovar", "na-fila", "fazendo", "travou"]);
export const podeTrocarNivel = (card) => !card?.pr && ESTADOS_COM_TROCA.includes(card?.estado);

// Assunto (como o dono lê) -> as palavras do caminho que o denunciam.
const ASSUNTOS = Object.entries({
  "login e senha": ["auth", "oauth", "authentication", "authorization", "autenticacao", "autorizacao", "login", "senha", "senhas", "password", "passwords",
    "sessao", "sessoes", "session", "sessions", "segredo", "segredos", "secret", "secrets", "credencial", "credenciais", "credentials", "cifra", "crypto"],
  "permissões": ["permissao", "permissoes", "permission", "permissions", "aprovacao", "approval"],
  deploy: ["deploy"],
  banco: ["migracao", "migracoes", "migration", "migrations"],
});
const OUTRO = "uma parte sensível do projeto";
const WORKFLOWS = ".github/workflows/";
const FORA = /\.(?:css|md|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot)$/i;
export const TESTE = /(?:[._-](?:test|spec)\.[a-z]+|^test_[^/]*\.py)$/i;
// "site/servidor/OAuthClient.mjs" -> site, servidor, o, auth, client, mjs, oauth (o nome sem partir as maiúsculas também conta).
function palavras(caminho) {
  const limpo = caminho.normalize("NFD").replace(/\p{M}/gu, "");
  const partido = limpo.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return `${partido} ${limpo}`.toLowerCase().split(/[^a-z]+/).filter(Boolean);
}
const assuntosDe = (caminho) => (caminho.startsWith(WORKFLOWS) ? ["deploy"]
  : ASSUNTOS.filter(([, lista]) => palavras(caminho).some((p) => lista.includes(p))).map(([nome]) => nome));
const prefixo = (p) => String(p).replace(/\\/g, "/").replace(/^(?:\.?\/)+/, "").toLowerCase();

// Os caminhos (relativos ao repo) que obrigam a conferência completa. `extras`: prefixos que o projeto acrescenta
// (`esteira.sensivel` do config/cliente.json); neles conta qualquer tipo de arquivo.
export function sensiveis(arquivos, extras = []) {
  const doProjeto = extras.map(prefixo).filter(Boolean);
  return arquivos.filter((a) => {
    if (doProjeto.some((p) => a.toLowerCase().startsWith(p))) return true;
    const nome = a.split("/").pop();
    if (!a.startsWith(WORKFLOWS) && (FORA.test(nome) || TESTE.test(nome))) return false;
    return assuntosDe(a).length > 0;
  });
}

// Do que os arquivos sensíveis tratam, numa frase: "login e senha", "permissões e banco".
export function assuntoDe(arquivos) {
  const achados = new Set((arquivos ?? []).flatMap(assuntosDe));
  const nomes = ASSUNTOS.map(([nome]) => nome).filter((n) => achados.has(n));
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0] ?? OUTRO;
}
