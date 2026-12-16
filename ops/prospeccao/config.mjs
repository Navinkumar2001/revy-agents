// Config do agente de Prospecção: modelo, busca, fila, ritmo, cobrança, prazos e o ensaio. Tudo tem padrão; o dono
// só muda o que quer, e o bloco gravado é sempre completo (mescla por cima do padrão).
import { erro, ID_CONTA } from "../comum/util.mjs";
export { pastaDaProspeccao } from "../comum/cliente.mjs";
import { CLAUDE_CODE, ehClaudeCode } from "../agente/modelo.mjs";

const congelar = (o) => { for (const v of Object.values(o)) if (v !== null && typeof v === "object") congelar(v); return Object.freeze(o); };

// Conta do Claude das rodadas quando o bloco escolhe o Claude e não diz qual (escolha do Gustavo, 16 dez 2026). Precisa existir
// em config/contas-claude.json (lerContas): o Salvar recusa e o executor falha a rodada se não existir.
export const CONTA_DA_PROSPECCAO = "pessoal1";

export const PROSPECCAO_PADRAO = congelar({
  modelo: "claude-code-deepseek", esforco: null, conta: null,
  busca: { profundidade: 10 },
  fila: { notaMin: 4, avaliacoesMin: 15, exigeCelular: true },
  ritmo: {
    // `resposta`: segundos de espera antes de responder a quem escreveu (sorteada entre min e max, contada da mensagem dela).
    whatsapp: { primeiroDia: 20, diario: 30, intervalo: { min: 3, max: 8 }, resposta: { min: 20, max: 45 } },
    instagram: { primeiroDia: 10, diario: 15, intervalo: { min: 8, max: 15 }, resposta: { min: 20, max: 45 } },
    // `horario` vale para os envios frios; `horarioRespostas`, para resposta e segunda (fora dele a resposta espera a abertura).
    horario: { inicio: 9, fim: 18, dias: [1, 2, 3, 4, 5] },
    horarioRespostas: { inicio: 8, fim: 22, dias: [0, 1, 2, 3, 4, 5, 6] },
  },
  cobranca: { escada: [997, 847, 767, 693], mensalidade: 69, entradaPct: 50 },
  dias: { lembrete: 1, apagarPrevia: 30 },
  ensaio: { abertura: true, lembrete: true, "follow-up": true, segunda: true, previa: true, resposta: true, pix: true },
  respostasLigadas: true,
});

const objeto = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const inteiro = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

// Mescla `v` por cima de `base`: chave fora de `base` é recusada; `quando(chave, valor)` valida cada folha.
function mesclar(v, base, rotulo, folha) {
  if (v === undefined) return structuredClone(base);
  if (!objeto(v)) throw erro(400, `${rotulo} deve ser um objeto.`);
  const saida = structuredClone(base);
  for (const [k, x] of Object.entries(v)) {
    if (!Object.hasOwn(base, k)) throw erro(400, `${rotulo}: chave desconhecida: ${k}.`);
    saida[k] = folha[k] ? folha[k](x, saida[k]) : x;
  }
  return saida;
}
const faixa = (rotulo, min, max) => (x) => { if (!inteiro(x, min, max)) throw erro(400, `${rotulo} deve ser um inteiro de ${min} a ${max}.`); return x; };
const flag = (rotulo) => (x) => { if (typeof x !== "boolean") throw erro(400, `${rotulo} deve ser ligado ou desligado.`); return x; };
const numero = (rotulo, min, max) => (x) => { if (typeof x !== "number" || !Number.isFinite(x) || x < min || x > max) throw erro(400, `${rotulo} deve ser um número de ${min} a ${max}.`); return x; };

function validarCanal(rotulo) {
  return (v, base) => {
    return mesclar(v, base, `O ritmo do ${rotulo}`, {
      primeiroDia: faixa(`O teto do primeiro dia (${rotulo})`, 1, 200), diario: faixa(`O teto diário (${rotulo})`, 1, 200),
      intervalo: (i, b) => {
        const m = mesclar(i, b, `O intervalo (${rotulo})`, { min: faixa(`O intervalo mínimo (${rotulo})`, 1, 120), max: faixa(`O intervalo máximo (${rotulo})`, 1, 120) });
        if (m.min > m.max) throw erro(400, `O intervalo (${rotulo}) tem o mínimo maior que o máximo.`);
        return m;
      },
      resposta: (i, b) => {
        const m = mesclar(i, b, `A espera antes de responder (${rotulo})`, { min: faixa(`A espera mínima antes de responder (${rotulo})`, 0, 300), max: faixa(`A espera máxima antes de responder (${rotulo})`, 0, 300) });
        if (m.min > m.max) throw erro(400, `A espera antes de responder (${rotulo}) tem o mínimo maior que o máximo.`);
        return m;
      },
    });
  };
}

function validarHorario(v, base, nome = "horário") {
  const h = mesclar(v, base, `O ${nome}`, { inicio: faixa(`O início do ${nome}`, 0, 24), fim: faixa(`O fim do ${nome}`, 0, 24),
    dias: (d) => {
      if (!Array.isArray(d) || d.length === 0 || !d.every((x) => inteiro(x, 0, 6))) throw erro(400, `Os dias do ${nome} devem ser uma lista não vazia de 0 (domingo) a 6.`);
      return [...new Set(d)].sort((a, b) => a - b);
    } });
  if (h.inicio >= h.fim) throw erro(400, `O ${nome} deve começar antes de terminar.`);
  return h;
}

function validarEscada(e) {
  if (!Array.isArray(e) || e.length < 1 || e.length > 8 || !e.every((n) => Number.isInteger(n) && n > 0)) throw erro(400, "A escada de preço deve ter de 1 a 8 valores inteiros positivos.");
  for (let i = 1; i < e.length; i++) if (e[i] >= e[i - 1]) throw erro(400, "A escada de preço deve ser decrescente.");
  return [...e];
}

export function validarProspeccao(v) {
  return mesclar(v, PROSPECCAO_PADRAO, "A prospecção", {
    modelo: (m) => { if (typeof m !== "string" || !ehClaudeCode(m)) throw erro(400, "O modelo da prospecção deve ser DeepSeek, Ember ou Claude."); return m; },
    esforco: (e) => { if (e !== null && !CLAUDE_CODE.esforcos.includes(e)) throw erro(400, "O esforço da prospecção deve ser um do Claude Code."); return e; },
    conta: (c) => { if (c !== null && !(typeof c === "string" && ID_CONTA.test(c))) throw erro(400, "A conta da prospecção é inválida."); return c; },
    busca: (b, base) => mesclar(b, base, "A busca", { profundidade: faixa("A profundidade da busca", 1, 20) }),
    fila: (f, base) => mesclar(f, base, "A fila", { notaMin: numero("A nota mínima", 0, 5), avaliacoesMin: faixa("As avaliações mínimas", 0, 10000), exigeCelular: flag("A exigência de celular") }),
    ritmo: (r, base) => mesclar(r, base, "O ritmo", { whatsapp: validarCanal("WhatsApp"), instagram: validarCanal("Instagram"), horario: (h, b) => validarHorario(h, b), horarioRespostas: (h, b) => validarHorario(h, b, "horário das respostas") }),
    cobranca: (c, base) => mesclar(c, base, "A cobrança", { escada: validarEscada, mensalidade: faixa("A mensalidade", 0, 100000), entradaPct: faixa("A entrada (%)", 1, 100) }),
    dias: (d, base) => mesclar(d, base, "Os prazos", { lembrete: faixa("O prazo do lembrete", 1, 365), apagarPrevia: faixa("O prazo para apagar a prévia", 1, 365) }),
    ensaio: (e, base) => mesclar(e, base, "O ensaio", Object.fromEntries(Object.keys(base).map((k) => [k, flag(`O ensaio de ${k}`)]))),
    respostasLigadas: flag("As respostas ligadas"),
  });
}
