// O gateway morto no meio da subida (o app caiu, o PC desligou, um reinício) deixa no banco de estado do OpenClaw a trava
// `core:plugin-lifecycle`. Ela não diz que processo a tomou (payload_json nulo), então o OpenClaw não sabe que o dono morreu:
// o gateway seguinte espera calado os 5 minutos do prazo dela, sem escutar a porta (2026.9.6, medido em 24 dez 2026 num
// Windows limpo: desktop/windows-gateway-interrompido.mjs). A `core:agent-database-maintenance` nasce igual, sem dono: com ela o
// gateway desiste de subir até o minuto dela vencer. A das migrações, ao lado, traz o dono e o OpenClaw a solta sozinho.
//
// Morto enquanto o OpenClaw grava no banco (o caso visto foi na criação dele), deixa a gravação pela metade num diário,
// openclaw.sqlite-journal. O OpenClaw abre o banco só para leitura ao subir; assim o SQLite não pode desfazê-la, e ele sai com
// "attempt to write a readonly database" toda vez. Abrir para gravação basta: o próprio SQLite desfaz, e o que já estava
// gravado fica. Aqui ninguém apaga diário nem banco.
//
// O gateway.sh chama isto antes de subir. Só mexe se nenhum OpenClaw de pé é mais velho que a trava, ou que a última gravação:
// quem nasceu depois não pode ser o dono. Na dúvida (não deu para listar os processos) não mexe, e o gateway sobe como antes.
//
//   node ops/agente/trava-dos-plugins.mjs <pasta de estado do OpenClaw>      (perfil em BRAIN_PERFIL)
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const TRAVAS = "scope in ('core:plugin-lifecycle', 'core:agent-database-maintenance') and lease_key = 'global' and payload_json is null";
// O programa openclaw, por qualquer caminho, ou o título que ele dá ao próprio processo no Mac e no Linux (openclaw-gateway).
const OPENCLAW = /(^|[\\/"\s])openclaw(-[a-z]+|\.mjs|\.cmd|\.exe)?"?(\s|$)/i;

const executarDeVerdade = (comando, args) => spawnSync(comando, args, { encoding: "utf8", windowsHide: true, timeout: 20_000, maxBuffer: 64e6, env: { ...process.env, LC_ALL: "C" } });

// [{ desde (ms), linha }] ou null se não deu para ler. O próprio comando sempre aparece na lista: vazia é falha.
function processos(plataforma, executar) {
  const windows = plataforma === "win32";
  const r = windows
    ? executar("powershell", ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process -Filter 'CommandLine LIKE ''%openclaw%''' | ForEach-Object { '{0} {1}' -f ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds(), $_.CommandLine }"])
    : executar("ps", ["-axwwo", "lstart=,command="]);
  if (r.status !== 0) return null;
  const lista = r.stdout.split(/\r?\n/).map((l) => (windows ? /^(\d{12,}) (.*)$/ : /^\w{3} +(\w{3} +\d+ +[\d:]{8} +\d{4}) +(.*)$/).exec(l)).filter(Boolean)
    .map(([, desde, linha]) => ({ desde: windows ? Number(desde) : Date.parse(desde), linha }));
  return lista.length ? lista : null;
}

// Um OpenClaw que pode ter tomado a trava, ou começado a gravação. Outro perfil tem outro banco. O validador do painel
// (validador-config.mjs) traz o caminho do openclaw na linha, fica aberto e não toma trava nenhuma.
function podeSerDono({ desde, linha }, { instante, perfil, folga }) {
  if (desde > instante + folga || !OPENCLAW.test(linha) || /validador-config\.mjs/.test(linha)) return false;
  const outro = /--profile[\s=]+"?([^\s"]+)/.exec(linha)?.[1];
  return !outro || outro === perfil;
}

// true só com a certeza de que quem escreveu até `instante` já morreu.
function donoMorreu(instante, { perfil, plataforma, executar }) {
  const vivos = processos(plataforma, executar);
  // O ps corta a hora no segundo e, no Linux, a conta dele pode errar mais um.
  return !!vivos && !vivos.some((p) => podeSerDono(p, { instante, perfil, folga: plataforma === "win32" ? 0 : 2000 }));
}

const bancoDe = (estado) => join(estado, "state", "openclaw.sqlite");
function noBanco(arquivo, readOnly, usar) {
  const db = new DatabaseSync(arquivo, { readOnly, timeout: 5000 });
  try { return usar(db); } finally { db.close(); }
}
const lerVersao = (db) => db.prepare("pragma user_version").get();

// true se havia uma gravação pela metade e o SQLite a desfez. Banco são, ou em WAL (que a leitura recupera sozinha), nem é aberto
// para gravação. Lança se não mexeu porque o dono pode estar vivo, ou se o banco não abre por outro motivo.
export function desfazerGravacaoPelaMetade({ estado, perfil = "", plataforma = process.platform, executar = executarDeVerdade }) {
  const arquivo = bancoDe(estado);
  if (!existsSync(arquivo)) return false;
  try { noBanco(arquivo, true, lerVersao); return false; } catch (e) { if ((e.errcode & 0xff) !== 8) throw e; } // 8 = SQLITE_READONLY; a do diário é a 776
  const ultima = Math.max(...["", "-journal", "-wal"].map((s) => statSync(arquivo + s, { throwIfNoEntry: false })?.mtimeMs ?? 0));
  if (!donoMorreu(ultima, { perfil, plataforma, executar })) throw new Error("há uma gravação pela metade, e quem a começou pode estar de pé");
  noBanco(arquivo, false, lerVersao);
  return true;
}

// true se soltou alguma. Lança se o banco não abre ou mudou de esquema: quem chama segue sem isso.
export function soltarTravaDosPlugins({ estado, perfil = "", plataforma = process.platform, agora = Date.now(), executar = executarDeVerdade }) {
  const arquivo = bancoDe(estado);
  if (!existsSync(arquivo)) return false;
  const presas = noBanco(arquivo, true, (db) => db.prepare(`select owner, created_at as criada from state_leases where ${TRAVAS} and expires_at > ?`).all(agora));
  // Pela mais nova: quem não é mais velho que ela não é dono de nenhuma.
  if (!presas.length || !donoMorreu(Math.max(...presas.map((p) => p.criada)), { perfil, plataforma, executar })) return false;
  return noBanco(arquivo, false, (db) => {
    const soltar = db.prepare(`delete from state_leases where ${TRAVAS} and owner = ?`);
    return presas.map((p) => soltar.run(p.owner).changes).some(Boolean);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const opcoes = { estado: process.argv[2], perfil: process.env.BRAIN_PERFIL };
  try {
    if (desfazerGravacaoPelaMetade(opcoes)) console.error("o SQLite desfez a gravação pela metade de um gateway que morreu no banco de estado");
    if (soltarTravaDosPlugins(opcoes)) console.error("a trava de um gateway que morreu na subida foi solta");
  } catch (e) {
    console.error(`aviso: não conferi o banco de estado do OpenClaw: ${e.message}`);
  }
}
