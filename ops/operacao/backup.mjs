#!/usr/bin/env node
// Backup noturno da pasta de estado do OpenClaw (~/.openclaw, ou ~/.openclaw-<perfil> com
// BRAIN_PERFIL): sessões, credenciais e conversas. Nada disso está no git; sem a cópia,
// perder o disco é reconfigurar tudo e recomeçar. O mesmo arquivo leva o que a VPS precisa para
// renascer: o .env e o estado/ do repositório, o perfil do navegador (BRAIN_NAVEGADOR=perfil; sem
// as pastas de cache), ~/.claude/.credentials.json e ~/.config/gh/ (logins do Claude Code e do gh). Com BRAIN_DB_URL no ambiente, o mesmo
// arquivo leva um pg_dump do banco do brain (brain-banco.dump, formato custom), tirado
// de dentro do container (BRAIN_DB_CONTAINER, padrão <projetoBanco de config/cliente.json>-banco-1).
//
// O ARQUIVO GERADO CONTÉM CREDENCIAIS, por isso é cifrado (ops/operacao/cifra.mjs, AES-256-GCM) com o
// BACKUP_CHAVE: sai openclaw[-<perfil>]-AAAA-MM-DD.tgz.gbb e o .tgz claro é apagado. Na VPS (linux) sem
// a chave o backup falha ("BACKUP_CHAVE ausente"); em outras máquinas sem a chave fica o .tgz claro,
// e aí o destino precisa ser privado: pasta de nuvem
// de uma conta só do dono ou disco externo guardado. Nunca pasta compartilhada com a
// equipe, nunca dentro deste repositório (o timer commitaria e empurraria).
//
// Config pelo ambiente (o .env):
//   BACKUP_DESTINO   pasta que já existe, fora da máquina (nuvem sincronizada ou disco externo)
//   BACKUP_CHAVE     32 bytes em base64 que cifram o backup (guarde uma cópia fora da VPS)
//   BACKUP_MANTER    opcional, quantas noites ficam (padrão 14)
//   BRAIN_PERFIL     opcional, o mesmo de ops/agente/gateway.sh (vazio: ~/.openclaw, sem perfil)
//
// Um arquivo por noite (openclaw[-<perfil>]-AAAA-MM-DD.tgz[.gbb]), gravado com outro nome e só
// renomeado depois de conferido. As pastas cache/, tmp/ e npm/ ficam de fora, e em qualquer pasta
// node_modules, as cópias *.pre-startup-migration-*.bak e .openclaw-install-backups: o OpenClaw as
// refaz (npm/ são os pacotes dos plugins, que ele reinstala; restaurar pede internet).
// Banco SQLite em uso entra pela cópia do próprio SQLite (copia-sqlite.mjs); se um não copiar, o backup da noite falha.
// Falha vira alerta (ops/operacao/alerta.mjs); backup atrasado quem percebe é ops/operacao/vigia.mjs.
// Este arquivo não imprime nome nem conteúdo do que copia, só contagem e tamanho.
//
// Com BACKUP_S3_* no .env, o arquivo da noite (o cifrado) também sobe para um bucket, o R2 da Cloudflare (ops/operacao/nuvem.mjs).
// Aí o BACKUP_DESTINO pode ser uma pasta local fora do repo: a cópia de fora é a do bucket.
//
// Uso:
//   node --env-file=.env ops/operacao/backup.mjs [--raiz <dir>]    sai com 2 se falhou, 1 sem BACKUP_DESTINO,
//                                                                  3 se só a cópia na nuvem falhou
//   node --env-file=.env ops/operacao/backup.mjs restaurar <arquivo.gbb> <pasta>
//                                       decifra e extrai numa pasta vazia (recusa pasta com conteúdo)
//
// Na instalação local (`local` no cliente.json) ele roda sozinho uma vez por dia, pela rodada lenta do timer (backupLocal),
// em ~/Revy-backups, e leva o workspace inteiro. A chave nasce no primeiro, no .env do workspace.
//
// Restaurar: na pasta ficam o estado do OpenClaw na raiz (credentials/, agents/...), .env e estado/ do
// repositório, e .claude/, .config/gh/, .local/share/... com o caminho relativo à casa. Com o gateway parado,
// copie cada parte para o lugar dela (a do OpenClaw vai para ~/.openclaw[-<perfil>]). Se copiar por cima de uma pasta que já
// existe, apague antes os *.sqlite-wal e *.sqlite-shm dela: são do banco velho e estragam o restaurado.
// O banco: com o Postgres de pé (node ops/comum/banco.mjs subir), docker exec -i <projetoBanco>-banco-1 pg_restore -U brain -d brain --clean --if-exists < brain-banco.dump
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, parse, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { createGzip } from "node:zlib";
import { alertar } from "./alerta.mjs";
import { bancosEm, copiarBancos, exclusoes } from "./copia-sqlite.mjs";
import { escapar } from "../comum/util.mjs";
import { configDaNuvem, enviarArquivo, falha, podarNuvem, sufixoDo } from "./nuvem.mjs";
import { diaDe } from "../comum/erros.mjs";
import { perfilNavegador } from "../conexoes/navegador-mcp.mjs";
import { cifrar, decifrar, validarChave } from "./cifra.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";
import { containerDoBanco, lerCliente, pastaNavegadorClaudeCode } from "../comum/cliente.mjs";
import { doApp, noDocker } from "./servico.mjs";
import { definirVariavel, lerVariaveis } from "../comum/env-arquivo.mjs";
import { fuso } from "../comum/fuso.mjs";

const MANTER_PADRAO = 14;
// npm/ são os pacotes dos plugins: 1,2 GB e 92 mil arquivos nesta máquina (medido em 10 out 2026), tudo reinstalável.
const FORA = ["cache", "tmp", "npm"];
// Dentro das pastas que vão: node_modules de plugin (extensions/<plugin>/node_modules chegou a 51 mil entradas
// na madrugada de 9 nov 2026, depois do `plugins update`), cópias de segurança que o OpenClaw cria ao atualizar
// e pasta de instalações antigas. Tudo reinstalável. Cache, Code Cache e GPUCache são do Chromium do perfil do navegador (ele as refaz). Bancos, credentials/ (inclui creds.json.bak), agents/ e config ficam.
const EXCLUIR_DENTRO = ["node_modules", ".openclaw-install-backups", "*.pre-startup-migration-*.bak", "Cache", "Code Cache", "GPUCache", "Singleton*"]; // Singleton*: a trava do Chromium aberto
const TEMPO_MS = 30 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

// Só a pasta e os números: quem chama decide o que mostrar. Sem BACKUP_DESTINO devolve null.
// Perfil vazio é o padrão do OpenClaw: ~/.openclaw, e os arquivos se chamam openclaw-AAAA-MM-DD.tgz.
export function configDoBackup(ambiente = process.env, casa = homedir()) {
  const destino = ambiente.BACKUP_DESTINO?.trim();
  if (!destino) return null;
  const perfil = ambiente.BRAIN_PERFIL?.trim() || "";
  const manter = Number(ambiente.BACKUP_MANTER?.trim() || MANTER_PADRAO);
  return { destino: resolve(destino), perfil, estado: join(casa, `.openclaw${sufixoDo(perfil)}`), manter: Number.isInteger(manter) && manter > 0 ? manter : MANTER_PADRAO };
}

// "" para o perfil padrão, "-<perfil>" para os outros: o mesmo nome na pasta de estado e no arquivo.
const padraoDe = (perfil) => new RegExp(`^openclaw${sufixoDo(perfil.replace(/[^A-Za-z0-9_-]/g, ""))}-\\d{4}-\\d{2}-\\d{2}\\.tgz(\\.gbb)?$`);

// Os backups do destino, do mais novo para o mais velho (a data está no nome). Lança se a pasta não abre.
export function listarBackups(destino, perfil) {
  const padrao = padraoDe(perfil);
  return readdirSync(destino).filter((n) => padrao.test(n)).sort().reverse();
}

// Quando o backup mais novo foi gravado, em ms; null se não há nenhum. É o que ops/operacao/vigia.mjs confere.
export function ultimoBackup(destino, perfil) {
  const [novo] = listarBackups(destino, perfil);
  return novo ? statSync(join(destino, novo)).mtimeMs : null;
}

// No Windows o tar do sistema (bsdtar) entende C:\; o do Git Bash leria "C:" como máquina remota.
function tarDoSistema() {
  return process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
}

// Pastas temporárias do .tgz claro; as de uma noite que morreu no meio ficam para trás e são varridas depois de 1 dia.
const PREFIXO_CLARO = "brain-claro-", PREFIXO_DUMP = "brain-dump-";
function varrerClaros(tmp, agora) {
  try {
    for (const nome of readdirSync(tmp)) {
      if (![PREFIXO_CLARO, PREFIXO_DUMP].some((p) => nome.startsWith(p))) continue;
      try { if (agora - statSync(join(tmp, nome)).mtimeMs > DIA_MS) rmSync(join(tmp, nome), { recursive: true, force: true }); } catch { /* sumiu no meio */ }
    }
  } catch { /* tmp ilegível: não é motivo para falhar o backup */ }
}

function executarTar(args) {
  const r = spawnSync(tarDoSistema(), args, { encoding: "utf8", timeout: TEMPO_MS, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { status: r.status, stdout: r.stdout ?? "" };
}

export const NOME_DUMP = "brain-banco.dump";

// pg_dump do database brain para uma pasta temporária. Devolve a pasta (quem chama apaga); lança com causa fixa.
// `rodar(args)` roda o docker e devolve { status, stdout: Buffer }. Nada da saída é impresso.
// Pasta dos temporários do backup (dump e .tgz claro com credenciais): na home, que o sandbox do Claude Code nega
// inteira, e não no /tmp, que ele lê (o proxy de rede da caixa precisa do /tmp). Fora de estado/, que o backup empacota.
export function pastaTemporaria(casa = homedir()) {
  const pasta = join(casa, ".cache", "brain-backup");
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  return pasta;
}

// As conversas do WhatsApp pessoal ficam de fora (só a estrutura vai): são cópia de 90 dias do celular, e o backup sem
// BACKUP_CHAVE sai claro. A sessão do aparelho também não vai: mora fora de tudo o que o backup leva.
const OPCOES_DO_DUMP = ["--format=custom", "--exclude-table-data=whatsapp_pessoal_*"];

function guardarDump(r, tmp) {
  if (r.status !== 0 || !r.stdout?.length) throw falha(`pg_dump do banco saiu com código ${r.status ?? "nenhum (programa ausente ou tempo esgotado)"}`);
  const pasta = mkdtempSync(join(tmp, PREFIXO_DUMP));
  writeFileSync(join(pasta, NOME_DUMP), r.stdout, { mode: 0o600 });
  return pasta;
}

// Quem é o banco da URL, para pg_dump e pg_restore. A senha vai pelo ambiente: argumento aparece na lista de processos.
export function acessoDaUrl(url) {
  const u = new URL(url);
  return {
    args: ["-h", u.hostname, "-p", u.port || "5432", "-U", decodeURIComponent(u.username), "-d", decodeURIComponent(u.pathname.slice(1))],
    env: { PGPASSWORD: decodeURIComponent(u.password) },
  };
}

// Dentro do container da Revy não há docker para chamar: o pg_dump da imagem fala com o banco pela rede.
export function despejarPorUrl({ url, tmp = tmpdir(), rodar = (args, env) => spawnSync(process.env.BRAIN_PG_DUMP?.trim() || "pg_dump", args, { windowsHide: true, env: { ...process.env, ...env }, timeout: TEMPO_MS, maxBuffer: 4 * 1024 * 1024 * 1024 }) }) {
  const { args, env } = acessoDaUrl(url);
  return guardarDump(rodar([...args, ...OPCOES_DO_DUMP], env), tmp);
}

export function despejarBanco({ container = containerDoBanco(lerCliente()), tmp = tmpdir(), rodar = (args) => spawnSync("docker", args, { timeout: TEMPO_MS, maxBuffer: 4 * 1024 * 1024 * 1024, windowsHide: true }) } = {}) {
  return guardarDump(rodar(["exec", container, "pg_dump", "-U", "brain", "-d", "brain", ...OPCOES_DO_DUMP]), tmp);
}

const LEIA_ME = `Backups do Revy Agents: um por dia, com o banco, as conversas, os arquivos e as chaves dele.

Eles ficam neste computador: se o disco quebrar, vão junto. Copie os arquivos .gbb de vez em quando para um pendrive ou
para a sua nuvem. Eles são cifrados e só abrem com a chave BACKUP_CHAVE, que está no arquivo .env da pasta da Revy.
Guarde essa chave em outro lugar (um gerenciador de senhas serve). Sem ela, o backup não abre.

--

Revy Agents backups: one a day, with its database, conversations, files and keys.

They live on this computer: if the disk fails, they go with it. Now and then, copy the .gbb files to a USB drive or to your
cloud. They are encrypted and open only with the BACKUP_CHAVE key, which is in the .env file of Revy's folder. Keep that
key somewhere else (a password manager works). Without it, the backup can't be opened.
`;
const MANTER_LOCAL = 7;
const ESPERA_DA_FALHA_MS = 3 * 60 * 60 * 1000;

// O ambiente do backup de uma instalação local, com a pasta padrão e a chave criadas se faltam. Fora dela, o ambiente como veio.
export function ambienteDoLocal({ raiz, ambiente = process.env, casa = homedir() }) {
  const cliente = lerCliente(raiz);
  if (cliente.local !== true || noDocker(ambiente)) return ambiente;
  const doEnv = lerVariaveis(raiz), padrao = join(casa, "Revy-backups");
  const env = { ...ambiente, BACKUP_MANTER: String(MANTER_LOCAL), ...doEnv, BRAIN_PERFIL: ambiente.BRAIN_PERFIL ?? cliente.perfil ?? "", BACKUP_DESTINO: doEnv.BACKUP_DESTINO?.trim() || padrao };
  // Só a pasta padrão nasce sozinha: a que a pessoa escolheu e sumiu é um disco desligado.
  if (env.BACKUP_DESTINO === padrao) {
    mkdirSync(padrao, { recursive: true, mode: 0o700 });
    writeFileSync(join(padrao, "LEIA-ME.txt"), LEIA_ME);
  }
  if (!env.BACKUP_CHAVE?.trim()) definirVariavel(raiz, "BACKUP_CHAVE", (env.BACKUP_CHAVE = randomBytes(32).toString("base64")));
  return env;
}

// O backup do dia numa instalação local; null quando não é a vez. Depois de uma falha, tenta de novo só em 3 h.
export async function backupLocal({ raiz, ambiente = process.env, casa = homedir(), agora = Date.now(), rodada = rodadaDoBackup }) {
  if (lerCliente(raiz).local !== true || noDocker(ambiente)) return null;
  const env = ambienteDoLocal({ raiz, ambiente, casa }), { destino, perfil } = configDoBackup(env, casa);
  if (existsSync(destino) && !faltaBackupDeHoje({ destino, perfil, agora })) return null;
  const marca = join(raiz, "estado", "backup-falhou");
  if (existsSync(marca) && agora - statSync(marca).mtimeMs < ESPERA_DA_FALHA_MS) return null;
  // Antes da rodada: a que morre no meio (computador desligado, limite de tempo) também espera.
  mkdirSync(dirname(marca), { recursive: true });
  writeFileSync(marca, "");
  const r = await rodada({ raiz, ambiente: env, casa, agora });
  if (r.status === "ok") rmSync(marca, { force: true });
  return r;
}

// No container o backup não tem hora marcada: PC desligado às 2h30 faria pular o dia. De hora em hora o supervisor pergunta.
const BACKUP_A_PARTIR = "02:30";
export function faltaBackupDeHoje({ destino, perfil, agora = Date.now() }) {
  const hora = new Intl.DateTimeFormat("en-GB", { timeZone: fuso(), hour: "2-digit", minute: "2-digit" }).format(agora);
  return hora >= BACKUP_A_PARTIR && !listarBackups(destino, perfil).some((nome) => nome.includes(diaDe(agora)));
}

// Causa em texto fixo: é ela que vai para o alerta. O resto do erro (caminho, saída do tar) não sai daqui.
const dentroDe = (pasta, caminho) => {
  const r = relative(pasta, caminho);
  return r === "" || (!r.startsWith("..") && !/^([A-Za-z]:|[\\/])/.test(r));
};

// O que vai além do estado do OpenClaw, só o que existe: argumentos do tar no formato `-C <base> <caminho>`.
// .env, estado/ e a pasta dos agentes de cada pessoa (fora do git: é onde eles guardam o que anotam) do repositório; na casa, os logins do Claude Code (o de ~/.claude e o de cada conta em ~/.claude-contas/<nome>,
// só o .credentials.json: o histórico é o mesmo da pessoal) e do gh e o perfil do navegador (`navegador`, absoluto).
// Os caminhos da casa ficam relativos a ela; um perfil fora da casa fica relativo à raiz do disco.
// `workspaceInteiro`: no container o workspace não tem cópia no GitHub, então vai todo, e não só o .env e o estado/.
export function extrasDoBackup({ raiz, casa, navegador, workspaceInteiro = false }) {
  const doWorkspace = workspaceInteiro ? [[dirname(resolve(raiz)), basename(resolve(raiz))]] : [[resolve(raiz), ".env"], [resolve(raiz), "estado"], ...pastasDosAgentes(raiz)];
  const itens = [...doWorkspace, [casa, join(".claude", ".credentials.json")], ...loginsDasContas(casa), [casa, join(".config", "gh")]];
  if (navegador) {
    const abs = resolve(navegador);
    itens.push(dentroDe(casa, abs) ? [casa, relative(casa, abs)] : [parse(abs).root, relative(parse(abs).root, abs)]);
  }
  return itens.filter(([base, caminho]) => existsSync(join(base, caminho))).flatMap(([base, caminho]) => ["-C", base, caminho]);
}

function pastasDosAgentes(raiz) {
  let pessoas;
  try { pessoas = readdirSync(join(raiz, "privado"), { withFileTypes: true }); } catch { return []; }
  return pessoas.filter((p) => p.isDirectory()).map((p) => [resolve(raiz), join("privado", p.name, "agentes")]);
}

function loginsDasContas(casa) {
  let pastas;
  try { pastas = readdirSync(join(casa, ".claude-contas"), { withFileTypes: true }); } catch { return []; }
  return pastas.filter((p) => p.isDirectory()).map((p) => [casa, join(".claude-contas", p.name, ".credentials.json")]);
}

const tarFalhou = (r) => falha(`tar saiu com código ${r.status ?? "nenhum (tempo esgotado ou não encontrado)"}`);
const foraDaCopia = (nome) => EXCLUIR_DENTRO.some((p) => new RegExp(`^${p.split("*").map(escapar).join(".*")}$`).test(nome));
// Os argumentos `-C <base> <caminho>` de extrasDoBackup, de volta em pares.
const paresDe = (extras) => Array.from({ length: extras.length / 3 }, (_, i) => [extras[3 * i + 1], extras[3 * i + 2]]);

// Um backup. Devolve { arquivo, bytes, entradas, removidos }; lança com causa fixa se algo falhar,
// sem deixar arquivo pela metade com o nome final. `executar(args)` roda o tar e devolve { status, stdout }.
// `despejar`, quando vem, devolve a pasta com o dump do banco, que entra no mesmo .tgz.
// Com `chave` (BACKUP_CHAVE) o .tgz é feito numa pasta 0700 do `tmp` (nunca no destino, que pode ser nuvem sincronizada),
// cifrado para .tgz.gbb e apagado; na VPS (`plataforma` linux) sem chave não há backup. `casa` e `navegador`
// (perfil do Chromium, absoluto) vêm de quem chama. No linux o tar GNU sai com 1 quando um arquivo muda ou some durante a
// leitura (o Chromium do perfil está vivo): isso vale, 2 ou mais não. Em outras plataformas qualquer aviso é falha.
export async function fazerBackup({ raiz, estado, destino, perfil = "", manter = MANTER_PADRAO, agora = Date.now(), executar = executarTar, despejar = null, chave = "", casa = homedir(), navegador = null, plataforma = process.platform, tmp = tmpdir(), workspaceInteiro = false }) {
  if (!chave && plataforma === "linux") throw falha("BACKUP_CHAVE ausente");
  if (chave) {
    try { validarChave(chave); } catch (err) { throw falha(err.message); }
  }
  if (!existsSync(estado) || !statSync(estado).isDirectory()) throw falha("pasta de estado do OpenClaw não existe");
  // Destino que sumiu é disco desligado ou nuvem desmontada: criar a pasta esconderia isso.
  if (!existsSync(destino) || !statSync(destino).isDirectory()) throw falha("destino do backup não existe ou não é pasta");
  if (dentroDe(resolve(raiz), destino)) throw falha("destino do backup fica dentro do repositório");
  if (dentroDe(estado, destino)) throw falha("destino do backup fica dentro da pasta de estado");

  const entradas = readdirSync(estado).filter((n) => !FORA.includes(n)).map((n) => `./${n}`);
  if (!entradas.length) throw falha("pasta de estado do OpenClaw está vazia");
  const claro = join(destino, `openclaw${sufixoDo(perfil)}-${diaDe(agora)}.tgz`);
  const final = chave ? claro + ".gbb" : claro;
  let dump = null;
  let temp = null, copias = null;
  let parcial = claro + ".parcial";
  if (chave) varrerClaros(tmp, agora);
  try {
    // Banco sem dump também é falha: o backup da noite sairia sem o histórico.
    if (despejar) dump = despejar();
    if (chave) {
      // O claro com credenciais nunca vai para o destino: pasta só do dono no tmp, apagada no fim.
      temp = mkdtempSync(join(tmp, PREFIXO_CLARO));
      parcial = join(temp, "backup.tgz");
    }
    // Sem chave o .tgz claro é o arquivo final: já nasce 0600 (o tar grava dentro do arquivo existente).
    writeFileSync(parcial, "", { mode: 0o600 });
    // Qualquer aviso do tar (arquivo que não abriu) conta como falha: backup sem a credencial não serve.
    const aoVivo = plataforma === "linux";
    const empacotar = (modo, saida, exclusao = []) => {
      const feito = executar([modo, saida, "-C", estado, ...(aoVivo ? ["--warning=no-file-changed", "--warning=no-file-removed"] : []), ...EXCLUIR_DENTRO.map((p) => `--exclude=${p}`), ...exclusao, ...entradas, ...extrasDoBackup({ raiz, casa, navegador, workspaceInteiro }), ...(dump ? ["-C", dump, NOME_DUMP] : [])]);
      if (feito.status !== 0 && !(aoVivo && feito.status === 1)) throw tarFalhou(feito);
    };
    // O perfil do navegador fica de fora da cópia: o Chromium aberto tranca os bancos dele, e o backup falharia toda noite.
    const bancos = [...entradas.map((e) => [estado, e]), ...paresDe(extrasDoBackup({ raiz, casa, workspaceInteiro }))].flatMap(([base, caminho]) => bancosEm(base, caminho, foraDaCopia));
    if (!bancos.length) empacotar("-czf", parcial);
    else {
      copias = mkdtempSync(join(tmp, PREFIXO_CLARO));
      let copiados;
      try { copiados = await copiarBancos(bancos, join(copias, "bancos")); } catch { throw falha("um banco SQLite não pôde ser copiado"); }
      // Sem os originais, depois as cópias no mesmo caminho (o tar só acrescenta em arquivo sem gzip), e o gzip no fim.
      const cru = join(copias, "backup.tar"), exclusao = join(copias, "exclusao");
      const gnu = /GNU tar/.test(executar(["--version"]).stdout);
      writeFileSync(exclusao, exclusoes(copiados, gnu), { mode: 0o600 });
      writeFileSync(cru, "", { mode: 0o600 });
      empacotar("-cf", cru, [...(gnu ? ["--anchored"] : []), "-X", exclusao]);
      if (copiados.length) {
        const junto = executar(["-rf", cru, "-C", join(copias, "bancos"), ...copiados.map((b) => b.nome)]);
        if (junto.status !== 0) throw tarFalhou(junto);
      }
      await pipeline(createReadStream(cru), createGzip(), createWriteStream(parcial));
    }
    const lido = executar(["-tzf", parcial]);
    const quantas = lido.stdout.split("\n").filter(Boolean).length;
    if (lido.status !== 0 || !quantas) throw falha("o arquivo gerado não abre");
    if (chave) {
      await cifrar(parcial, final + ".parcial", chave);
      parcial = final + ".parcial";
    }
    const bytes = statSync(parcial).size;
    renameSync(parcial, final);
    // Um .tgz claro do mesmo dia (de antes da chave) não fica ao lado do cifrado.
    if (chave) rmSync(claro, { force: true });
    // Só depois de um backup bom os velhos saem.
    const removidos = listarBackups(destino, perfil).slice(manter);
    for (const nome of removidos) rmSync(join(destino, nome), { force: true });
    return { arquivo: final, bytes, entradas: quantas, removidos: removidos.length };
  } catch (err) {
    rmSync(parcial, { force: true });
    rmSync(final + ".parcial", { force: true });
    throw err.causaFixa ? err : falha(`erro ao gravar o backup (${err.code ?? "sem código"})`);
  } finally {
    if (dump) rmSync(dump, { recursive: true, force: true });
    if (temp) rmSync(temp, { recursive: true, force: true });
    if (copias) rmSync(copias, { recursive: true, force: true });
  }
}

// Restaura um .tgz.gbb numa pasta vazia (ou que ainda não existe): decifra para um .tgz temporário ao lado
// da pasta, extrai e apaga o temporário. Devolve { entradas }. Erros com causa fixa, sem chave nem caminhos.
export async function restaurarBackup({ arquivo, pasta, chave, executar = executarTar }) {
  if (!chave) throw falha("BACKUP_CHAVE ausente");
  if (!arquivo || !existsSync(arquivo) || !statSync(arquivo).isFile()) throw falha("arquivo de backup não existe");
  const alvo = resolve(pasta);
  const criada = !existsSync(alvo);
  if (!criada && (!statSync(alvo).isDirectory() || readdirSync(alvo).length)) throw falha("pasta de destino não está vazia");
  mkdirSync(dirname(alvo), { recursive: true });
  const temp = mkdtempSync(join(dirname(alvo), ".restaurar-"));
  const tgz = join(temp, "backup.tgz");
  try {
    try { await decifrar(arquivo, tgz, chave); } catch (err) { throw falha(err.message); }
    mkdirSync(alvo, { recursive: true });
    const feito = executar(["-xzf", tgz, "-C", alvo]);
    if (feito.status !== 0) throw falha(`tar saiu com código ${feito.status ?? "nenhum (tempo esgotado ou não encontrado)"}`);
    const lido = executar(["-tzf", tgz]);
    const entradas = lido.stdout.split("\n").filter(Boolean).length;
    if (lido.status !== 0 || !entradas) throw falha("o arquivo restaurado não abre");
    return { entradas };
  } catch (err) {
    // Pasta que esta chamada criou não fica pela metade; a que já existia (vazia) só perde o que foi extraído.
    if (criada) rmSync(alvo, { recursive: true, force: true });
    else for (const n of existsSync(alvo) ? readdirSync(alvo) : []) rmSync(join(alvo, n), { recursive: true, force: true });
    throw err;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// Depois do backup local, a cópia no bucket (ops/operacao/nuvem.mjs) com a mesma retenção.
// Falha aqui não desfaz o local: vira alerta próprio e `nuvem: "falhou"` no resultado.
async function copiarParaNuvem({ raiz, ambiente, cfg, arquivo, agora, enviar, buscar }) {
  const nuvem = configDaNuvem(ambiente);
  if (!nuvem) return { nuvem: "desligada" };
  try {
    // Nunca sobe arquivo sem cifra: credenciais em claro não saem desta máquina.
    if (!arquivo.endsWith(".gbb")) throw falha("BACKUP_CHAVE ausente");
    await enviarArquivo(nuvem, arquivo, { buscar });
    const removidosNuvem = await podarNuvem(nuvem, cfg.perfil, cfg.manter, { buscar });
    return { nuvem: "enviado", removidosNuvem };
  } catch (err) {
    const causa = err.causaFixa ? err.message : "erro inesperado";
    const email = await alertar(raiz, { chave: "backup-nuvem", assunto: `cópia do backup na nuvem falhou: ${causa}`, linhas: [`A cópia do backup noturno no bucket falhou: ${causa}.`, "O backup desta noite existe só na pasta local, nesta máquina.", "Rodar à mão: node --env-file=.env ops/operacao/backup.mjs"], agora, ambiente, enviar });
    return { nuvem: "falhou", causaNuvem: causa, emailNuvem: email };
  }
}

// O perfil do Chromium só entra com BRAIN_NAVEGADOR=perfil, ou servico (o do container); sem a pasta (ainda sem login) não há o que guardar.
function perfilDoNavegador(raiz, ambiente, casa) {
  const modo = ambiente.BRAIN_NAVEGADOR?.trim();
  if (modo !== "perfil" && modo !== "servico") return null;
  try {
    const pasta = modo === "servico" ? pastaNavegadorClaudeCode(lerCliente(raiz), casa ?? homedir()) : perfilNavegador(raiz, ambiente, casa);
    return existsSync(pasta) ? pasta : null;
  } catch {
    throw falha("caminho do perfil do navegador inválido");
  }
}

// O que o agendador chama: faz o backup e, se falhar, manda o alerta. Nunca lança.
export async function rodadaDoBackup({ raiz, ambiente = process.env, casa, agora = Date.now(), executar, enviar, despejar, buscar, plataforma, tmp }) {
  const cfg = configDoBackup(ambiente, casa);
  if (!cfg) return { status: "sem-destino" };
  const container = ambiente.BRAIN_DB_CONTAINER?.trim() || containerDoBanco(lerCliente(raiz));
  try {
    tmp ??= pastaTemporaria(casa ?? homedir());
    const url = ambiente.BRAIN_DB_URL?.trim();
    const dump = url ? () => (noDocker(ambiente) || doApp(ambiente) ? despejarPorUrl({ url, tmp }) : despejarBanco({ container, tmp })) : null;
    const r = await fazerBackup({ raiz, ...cfg, agora, executar, plataforma, tmp, casa, navegador: perfilDoNavegador(raiz, ambiente, casa), chave: ambiente.BACKUP_CHAVE?.trim() || "", despejar: despejar ?? dump, workspaceInteiro: noDocker(ambiente) || lerCliente(raiz).local === true });
    return { status: "ok", ...r, ...(await copiarParaNuvem({ raiz, ambiente, cfg, arquivo: r.arquivo, agora, enviar, buscar })) };
  } catch (err) {
    const causa = err.causaFixa ? err.message : "erro inesperado";
    const email = await alertar(raiz, { chave: "backup", assunto: `backup noturno falhou: ${causa}`, linhas: [`Backup noturno falhou: ${causa}.`, "A pasta de estado do OpenClaw (sessão e credenciais) ficou sem a cópia desta noite.", "Rodar à mão: node --env-file=.env ops/operacao/backup.mjs"], agora, ambiente, enviar });
    return { status: "falhou", causa, email };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] === "restaurar") {
    const [arquivo, pasta] = process.argv.slice(3);
    if (!arquivo || !pasta) {
      console.error("uso: node --env-file=.env ops/operacao/backup.mjs restaurar <arquivo.gbb> <pasta>");
      process.exit(1);
    }
    try {
      const r = await restaurarBackup({ arquivo, pasta, chave: process.env.BACKUP_CHAVE?.trim() });
      console.log(`restaurado: ${r.entradas} entradas em ${resolve(pasta)}`);
    } catch (err) {
      console.error(`restauração falhou: ${err.causaFixa ? err.message : "erro inesperado"}`);
      process.exit(2);
    }
    process.exit(0);
  }
  const i = process.argv.indexOf("--raiz");
  const raiz = resolve(i > 0 && process.argv[i + 1] ? process.argv[i + 1] : raizDoWorkspace());
  const r = await rodadaDoBackup({ raiz, ambiente: ambienteDoLocal({ raiz }) });
  if (r.status === "sem-destino") {
    console.error("backup não configurado: preencha BACKUP_DESTINO no .env");
    process.exit(1);
  }
  if (r.status === "falhou") {
    console.error(`ALERTA backup: ${r.causa} (alerta: ${r.email})`);
    process.exit(2);
  }
  console.log(`backup feito: ${r.entradas} entradas, ${(r.bytes / 1024 / 1024).toFixed(1)} MB, ${r.removidos} antigo(s) removido(s)`);
  if (r.nuvem === "enviado") console.log(`nuvem: enviado, ${r.removidosNuvem} antigo(s) removido(s) do bucket`);
  else if (r.nuvem === "desligada") console.log("nuvem: desligada (sem BACKUP_S3_* no .env)");
  else {
    console.error(`ALERTA backup na nuvem: ${r.causaNuvem} (alerta: ${r.emailNuvem})`);
    process.exit(3);
  }
}
