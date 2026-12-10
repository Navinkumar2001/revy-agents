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
