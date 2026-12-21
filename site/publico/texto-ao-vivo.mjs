// O texto que o agente ainda está escrevendo (evento `parcial`, ops/agente/passos.mjs), como a tela o mostra. Vale para todo
// agente e modelo: o Claude Code e o gateway mandam o mesmo evento. A ideia é a resposta final entrar no lugar dele sem pular:
// o que a final tira do texto não aparece ao vivo, e a manchete segue a mesma regra da final.
import { manchete } from './chat-forma.mjs';

// Blocos que viram cartão na resposta final (blocos.mjs): ao vivo saem inteiros, e o que ainda está sendo escrito some do
// começo dele até o fim do texto.
const BLOCO_PRONTO = /```(?:opcoes|rotina)[ \t]*\n[\s\S]*?\n?```/g;
const BLOCO_ABERTO = /```(?:opcoes|rotina)\b[\s\S]*$/;
// A última linha "Commit: ..." do Claude Code é o resumo do commit e a resposta final a tira (ops/claude-code/commit.mjs). Ao vivo
// sai também a linha que ainda está chegando e pode virar ela ("C", "Com", "Commit").
const COMMIT = /^(?:C(?:o(?:m(?:m(?:i(?:t(?::.*)?)?)?)?)?)?)$/;

export function textoAoVivo(texto) {
  let t = String(texto ?? '').replace(/\r\n/g, '\n').replace(BLOCO_PRONTO, '').replace(BLOCO_ABERTO, '');
  const linhas = t.replace(/\s+$/, '').split('\n');
  if (linhas.length > 1 && COMMIT.test(linhas.at(-1).trim())) linhas.pop();
  t = linhas.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
  return t;
}

// Fala curta (até 160 caracteres, uma linha) vai num balão menor e sem manchete, como a resposta final (montarFala).
export const falaCurta = (texto) => texto.trim().length <= 160 && !texto.trim().includes('\n');

// { texto: o que desenhar, curta } para o balão ao vivo.
export function paraDesenhar(parcial) {
  const t = textoAoVivo(parcial), curta = falaCurta(t);
  return { texto: curta ? t : manchete(t), curta };
}
