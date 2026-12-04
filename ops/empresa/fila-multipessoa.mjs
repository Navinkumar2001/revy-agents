// Fila de quem aprova (menu Propostas, cartão legível, pop-up): só com o módulo fila e mais de uma pessoa; lido a cada chamada porque o painel não reinicia no deploy.
import { moduloLigado } from "../comum/cliente.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";

export function filaMultipessoa(raiz) {
  try {
    return moduloLigado("fila", raiz) && Object.keys(lerPessoas(raiz)).length >= 2;
  } catch {
    return false;
  }
}
