// Um arquivo com centenas de testes de tela roda um por vez e segura a suíte sozinho. Aqui os casos ficam num módulo e cada
// arquivo de teste pega uma parte deles, para o `node --test` rodar as partes ao mesmo tempo:
//   casos.mjs            const test = testeDaParte(import.meta.url);
//   casos-1.test.mjs     await rodarParte(1, 4, new URL("./casos.mjs", import.meta.url));
import test from "node:test";

const partes = new Map();

export const daParte = (i, parte, total) => i % total === parte - 1;

export async function rodarParte(parte, total, url) {
  if (!(Number.isInteger(parte) && Number.isInteger(total) && parte >= 1 && parte <= total)) throw new Error(`parte ${parte} de ${total} não existe`);
  partes.set(String(url), { parte, total });
  await import(String(url));
}

export function testeDaParte(url) {
  const p = partes.get(String(url));
  if (!p) throw new Error("rode pelos arquivos .test.mjs, que dizem qual é a parte");
  let i = 0;
  // before e after valem para cada parte: é nelas que o navegador abre e fecha.
  return Object.assign((...args) => (daParte(i++, p.parte, p.total) ? test(...args) : undefined), { before: test.before, after: test.after });
}
