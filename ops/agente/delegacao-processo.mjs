// Processo à parte da delegação: node ops/agente/delegacao-processo.mjs <arquivo do pedido>
// Roda o agente na entrada dele, grava a resposta e entrega no canal se a tool já desistiu de esperar.
import { dirname, resolve } from "node:path";
import { rodarDelegacao } from "./delegacao.mjs";

const arquivo = process.argv[2];
if (!arquivo) { console.error("uso: delegacao-processo.mjs <arquivo do pedido>"); process.exit(2); }
// <raiz>/privado/<pessoa>/agentes/<agente>/delegacoes/<id>.pedido.json
const raiz = process.env.BRAIN_WORKSPACE ? resolve(process.env.BRAIN_WORKSPACE) : dirname(dirname(dirname(dirname(dirname(dirname(resolve(arquivo)))))));
try {
  await rodarDelegacao(resolve(arquivo), { raiz });
} catch (err) {
  console.error(err?.message ?? err);
  process.exit(1);
}
