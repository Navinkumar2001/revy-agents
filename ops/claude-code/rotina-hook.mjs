#!/usr/bin/env node
// Hook PreToolUse do `claude` de uma rotina por evento. A decisão mora em rotina-decisao.mjs; aqui só a casca, que roda
// sempre (sem guarda por caminho: um link para o script não pode fazer o hook sair com 0 sem ler nada).
// Uso: node rotina-hook.mjs --raiz <dir> --entrada <pessoa> --sessao <uuid> --cron <id> --cwd <dir> [--cabeca <dir>] [--repo <slug> --pr <n>]
// No PostToolUseFailure, só acerta o registro de uso: o comando que passou deu erro.
// Fail-closed: negar é sair com 2 e o motivo no stderr.
import { ESPERA_MS, esperarAprovacao } from "./aprovacao-espera.mjs";
import { leitorDoTrabalho } from "../aprovacao/arquivo-do-trabalho.mjs";
import { alvoDe, decidirComando, lerArgumentos, pastaValida } from "./rotina-decisao.mjs";

function principal() {
  const negar = (motivo) => { process.stderr.write(`${motivo}\n`); process.exit(2); };
  process.on("uncaughtException", (e) => negar(`rotina: erro inesperado (${e?.message ?? e}).`));
  process.on("unhandledRejection", (e) => negar(`rotina: erro inesperado (${e?.message ?? e}).`));
  // Limite duro dentro do processo: se o banco ou o disco travar, nega aqui, antes de o Claude Code matar o hook.
  setTimeout(() => negar("rotina: sem resposta a tempo. Não fiz."), ESPERA_MS + 60_000);

  let bruto = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (p) => { bruto += p; });
  process.stdin.on("end", async () => {
    try {
      let e;
      try { e = JSON.parse(bruto); } catch { return negar("rotina: entrada do hook ilegível."); }
      const tool = e?.tool_name;
      if (typeof tool !== "string") return negar("rotina: tool ilegível.");
      const { valores: a, erro } = lerArgumentos(process.argv.slice(2));
      if (erro) return negar(`rotina: ${erro}`);
      const { raiz, entrada, sessao, cron, cwd, cabeca } = a;
      if (!raiz || !entrada || !sessao || !cron || !cwd) return negar("rotina: faltam argumentos do hook.");
      if (!pastaValida(raiz) || !pastaValida(cwd) || (cabeca !== undefined && !pastaValida(cabeca))) return negar("rotina: --raiz, --cwd ou --cabeca inválido.");
      const { alvo, erro: erroAlvo } = alvoDe(a);
      if (erroAlvo) return negar(`rotina: ${erroAlvo}`);
      if (tool !== "Bash") return process.exit(0); // nem é shell: as permissões da sessão cuidam
      const comando = e.tool_input?.command;
      if (typeof comando !== "string" || !comando.trim()) return negar("rotina: comando ilegível.");

      const [{ registroNoBanco }, { bancoPreguicoso }, { lerPessoas }, { lerAgentes, pessoaDaEntrada, agenteDaEntrada }, { autonomiaDe }, { naTabela }, { registrarUso, usoFalhou }, { lerCrons }, { turnoSoLe }] = await Promise.all([
        import("../aprovacao/aprovacao.mjs"), import("../comum/banco.mjs"), import("../pessoas/pessoa.mjs"), import("../agente/agentes.mjs"),
        import("../aprovacao/autonomia.mjs"), import("../aprovacao/autonomia-banco.mjs"), import("../operacao/uso.mjs"), import("../aprovacao/crons.mjs"), import("../agente/delegacao.mjs"),
      ]);
      if (e.hook_event_name === "PostToolUseFailure") { await usoFalhou(raiz, e.tool_use_id); return process.exit(0); }
      const pastas = [cwd, ...(cabeca ? [cabeca] : [])];
      // O registro só abre se precisar pedir: negação e leitura da própria pasta não tocam no banco.
      const banco = bancoPreguicoso({ raiz });
      // `cwd` do JSON: a pasta em que o Claude Code diz que o terminal está agora, de onde sai o caminho relativo. Fora das do trabalho
      // (`deFora`), o agente ligado pergunta tudo.
      const dentro = e.cwd === undefined || (pastaValida(e.cwd) && leitorDoTrabalho({ pastas, cwd, raiz })(e.cwd));
      const doAgente = autonomiaDe({ raiz, banco: naTabela(banco), trabalho: { pastas, cwd: dentro ? e.cwd ?? cwd : cwd, deFora: !dentro } });
      const autonomia = turnoSoLe(raiz, entrada, sessao) ? doAgente.soLendo() : doAgente;
      const aoPassar = ({ toolName, params, passou, conta }) => registrarUso(raiz, { pessoa: pessoaDaEntrada(entrada), agente: agenteDaEntrada(entrada), tipo: "tool", alvo: toolName, modo: "escrita", resultado: "ok", args: params, passou, conta, destino: alvo ? `${alvo.slug}#${alvo.numero}` : null, chamada: e.tool_use_id });
      const esperar = (o) => esperarAprovacao({ registro: registroNoBanco(banco), autonomia, aoPassar, entrada, sessao, pessoas: lerPessoas(raiz), lerAgentes: () => lerAgentes(raiz), lerCrons: () => lerCrons(raiz), raiz, ...o });
      const r = await decidirComando({ comando, alvo, pastas, cwd, sessao, cron, esperar, conferir: (texto) => autonomia.leituraPergunta({ entrada, comando: texto }) });
      if (!r.passa) return negar(r.motivo);
      process.exit(0);
    } catch (erro) { negar(`rotina: erro ao decidir o comando (${erro?.message ?? erro}).`); }
  });
}

principal();
