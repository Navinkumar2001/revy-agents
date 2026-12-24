// O gateway morto no meio da subida (o app caiu, o PC desligou, um reinício) deixa no banco de estado do OpenClaw a trava
// `core:plugin-lifecycle`. Ela não diz que processo a tomou (payload_json nulo), então o OpenClaw não sabe que o dono morreu:
// o gateway seguinte espera calado os 5 minutos do prazo dela, sem escutar a porta (2026.9.6, medido em 24 dez 2026 num
// Windows limpo: desktop/windows-gateway-interrompido.mjs). A das migrações, ao lado, traz o dono e o OpenClaw a solta sozinho.
//
// O gateway.sh chama isto antes de subir. Só apaga se nenhum OpenClaw de pé é mais velho que a trava: quem nasceu depois
// dela não pode ser o dono. Na dúvida (não deu para listar os processos) não mexe, e o gateway espera como antes.
//
//   node ops/agente/trava-dos-plugins.mjs <pasta de estado do OpenClaw>      (perfil em BRAIN_PERFIL)
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const TRAVA = "scope = 'core:plugin-lifecycle' and lease_key = 'global'";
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

// Um OpenClaw que pode ter tomado a trava. Outro perfil tem outro banco. O validador do painel (validador-config.mjs) traz o
// caminho do openclaw na linha, fica aberto e não toma trava nenhuma.
function podeSerDono({ desde, linha }, { criada, perfil, folga }) {
  if (desde > criada + folga || !OPENCLAW.test(linha) || /validador-config\.mjs/.test(linha)) return false;
  const outro = /--profile[\s=]+"?([^\s"]+)/.exec(linha)?.[1];
  return !outro || outro === perfil;
}

// true se soltou. Lança se o banco não abre ou mudou de esquema: quem chama segue sem isso.
export function soltarTravaDosPlugins({ estado, perfil = "", plataforma = process.platform, agora = Date.now(), executar = executarDeVerdade }) {
  const arquivo = join(estado, "state", "openclaw.sqlite");
  if (!existsSync(arquivo)) return false;
  const abrir = (readOnly) => new DatabaseSync(arquivo, { readOnly, timeout: 5000 });
  let db = abrir(true), trava;
  try { trava = db.prepare(`select owner, created_at as criada, payload_json as dono from state_leases where ${TRAVA} and expires_at > ?`).get(agora); } finally { db.close(); }
  if (!trava || trava.dono) return false;
  const vivos = processos(plataforma, executar);
  // O ps corta a hora no segundo e, no Linux, a conta dele pode errar mais um.
  if (!vivos || vivos.some((p) => podeSerDono(p, { criada: trava.criada, perfil, folga: plataforma === "win32" ? 0 : 2000 }))) return false;
  db = abrir(false);
  try { return db.prepare(`delete from state_leases where ${TRAVA} and owner = ?`).run(trava.owner).changes === 1; } finally { db.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (soltarTravaDosPlugins({ estado: process.argv[2], perfil: process.env.BRAIN_PERFIL })) console.error("a trava de plugins de um gateway que morreu na subida foi solta");
  } catch (e) {
    console.error(`aviso: não conferi a trava de plugins do OpenClaw: ${e.message}`);
  }
}
