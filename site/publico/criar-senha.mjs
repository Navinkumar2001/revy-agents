// A instalação no computador da pessoa nasce sem senha. Quando algo pede uma para confirmar (Age sozinho, Google, Meu perfil), ela é
// criada ali mesmo, e o servidor só aceita logo depois de uma entrada com bilhete (site/servidor/bilhete.mjs).
import { tx } from './idioma.mjs';

// O campo "sua senha" vira o de criar, com outro para repetir. `falta()`: o que ainda não está certo, ou ''.
export function campoDeSenha(campo) {
  const rotulo = campo.previousElementSibling, dizia = rotulo.textContent, rotulo2 = rotulo.cloneNode(), campo2 = campo.cloneNode();
  campo2.id = rotulo2.htmlFor = `${campo.id}-2`; rotulo2.textContent = tx('Repita a senha'); campo2.autocomplete = 'new-password';
  let criando = false;
  return {
    pintar(semSenha) {
      criando = Boolean(semSenha);
      rotulo.textContent = criando ? tx('Crie uma senha') : dizia;
      campo.autocomplete = criando ? 'new-password' : 'current-password';
      campo.placeholder = criando ? tx('10 caracteres ou mais') : '';
      if (criando) campo.after(rotulo2, campo2); else { rotulo2.remove(); campo2.remove(); }
    },
    falta: () => (criando && campo.value !== campo2.value ? tx('As duas senhas não são iguais.') : ''),
    limpar: () => { campo.value = campo2.value = ''; },
  };
}

// Passou da hora: no app ele mesmo entra de novo e o pedido segue. No navegador fica a mensagem do servidor, que diz como.
export async function comEntradaNova(pedido) {
  try { return await pedido(); } catch (e) {
    if (e.codigo !== 'entre-de-novo' || !(await window.revyApp?.entrar?.().catch(() => false))) throw e;
    return pedido();
  }
}
