// A consulta das rotinas por evento na rodada rápida do timer (a cada minuto): cada rotina com gatilho é lida
// a cada CONSULTA_MS e o que chegou de novo entra na fila. A primeira leitura só marca "o que já existia".
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { moduloLigado } from "../comum/cliente.mjs";
import { bancoPreguicoso } from "../comum/banco.mjs";
import { arquivoCronsLog } from "../comum/caminhos.mjs";
import { lerCrons, rotinaLigada } from "../aprovacao/crons.mjs";
import { registrarAviso } from "../operacao/avisos.mjs";
import { CONSULTA_MS, FALHAS_PARA_AVISO, MAX_NOVOS_POR_LEITURA } from "./constantes.mjs";
import { ehDeEvento, validarGatilho } from "./evento.mjs";
import { filaNoBanco } from "./fila.mjs";
import { lerFonte } from "./fontes.mjs";
import { criarGitHub } from "./github.mjs";

const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const curta = (err) => String(err?.message ?? err).replace(/\s+/g, " ").trim().slice(0, 120);

// `ler(cron) → Item[]`; `aoBase(cron, n)` roda quando a leitura da base achou n > 0 itens (a pergunta "tem N esperando").
export async function consultarFontes({ raiz, agora = Date.now(), fila, ler, enviar, aoBase }) {
  const consultadas = [], falhas = [];
  let novos = 0;
  if (!moduloLigado("rotinasEvento", raiz)) return { consultadas, novos, falhas };
  const log = (linha) => { mkdirSync(dirname(arquivoCronsLog(raiz)), { recursive: true }); appendFileSync(arquivoCronsLog(raiz), JSON.stringify({ quando: new Date(agora).toISOString(), ...linha }) + "\n"); };

  for (const cron of lerCrons(raiz).filter(ehDeEvento)) {
    if (!rotinaLigada(cron)) {
      // Desligada não é consultada: ao religar, a base se refaz e o que chegou nesse tempo não vira "novo" (A30).
      const f = await fila.fonte(cron.id);
      if (f?.baseFeita) await fila.gravarFonte(cron.id, { baseFeita: false, falhas: 0, avisada: false });
      continue;
    }
    try {
      validarGatilho(cron.gatilho);
    } catch {
      log({ id: cron.id, pessoa: cron.pessoa, erro: "gatilho inválido" });
      continue;
    }
    const fonte = (await fila.fonte(cron.id)) ?? { consultada: null, falhas: 0, avisada: false, baseFeita: false };
    if (fonte.consultada !== null && agora - fonte.consultada < CONSULTA_MS) continue;
    // Gravado antes de ler: uma leitura lenta ou quebrada não se repete na rodada seguinte.
    await fila.gravarFonte(cron.id, { consultada: agora });
    consultadas.push(cron.id);
    let itens;
    try {
      itens = await ler(cron);
    } catch (err) {
      const n = fonte.falhas + 1;
      log({ id: cron.id, pessoa: cron.pessoa, erro: "leitura da fonte falhou" });
      falhas.push({ id: cron.id, causa: curta(err) });
      let avisada = fonte.avisada;
      if (n >= FALHAS_PARA_AVISO && !avisada) {
        avisada = true;
        const desde = hora(agora - (n - 1) * CONSULTA_MS);
        const texto = `A rotina "${cron.nome ?? cron.id}" não consegue ler a fonte desde ${desde}: ${curta(err)}. Tento de novo a cada 5 min.`;
        if (enviar) await enviar("dono", texto).catch(() => {});
        else log({ id: cron.id, pessoa: cron.pessoa, erro: "sem canal de entrega" });
        registrarAviso(raiz, { tipo: "alerta", titulo: `Rotina ${cron.nome ?? cron.id}: fonte sem leitura`, texto, agora });
      }
      await fila.gravarFonte(cron.id, { falhas: n, avisada });
      continue;
    }
    if (!fonte.baseFeita) {
      const entraram = await fila.registrar(cron.id, itens, { estado: "antes", agora });
      await fila.gravarFonte(cron.id, { falhas: 0, avisada: false, baseFeita: true });
      if (entraram.length && aoBase) await aoBase(cron, entraram.length);
    } else {
      const entraram = await fila.registrar(cron.id, itens, { estado: "fila", agora, limite: MAX_NOVOS_POR_LEITURA });
      novos += entraram.length;
      await fila.gravarFonte(cron.id, { falhas: 0, avisada: false });
    }
  }
  return { consultadas, novos, falhas };
}

// O passo do timer. A 1.5 e a 1.6 acrescentam etapas aqui dentro; passam a usar `perguntar` e `rotinas` (A1).
export function rotinasEventoDoTimer(raiz, { enviar, perguntar: _perguntar, rotinas: _rotinas, abrirBanco = bancoPreguicoso({ raiz }), github = criarGitHub() } = {}) {
  const fila = filaNoBanco(abrirBanco);
  return async (agora) => {
    const ler = (cron) => lerFonte({ raiz, pessoa: cron.pessoa, gatilho: cron.gatilho, github });
    return { consulta: await consultarFontes({ raiz, agora, fila, ler, enviar }) };
  };
}
