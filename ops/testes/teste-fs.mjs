const ERROS_DE_LINK_SEM_PERMISSAO = new Set(["EPERM", "EACCES", "ENOTSUP"]);

export function linkOuPular(t, criar) {
  try {
    criar();
    return true;
  } catch (erro) {
    if (!ERROS_DE_LINK_SEM_PERMISSAO.has(erro?.code)) throw erro;
    t.skip("sem permissão para criar link nesta máquina");
    return false;
  }
}

export async function linkAsyncOuPular(t, criar) {
  try {
    await criar();
    return true;
  } catch (erro) {
    if (!ERROS_DE_LINK_SEM_PERMISSAO.has(erro?.code)) throw erro;
    t.skip("sem permissão para criar link nesta máquina");
    return false;
  }
}
