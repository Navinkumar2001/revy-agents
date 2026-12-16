// A conexão do agente de Prospecção com o celular (QR, estado, desligar). Quem chama (prospeccao.mjs) já conferiu que é o dono e
// que o agente é de prospecção. O serviço (ops/prospeccao/servico.mjs) só roda com alguém conectado: conectar sobe o serviço e
// espera ele atender. O QR sai só por `qr()`: o estado nunca o leva. Nada aqui lê conversa.
import { erro } from "../../ops/comum/util.mjs";
import { servicoVivo } from "../../ops/prospeccao/manter.mjs";
import { SERVICO, apagarSessao, chamarServico, gravarSituacao, lerServico, lerSituacoes, pastaDoServico } from "../../ops/prospeccao/servico-comum.mjs";
import { subir as subirServico } from "../../ops/operacao/servico.mjs";

const CONECTAR_POR_MINUTO = 4;

export function criarConexaoProspeccao({ raiz, pasta = pastaDoServico(raiz), subir = () => subirServico(SERVICO, { raiz }), chamar = chamarServico, vivo = servicoVivo, paraSvg = null, agora = Date.now, dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)), esperaMs = 20_000 }) {
  const tentativas = new Map();
  const noAr = () => vivo(pasta) && Boolean(lerServico(pasta));

  // Liga o serviço e espera ele atender. 503 com frase fixa se não subir.
  async function servico() {
    if (noAr()) return;
    if (!subir()) throw erro(503, "Não consegui ligar o serviço da prospecção. Confira os serviços do brain e tente de novo.");
    for (let t = 0; t < esperaMs; t += 500) {
      await dormir(500);
      if (lerServico(pasta)) { try { await chamar(pasta, "/estado", { agente: "" }, { prazoMs: 2000 }); return; } catch (e) { if (e.status === 403 || e.status === 400) return; } }
    }
    throw erro(503, "O serviço da prospecção não respondeu. Tente de novo em um minuto.");
  }

  async function doServico(agente) {
    if (!noAr()) return null;
    try { return await chamar(pasta, "/estado", { agente }, { prazoMs: 3000 }); } catch { return null; }
  }

  return {
    /** `{ estado, final }`; serviço parado = `parada`. O `final` (4 dígitos) cai na situação gravada quando o serviço não responde. */
    async estado(agente) {
      const s = await doServico(agente);
      if (s) return { estado: s.estado, final: s.final ?? null };
      return { estado: "parada", final: lerSituacoes(pasta)[agente]?.final ?? null };
    },
    /** O QR de pareamento como SVG, ou null. */
    async qr(agente) {
      const s = await doServico(agente);
      return s?.qr && paraSvg ? paraSvg(s.qr) : null;
    },
    async conectar(agente) {
      const recentes = (tentativas.get(agente) ?? []).filter((t) => agora() - t < 60_000);
      if (recentes.length >= CONECTAR_POR_MINUTO) throw erro(429, "Muitas tentativas. Espere um minuto.");
      tentativas.set(agente, [...recentes, agora()]);
      await servico();
      const r = await chamar(pasta, "/conectar", { agente }, { prazoMs: 30_000 });
      return { estado: r.estado, final: r.final ?? null };
    },
    async desconectar(agente) {
      let celular = true;
      if (noAr()) { try { await chamar(pasta, "/desconectar", { agente }, { prazoMs: 30_000 }); } catch { celular = false; } }
      // Sem o serviço (ou se ele falhou), a sessão sai daqui mesmo; o aparelho pode seguir na lista do celular até a pessoa tirar.
      apagarSessao(raiz, agente);
      gravarSituacao(pasta, agente, null);
      return { celular };
    },
  };
}
