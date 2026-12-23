// Quem trabalha em cada tarefa do Desenvolvedor, como o dono vê: um personagem do projeto e uma cor por papel. Os ids são os de PAPEIS
// (ops/esteira/conversa-do-chat.mjs). Segurança é o segundo olhar do Reviewer: mesma coluna, mesmo personagem, nome próprio.
// As cores estão em time-do-dev.css, pela classe `td-<id>`; o CSP não deixa pôr style no HTML.
import { avatarHtml } from './personagens.mjs';

export const TIME = Object.freeze({
  pm: { nome: 'PM', personagem: 'carreira', coluna: 'pm' },
  designer: { nome: 'Designer', personagem: 'ideias', coluna: 'designer' },
  dev: { nome: 'Dev', personagem: 'trabalho', coluna: 'dev' },
  reviewer: { nome: 'Reviewer', personagem: 'prospeccao', coluna: 'reviewer' },
  seguranca: { nome: 'Segurança', personagem: 'prospeccao', coluna: 'reviewer' },
  qa: { nome: 'QA', personagem: 'vendas', coluna: 'qa' },
});
export const COLUNAS_DO_TIME = Object.freeze(['pm', 'designer', 'dev', 'reviewer', 'qa']);

const doTime = (id) => (Object.hasOwn(TIME, id ?? '') ? TIME[id] : null);
/** A classe da cor do papel. Papel que esta tela não conhece fica sem cor. */
export const classeDoPapel = (id) => (doTime(id) ? `td-${id}` : '');
/** O rosto do papel, decorativo: o nome vai escrito ao lado. Chame ajustarAvatares depois de pôr no HTML. */
export const rostoDoPapel = (id, tamanho = 28) => (doTime(id) ? avatarHtml(TIME[id], tamanho, 'deco') : '');
