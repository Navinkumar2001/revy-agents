// Conexões do Claude Code (vão em --mcp-config): as mesmas que a entrada recebe no OpenClaw, pela regra única
// (conexoesDaEntrada), a Revy inclusive. O ambiente do Claude Code é filtrado (ambiente.mjs), então as variáveis da
// integração e as do adaptador vão com o VALOR, não como ${VAR}. Leitura que falha (registro ausente ou ilegível): nenhuma
// conexão. Os nomes dos servidores de conta (`composio` e cada login direto) são os de `servidores`; `permissoes.mjs`
// os recebe em `conexoes` e a Task 1.5 liga o hook de aprovação em `mcp__<nome>__*` para todos eles.
// `busca` (o chat): a Composio vai no modo busca (composio-busca.mjs), com duas tools no lugar de uma por ação dos apps.
import { join } from "node:path";
import { raizDoMotor } from "../comum/raizes.mjs";
import { REVY } from "../agente/agentes.mjs";
import { variaveisDe } from "../agente/config.mjs";
import { lerIntegracoesAtivas } from "../conexoes/integracoes.mjs";
import { conexoesDaEntrada, lerConexoes } from "../conexoes/conexoes-da-entrada.mjs";
import { donoDe } from "../pessoas/pessoa.mjs";
import { donoDoWhatsapp, pessoasComConta } from "../conexoes/whatsapp-pessoal/comum.mjs";

// Nomes dos servidores fixos da sessão: uma conexão direta com o mesmo nome nunca os substitui.
const RESERVADOS = new Set(["composio", "navegador", "prospeccao", "memoria", "whatsapp", "pesquisa"]);
const NADA = () => ({ servidores: {}, navegador: false });

export function mcpDaEntrada({ raiz, pessoa, agente = REVY, env = process.env, motor = raizDoMotor(), node = process.execPath, busca = false }) {
  try {
    const c = lerConexoes(raiz);
    const r = conexoesDaEntrada({ ...c, p: pessoa, a: agente });
    const servidores = {};
    const externas = lerIntegracoesAtivas(raiz);
    const integracao = Object.values(externas).find((i) => i.modo === "leitura");
    if (integracao && (r.composio.length || r.composioAoVivo)) {
      const variaveis = Object.fromEntries(Object.keys(variaveisDe(integracao)).filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
      const dono = c.pessoas[pessoa]?.dono === true ? pessoa : donoDe(c.pessoas);
      if (dono) servidores.composio = { command: node, args: [join(motor, "ops", "conexoes", "composio-mcp.mjs")], env: { BRAIN_RAIZ: raiz, BRAIN_PESSOA: dono, BRAIN_AGENTE: agente, BRAIN_FALANTE: pessoa, ...(busca ? { BRAIN_COMPOSIO_BUSCA: "1" } : {}), ...variaveis } };
    }
    for (const nome of r.diretas) {
      if (RESERVADOS.has(nome) || !/^[a-z0-9_-]+$/i.test(nome)) continue;
      servidores[nome] = { command: node, args: [join(motor, "ops", "conexoes", "mcp-conexao.mjs")], env: { BRAIN_RAIZ: raiz, CONEXAO: nome } };
    }
    // WhatsApp pessoal: a pessoa vai fixada aqui; o servidor só enxerga as conversas dela.
    if (r.whatsapp && donoDoWhatsapp(c.pessoas, pessoa) && pessoasComConta(raiz).includes(pessoa)) servidores.whatsapp = { command: node, args: [join(motor, "ops", "conexoes", "whatsapp-pessoal", "mcp.mjs")], env: { BRAIN_RAIZ: raiz, BRAIN_PESSOA: pessoa } };
    return { servidores, navegador: r.navegador };
  } catch (e) {
    console.error(`conexões do Claude Code: leitura falhou (${e?.code ?? e?.name ?? "erro"}); sessão sem conexões`);
    return NADA();
  }
}
