// Peça folha do domínio pessoas: constantes e funções puras que pessoa, config e projetos
// compartilham. Sem imports, para não fechar ciclo entre eles.

// Perfil reservado da reflexão noturna; nenhuma pessoa pode ter esse nome.
export const PERFIL_REFLEXAO = "reflexao";
// Autor das propostas da coleta de fatos das fontes; nenhuma pessoa pode ter esse nome.
export const PESSOA_COLETA = "coleta";

// Variável do .env com o token do timesheet da pessoa: joao-pedro -> TS_TOKEN_JOAO_PEDRO.
export function variavelDoToken(pessoa) {
  return "TS_TOKEN_" + pessoa.toUpperCase().replaceAll("-", "_");
}

// Perfil (slug) de uma pessoa a partir do nome: sem acento, minúsculas, `-` no lugar do resto, começa por letra,
// até 30 caracteres. O painel cria pessoa com ele e o instalador local tira dele o slug do dono (R3).
export const slugDaPessoa = (nome) => String(nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/^[0-9-]+/, "").slice(0, 30).replace(/-+$/, "");
