#!/usr/bin/env node
// Quem vigia o gateway e o timer, de fora dos dois. Roda pelo agendador do sistema
// (Scheduled Task, systemd ou launchd), nunca pelo timer: se o timer morrer, é
// este arquivo que percebe. Não chama modelo e não lê conversa.
//
// Confere:
//   - o gateway responde em /readyz e nada está na lista `failing` (canal de mensagens caído aparece ali);
//   - o timer passou pelos crons há menos de --timer-max-min minutos (padrão 20), e a rodada lenta há menos de 45;
//   - com BACKUP_DESTINO no ambiente, o último backup (ops/operacao/backup.mjs) tem menos de 36 horas;
//   - com BRAIN_DB_URL (ambiente ou .env), o banco do brain responde.
// Um problema só vira alerta na segunda rodada seguida: o gateway fica "não pronto"
// por alguns segundos ao subir. Enquanto durar, um aviso por dia; quando some, um de "voltou".
//
// Uso:
//   node --env-file=.env ops/operacao/vigia.mjs           uma conferência; sai com 2 se há problema
//   node --env-file=.env ops/operacao/vigia.mjs resumo    manda o resumo do dia, com ou sem problema
//   opções: --raiz <dir>  --url <http://127.0.0.1:18789>  --timer-max-min <n>
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { alertar } from "./alerta.mjs";
import { configDoBackup, ultimoBackup } from "./backup.mjs";
import { abrir, saude, urlDoBanco } from "../comum/banco.mjs";
import { pastaDeEstado, ultimaLenta, ultimaRodada } from "../aprovacao/crons.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { diaDe, lerErros } from "../comum/erros.mjs";
import { medirProvedores, problemasDoProvedor } from "../agente/provedor.mjs";
import { arquivoCronsLog } from "../comum/caminhos.mjs";

const URL_PADRAO = "http://127.0.0.1:18789";
const TIMER_MAX_PADRAO_MS = 20 * 60 * 1000;
const LENTA_MAX_MS = 45 * 60 * 1000;
const SEGUIDAS_PARA_ALERTAR = 2;
// O backup é noturno: 36 h dá meio dia de folga antes de acusar a noite perdida.
const BACKUP_MAX_MS = 36 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const FUSO = "America/Sao_Paulo";
const hora = (ms) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

// Devolve os problemas de agora, cada um com chave estável e detalhe em texto fixo.
// true/false com o banco configurado; null sem BRAIN_DB_URL (quem aponta a falta é o diagnóstico).
async function bancoResponde(raiz, ambiente) {
  const endereco = urlDoBanco({ raiz, env: ambiente });
  if (!endereco) return null;
  const banco = abrir(endereco);
  try { return await saude(banco); } finally { await banco.fechar().catch(() => {}); }
}

export async function verificar({ raiz, agora = Date.now(), buscar = fetch, url = URL_PADRAO, timerMaxMs = TIMER_MAX_PADRAO_MS, ambiente = process.env, saudeDoBanco = () => bancoResponde(raiz, ambiente) }) {
  const problemas = [];
  if ((await saudeDoBanco().catch(() => false)) === false) problemas.push({ chave: "banco", detalhe: "banco fora do ar" });
  try {
    const res = await buscar(`${url}/readyz`, { signal: AbortSignal.timeout(5000) });
    const corpo = await res.json();
    if (corpo.ready !== true) {
      // Só nomes simples saem daqui: o resto da resposta não vai para o alerta.
      const nomes = (Array.isArray(corpo.failing) ? corpo.failing : []).filter((n) => typeof n === "string" && /^[a-z0-9_-]{1,40}$/i.test(n));
      for (const n of nomes) problemas.push({ chave: `gateway:${n}`, detalhe: `gateway de pé, mas "${n}" está falhando` });
      if (!nomes.length) problemas.push({ chave: "gateway:nao-pronto", detalhe: "gateway de pé, mas não está pronto" });
    }
  } catch {
    problemas.push({ chave: "gateway", detalhe: "gateway não respondeu em /readyz" });
  }
  const batida = ultimaRodada(raiz);
  if (batida === null) problemas.push({ chave: "timer", detalhe: "timer nunca rodou nesta pasta" });
  else if (agora - batida > timerMaxMs) problemas.push({ chave: "timer", detalhe: `timer parado: última rodada em ${hora(batida)}` });
  // A rodada lenta (git, busca, permissões) roda a cada 15 minutos; sem marca, ainda não foi separada.
  const lenta = ultimaLenta(raiz);
  if (lenta !== null && agora - lenta > LENTA_MAX_MS) problemas.push({ chave: "timer-lento", detalhe: `rodada lenta do timer parada: última em ${hora(lenta)}` });
  // Sem BACKUP_DESTINO o backup não foi pedido: quem aponta a falta é o diagnóstico, não o vigia.
  const backup = configDoBackup(ambiente);
  if (backup) {
    try {
      const ultimo = ultimoBackup(backup.destino, backup.perfil);
      if (ultimo === null) problemas.push({ chave: "backup", detalhe: "backup: nenhum arquivo na pasta de destino" });
      else if (agora - ultimo > BACKUP_MAX_MS) problemas.push({ chave: "backup", detalhe: `backup atrasado: último em ${hora(ultimo)}` });
    } catch {
      // Disco externo desligado ou pasta de nuvem desmontada. O caminho não vai para o alerta.
      problemas.push({ chave: "backup", detalhe: "backup: a pasta de destino não abre" });
    }
  }
  // Provedor do modelo (chave recusada, saldo zerado ou abaixo do piso): só lê o que
  // ops/agente/provedor.mjs mediu por último. Quem mede é a rodada, no fim deste arquivo.
  problemas.push(...problemasDoProvedor(raiz));
  return problemas;
}

const arquivoDeEstado = (raiz) => join(pastaDeEstado(raiz), "brain-vigia-estado.json");

function lerEstado(raiz) {
  try {
    const arquivo = arquivoDeEstado(raiz);
    if (existsSync(arquivo)) {
      const e = JSON.parse(readFileSync(arquivo, "utf8"));
      return { seguidas: e.seguidas ?? {}, abertos: e.abertos ?? {} };
    }
  } catch {
    // truncado: recomeça a contagem
  }
  return { seguidas: {}, abertos: {} };
}

// Uma conferência com memória entre rodadas. `opcoes` vai para verificar() e para alertar().
export async function rodadaDoVigia({ raiz, agora = Date.now(), enviar, ambiente, ...opcoes }) {
  const problemas = await verificar({ raiz, agora, ambiente, ...opcoes });
  const estado = lerEstado(raiz);
  const emails = [];
  const seguidas = {};
  for (const p of problemas) {
    seguidas[p.chave] = (estado.seguidas[p.chave] ?? 0) + 1;
    if (seguidas[p.chave] < SEGUIDAS_PARA_ALERTAR) continue;
    estado.abertos[p.chave] ??= new Date(agora).toISOString();
    const r = await alertar(raiz, { chave: `vigia:${p.chave}`, assunto: p.detalhe, linhas: [p.detalhe, `Desde ${hora(Date.parse(estado.abertos[p.chave]))}.`, "Um aviso por dia enquanto durar."], agora, enviar, ambiente });
    emails.push({ chave: p.chave, resultado: r });
  }
  for (const chave of Object.keys(estado.abertos)) {
    if (problemas.some((p) => p.chave === chave)) continue;
    const desde = estado.abertos[chave];
    const r = await alertar(raiz, { chave: `vigia:${chave}:voltou:${desde}`, assunto: `voltou: ${chave}`, linhas: [`${chave} voltou ao normal.`, `Estava com problema desde ${hora(Date.parse(desde))}.`], agora, enviar, ambiente });
    emails.push({ chave, resultado: r, voltou: true });
    // Se o alerta falhou, o aviso de volta fica para a rodada seguinte.
    if (r !== "falhou") delete estado.abertos[chave];
  }
  gravarAtomico(arquivoDeEstado(raiz), JSON.stringify({ seguidas, abertos: estado.abertos }));
  return { problemas, emails };
}

function linhasDoLog(raiz, desde) {
  try {
    return readFileSync(arquivoCronsLog(raiz), "utf8").split("\n").flatMap((l) => {
      try {
        const e = JSON.parse(l);
        return Date.parse(e.quando) >= desde ? [e] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

// Só contagens: nenhum pedido, resposta, destinatário ou frase de erro entra no resumo.
export function montarResumo({ raiz, agora = Date.now(), problemas }) {
  const desde = agora - DIA_MS;
  const batida = ultimaRodada(raiz);
  const crons = linhasDoLog(raiz, desde).filter((e) => e.id);
  const meses = [...new Set([desde, agora].map((ms) => diaDe(ms).slice(0, 7)))];
  const erros = meses.flatMap((mes) => lerErros(raiz, { mes })).filter((e) => Date.parse(e.quando) >= desde);
  const porOrigem = {};
  for (const e of erros) porOrigem[e.origem] = (porOrigem[e.origem] ?? 0) + 1;
  return [
    problemas.length ? `PROBLEMAS AGORA: ${problemas.length}` : "Tudo de pé.",
    ...problemas.map((p) => `- ${p.detalhe}`),
    `Timer: ${batida === null ? "nunca rodou" : `última rodada em ${hora(batida)}`}.`,
    `Crons em 24 h: ${crons.filter((e) => e.entregue === true).length} entregues, ${crons.filter((e) => e.entregue === false && !e.erro).length} sem entrega, ${crons.filter((e) => e.erro).length} com erro.`,
    `Erros registrados em 24 h: ${erros.length}${erros.length ? ` (${Object.entries(porOrigem).map(([o, n]) => `${o} ${n}`).join(", ")})` : ""}.`,
    "Detalhe: node ops/comum/erros.mjs listar e node ops/aprovacao/crons.mjs log.",
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (nome) => {
    const i = process.argv.indexOf(nome);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const raiz = resolve(arg("--raiz") ?? resolve(dirname(process.argv[1]), "..", ".."));
  const opcoes = { raiz, url: arg("--url") ?? URL_PADRAO };
  const minutos = Number(arg("--timer-max-min"));
  if (Number.isFinite(minutos) && minutos > 0) opcoes.timerMaxMs = minutos * 60 * 1000;

  if (process.argv[2] === "resumo") {
    const problemas = await verificar(opcoes);
    const linhas = montarResumo({ raiz, problemas });
    const r = await alertar(raiz, { chave: "resumo", assunto: problemas.length ? `resumo do dia: ${problemas.length} problema(s)` : "resumo do dia: tudo de pé", linhas });
    console.log(linhas.join("\n"));
    console.error(`alerta: ${r}`);
    process.exit(r === "enviado" || r === "repetido" ? 0 : 2);
  }
  // Antes da conferência: cada provedor tem o seu intervalo, então quase toda rodada não chama ninguém.
  await medirProvedores({ raiz });
  const r = await rodadaDoVigia(opcoes);
  console.log(JSON.stringify(r));
  for (const p of r.problemas) console.error(`ALERTA vigia: ${p.detalhe}`);
  if (r.emails.some((e) => e.resultado === "sem-canal")) console.error("ALERTA vigia: nenhum canal de alerta configurado (TELEGRAM_* ou ALERTA_* no .env), o alerta ficou só aqui");
  process.exit(r.problemas.length ? 2 : 0);
}
