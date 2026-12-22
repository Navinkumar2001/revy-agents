#!/usr/bin/env node
// Quem vigia o gateway e o timer, de fora dos dois. Roda pelo agendador do sistema
// (Scheduled Task, systemd ou launchd), nunca pelo timer: se o timer morrer, é
// este arquivo que percebe. Não chama modelo e não lê conversa.
//
// Confere:
//   - o gateway responde em /readyz e nada está na lista `failing` (canal de mensagens caído aparece ali);
//   - nenhum agente subiu com o banco travado (log do gateway); se subiu, reinicia o gateway na hora,
//     no máximo uma vez a cada 30 minutos, e o aviso só sai se continuar travado na rodada seguinte;
//   - o timer passou pelos crons há menos de --timer-max-min minutos (padrão 40), e a rodada lenta há menos de 45;
//   - com BACKUP_DESTINO no ambiente, o último backup (ops/operacao/backup.mjs) tem menos de 36 horas;
//   - com BRAIN_DB_URL (ambiente ou .env), o banco do brain responde;
//   - config/cliente.json abre e nenhum campo caiu no padrão por estar inválido (com `repos` quebrado a trava dos
//     repos só leitura desliga sem avisar ninguém).
// Um problema só vira alerta na segunda rodada seguida: o gateway fica "não pronto"
// por alguns segundos ao subir. Enquanto durar, um aviso por dia; quando some, um de "voltou".
//
// Uso:
//   node --env-file=.env ops/operacao/vigia.mjs           uma conferência; sai com 2 se há problema
//   node --env-file=.env ops/operacao/vigia.mjs resumo    manda o resumo do dia, com ou sem problema
//   opções: --raiz <dir>  --url <http://127.0.0.1:porta>  --timer-max-min <n>
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { alertar } from "./alerta.mjs";
import { configDoBackup, ultimoBackup } from "./backup.mjs";
import { abrir, migracoesPendentes, saude, urlDoBanco } from "../comum/banco.mjs";
import { pastaDeEstado, ultimaLenta, ultimaRodada } from "../aprovacao/crons.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { diaDe, lerErros } from "../comum/erros.mjs";
import { medirProvedores, problemasDoProvedor } from "../agente/provedor.mjs";
import { arquivoCronsLog } from "../comum/caminhos.mjs";
import { reiniciar } from "./servico.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { portaDoGateway } from "../comum/portas.mjs";
import { avisoDoCliente, campoDeSeguranca, problemasDoCliente } from "../comum/cliente.mjs";
import { fuso } from "../comum/fuso.mjs";

// A batida é gravada antes das rotinas, e uma rotina pode levar 30 min (TEMPO_DA_ROTINA_S): 40 dá folga sem esconder timer morto.
const TIMER_MAX_PADRAO_MS = 40 * 60 * 1000;
const LENTA_MAX_MS = 45 * 60 * 1000;
const SEGUIDAS_PARA_ALERTAR = 2;
// Se o gateway volta travado logo depois de reiniciar, não fica em laço: espera meia hora e o aviso sai.
const REINICIO_MIN_MS = 30 * 60 * 1000;
// O backup é noturno: 36 h dá meio dia de folga antes de acusar a noite perdida.
const BACKUP_MAX_MS = 36 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const hora = (ms) => new Intl.DateTimeFormat("pt-BR", { timeZone: fuso(), day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

// O OpenClaw às vezes sobe com o banco de um agente preso ("prepared model runtime publication was
// superseded"): /readyz diz pronto, mas toda conversa daquela pessoa volta recusada até a próxima subida.
// Só aparece no log. Lê o fim do log e olha só o trecho desde a última marca "--- <iso> gateway" do servico.mjs.
const LOG_FIM_BYTES = 512 * 1024;
const TRAVADO = /degraded agentId=([a-z0-9_-]{1,40})|AgentDatabaseAdmissionError: Agent ([a-z0-9_-]{1,40}) /gi;
export function agentesTravados(raiz) {
  let texto;
  try {
    const arquivo = join(pastaDeEstado(raiz), "brain-servico-gateway.log");
    const tamanho = statSync(arquivo).size;
    const fd = openSync(arquivo, "r");
    try {
      const buf = Buffer.alloc(Math.min(tamanho, LOG_FIM_BYTES));
      readSync(fd, buf, 0, buf.length, tamanho - buf.length);
      texto = buf.toString("utf8");
    } finally { closeSync(fd); }
  } catch {
    return [];
  }
  let marca = 0;
  for (const m of texto.matchAll(/(?:^|\n)--- \S+ gateway\r?\n/g)) marca = m.index;
  const trecho = texto.slice(marca);
  return [...new Set([...trecho.matchAll(TRAVADO)].map((m) => (m[1] ?? m[2]).toLowerCase()))].sort();
}

// Devolve os problemas de agora, cada um com chave estável e detalhe em texto fixo.
// true/false com o banco configurado; null sem BRAIN_DB_URL (quem aponta a falta é o diagnóstico); a lista das migrações que não
// entraram, quando ele responde sem elas. O timer migra a cada minuto e o alerta espera duas rodadas: pendente aqui é a que falhou.
async function bancoResponde(raiz, ambiente) {
  const endereco = urlDoBanco({ raiz, env: ambiente });
  if (!endereco) return null;
  const banco = abrir(endereco);
  try {
    if (!(await saude(banco))) return false;
    const faltam = await migracoesPendentes(banco);
    return faltam.length ? faltam : true;
  } finally { await banco.fechar().catch(() => {}); }
}

export async function verificar({ raiz, agora = Date.now(), buscar = fetch, url, timerMaxMs = TIMER_MAX_PADRAO_MS, ambiente = process.env, saudeDoBanco = () => bancoResponde(raiz, ambiente) }) {
  const problemas = [];
  const banco = await saudeDoBanco().catch(() => false);
  if (banco === false) problemas.push({ chave: "banco", detalhe: "banco fora do ar" });
  else if (Array.isArray(banco)) problemas.push({ chave: "banco:migracao", detalhe: `banco de pé, mas sem a atualização ${banco[0]}: conversas e aprovações não abrem` });
  try {
    const res = await buscar(`${url ?? `http://127.0.0.1:${portaDoGateway(ambiente)}`}/readyz`, { signal: AbortSignal.timeout(5000) });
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
  const travados = agentesTravados(raiz);
  if (travados.length) problemas.push({ chave: "gateway:agente-travado", detalhe: `gateway de pé, mas o banco de ${travados.join(", ")} está travado (as conversas deles são recusadas)`, agentes: travados });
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
  problemas.push(...problemasDaConfig(raiz));
  return problemas;
}

// Um problema por campo do config/cliente.json que caiu no padrão; os de segurança (arquivo ilegível, repos) primeiro.
function problemasDaConfig(raiz) {
  let campos;
  try { campos = [...new Set(problemasDoCliente(raiz).map((p) => p.campo))]; } catch { return []; }
  campos.sort((a, b) => campoDeSeguranca(b) - campoDeSeguranca(a));
  return campos.map((campo) => ({ chave: `cliente:${campo}`, detalhe: avisoDoCliente(campo) }));
}

const arquivoDeEstado = (raiz) => join(pastaDeEstado(raiz), "brain-vigia-estado.json");

function lerEstado(raiz) {
  try {
    const arquivo = arquivoDeEstado(raiz);
    if (existsSync(arquivo)) {
      const e = JSON.parse(readFileSync(arquivo, "utf8"));
      return { seguidas: e.seguidas ?? {}, abertos: e.abertos ?? {}, ultimoReinicio: e.ultimoReinicio ?? null };
    }
  } catch {
    // truncado: recomeça a contagem
  }
  return { seguidas: {}, abertos: {}, ultimoReinicio: null };
}

// Uma conferência com memória entre rodadas. `opcoes` vai para verificar() e para alertar().
// Agente travado não espera a segunda rodada: o log é certeiro e só uma subida nova solta o banco.
// `reiniciarGateway` é o reiniciar() do servico.mjs (systemd no Linux; onde não há reinício, ele lança e fica o aviso); os testes passam um falso.
export async function rodadaDoVigia({ raiz, agora = Date.now(), enviar, ambiente, reiniciarGateway = async () => reiniciar(["gateway"]), ...opcoes }) {
  const problemas = await verificar({ raiz, agora, ambiente, ...opcoes });
  const estado = lerEstado(raiz);
  const emails = [];
  let reinicio = null;
  const travado = problemas.find((p) => p.chave === "gateway:agente-travado");
  if (travado && !(agora - (estado.ultimoReinicio ?? 0) < REINICIO_MIN_MS)) {
    let subiu = false;
    try { subiu = (await reiniciarGateway()).some((r) => r.nome === "gateway" && r.subiu); } catch { /* plataforma sem reinício ou serviço não instalado: fica o aviso */ }
    estado.ultimoReinicio = agora;
    reinicio = { agentes: travado.agentes, subiu };
  }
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
  gravarAtomico(arquivoDeEstado(raiz), JSON.stringify({ seguidas, abertos: estado.abertos, ultimoReinicio: estado.ultimoReinicio ?? null }));
  return { problemas, emails, reinicio };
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
  const raiz = resolve(arg("--raiz") ?? raizDoWorkspace());
  const opcoes = { raiz, url: arg("--url") };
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
  if (r.reinicio) console.error(`vigia: banco travado (${r.reinicio.agentes.join(", ")}); ${r.reinicio.subiu ? "reiniciou o gateway" : "não conseguiu reiniciar o gateway"}`);
  for (const p of r.problemas) console.error(`ALERTA vigia: ${p.detalhe}`);
  if (r.emails.some((e) => e.resultado === "sem-canal")) console.error("ALERTA vigia: nenhum canal de alerta configurado (TELEGRAM_* ou ALERTA_* no .env), o alerta ficou só aqui");
  process.exit(r.problemas.length ? 2 : 0);
}
