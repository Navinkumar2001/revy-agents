// O passo a passo de uma resposta para a tela Monitor, tirado do arquivo de passos da conversa (ops/agente/passos.mjs). Só sai o nome
// da lista fechada, quando começou, quanto durou e se deu certo: pedido, saída, texto e pensamento ficam no servidor.
import { lerTurnos } from "../agente/passos.mjs";
import { mascarar } from "../comum/mascara.mjs";
import { fraseDoPasso } from "../../site/publico/cartao.mjs";
import { fimDaSaida, juntar, novoPassos } from "../../site/publico/passos.mjs";

// O registro da resposta e o `inicio` do arquivo são gravados em horas um pouco diferentes.
const FOLGA_MS = 5000;
const BYTES_DO_ERRO = 290; // com o "…" do corte, até 300 caracteres

function doArquivo(estado, { sessao, quando, duracao }) {
  const de = Date.parse(quando), ate = de + (duracao ?? 0);
  const perto = lerTurnos(estado, sessao, { limite: Infinity, abertos: true })
    .filter((t) => t.desde <= ate + FOLGA_MS && (t.fim ?? t.eventos.at(-1).t) >= de - FOLGA_MS);
  return perto.sort((a, b) => Math.abs(a.desde - de) - Math.abs(b.desde - de))[0] ?? null;
}

// O rótulo pode levar o nome de um agente ou de uma skill: aqui vale o nome genérico da lista.
const nomeDo = (rotulo) => (/^(Perguntei|Não consegui perguntar) ao /.test(rotulo) ? "Perguntando a um agente" : rotulo.startsWith("Usando a skill ") ? "Seguindo um procedimento" : fraseDoPasso(rotulo));

/** `turno`: { sessao, quando, duracao, resultado } (umTurno, em leitura.mjs). `comErro`: a conversa é de quem pergunta, e o passo que
 * falhou leva o fim da saída, mascarado. null: o arquivo não tem mais essa resposta. */
export function passosDoTurno(estado, turno, { comErro = false } = {}) {
  const t = doArquivo(estado, turno);
  if (!t) return null;
  const { passos, modelos } = juntar(novoPassos(), t.eventos);
  const fim = t.fim ?? Math.max(t.desde + (turno.duracao ?? 0), t.eventos.at(-1).t), fechou = new Map(t.eventos.filter((e) => e.tipo === "passo" && e.fase === "fim").map((e) => [e.id, e.t]));
  // O que ficou aberto durou até o fim da resposta, e só é erro se ela falhou.
  const item = (nome, tipo, { desde = t.desde, ms }, aberto, ok) => ({ nome, tipo, desde: Math.max(0, desde - t.desde), ms: Math.max(0, aberto ? fim - desde : ms ?? 0), ok: aberto ? turno.resultado !== "falhou" : ok });
  return [
    ...(modelos ?? []).map((m) => item("Pensando", "modelo", m, m.ms === undefined, true)),
    ...passos.filter((p) => typeof p.rotulo === "string" && !p.divisor).map((p) => {
      const ok = p.ok !== false || Boolean(p.sim); // barrada à espera do sim não é falha
      const passo = item(nomeDo(p.rotulo), "ferramenta", { desde: p.desde, ms: p.ms ?? (fechou.get(p.id) ?? 0) - (p.desde ?? 0) }, p.ok === undefined, ok);
      const erro = comErro && !ok && p.saida ? fimDaSaida(mascarar(p.saida), { bytes: BYTES_DO_ERRO }) : "";
      return erro ? { ...passo, erro } : passo;
    }),
  ].sort((a, b) => a.desde - b.desde);
}
