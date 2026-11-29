#!/usr/bin/env node
// Backup noturno da pasta de estado do OpenClaw (~/.openclaw, ou ~/.openclaw-<perfil> com
// BRAIN_PERFIL): sessão do WhatsApp, credenciais e conversas. Nada disso está no git; sem a cópia,
// perder o disco é reconectar o chip e recomeçar. Com BRAIN_DB_URL no ambiente, o mesmo
// arquivo leva um pg_dump do banco do brain (brain-banco.dump, formato custom), tirado
// de dentro do container (BRAIN_DB_CONTAINER, padrão gustavo-banco-banco-1).
//
// O ARQUIVO GERADO CONTÉM CREDENCIAIS. O destino precisa ser privado: pasta de nuvem
// de uma conta só do dono ou disco externo guardado. Nunca pasta compartilhada com a
// equipe, nunca dentro deste repositório (o timer commitaria e empurraria).
//
// Config pelo ambiente (o .env):
//   BACKUP_DESTINO   pasta que já existe, fora da máquina (nuvem sincronizada ou disco externo)
//   BACKUP_MANTER    opcional, quantas noites ficam (padrão 14)
//   BRAIN_PERFIL     opcional, o mesmo de ops/agente/gateway.sh (vazio: ~/.openclaw, sem perfil)
//
// Um .tgz por noite (openclaw[-<perfil>]-AAAA-MM-DD.tgz), gravado com outro nome e só
// renomeado depois de conferido. As pastas cache/, tmp/ e npm/ ficam de fora, e em qualquer pasta
// node_modules, as cópias *.pre-startup-migration-*.bak e .openclaw-install-backups: o OpenClaw as
// refaz (npm/ são os pacotes dos plugins, que ele reinstala; restaurar pede internet).
// Falha vira alerta (ops/operacao/alerta.mjs); backup atrasado quem percebe é ops/operacao/vigia.mjs.
// Este arquivo não imprime nome nem conteúdo do que copia, só contagem e tamanho.
//
// Com BACKUP_S3_* no .env, o arquivo da noite também sobe para um bucket (ops/operacao/nuvem.mjs).
// Aí o BACKUP_DESTINO pode ser uma pasta local fora do repo: a cópia de fora é a do bucket.
//
// Uso:
//   node --env-file=.env ops/operacao/backup.mjs [--raiz <dir>]    sai com 2 se falhou, 1 sem BACKUP_DESTINO,
//                                                                  3 se só a cópia na nuvem falhou
//
// Restaurar, com o gateway parado: tar -xzf <arquivo> -C ~/.openclaw[-<perfil>]
// O banco: docker exec -i gustavo-banco-banco-1 pg_restore -U brain -d brain --clean < brain-banco.dump
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { alertar } from "./alerta.mjs";
import { configDaNuvem, enviarArquivo, podarNuvem } from "./nuvem.mjs";
import { diaDe } from "../comum/erros.mjs";

const MANTER_PADRAO = 14;
// npm/ são os pacotes dos plugins: 1,2 GB e 92 mil arquivos nesta máquina (medido em 10 out 2026), tudo reinstalável.
const FORA = ["cache", "tmp", "npm"];
// Dentro das pastas que vão: node_modules de plugin (extensions/<plugin>/node_modules chegou a 51 mil entradas
// na madrugada de 9 nov 2026, depois do `plugins update`), cópias de segurança que o OpenClaw cria ao atualizar
// e pasta de instalações antigas. Tudo reinstalável. Bancos, credentials/ (inclui creds.json.bak), agents/ e config ficam.
const EXCLUIR_DENTRO = ["node_modules", ".openclaw-install-backups", "*.pre-startup-migration-*.bak"];
const TEMPO_MS = 30 * 60 * 1000;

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
const sufixoDo = (perfil) => (perfil ? `-${perfil}` : "");
const padraoDe = (perfil) => new RegExp(`^openclaw${sufixoDo(perfil.replace(/[^A-Za-z0-9_-]/g, ""))}-\\d{4}-\\d{2}-\\d{2}\\.tgz$`);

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

function executarTar(args) {
  const r = spawnSync(tarDoSistema(), args, { encoding: "utf8", timeout: TEMPO_MS, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { status: r.status, stdout: r.stdout ?? "" };
}

export const NOME_DUMP = "brain-banco.dump";

// pg_dump do database brain para uma pasta temporária. Devolve a pasta (quem chama apaga); lança com causa fixa.
// `rodar(args)` roda o docker e devolve { status, stdout: Buffer }. Nada da saída é impresso.
export function despejarBanco({ container = "gustavo-banco-banco-1", rodar = (args) => spawnSync("docker", args, { timeout: TEMPO_MS, maxBuffer: 4 * 1024 * 1024 * 1024, windowsHide: true }) } = {}) {
  const r = rodar(["exec", container, "pg_dump", "-U", "brain", "-d", "brain", "--format=custom"]);
  if (r.status !== 0 || !r.stdout?.length) throw falha(`pg_dump do banco saiu com código ${r.status ?? "nenhum (docker ausente ou tempo esgotado)"}`);
  const pasta = mkdtempSync(join(tmpdir(), "brain-dump-"));
  writeFileSync(join(pasta, NOME_DUMP), r.stdout, { mode: 0o600 });
  return pasta;
}

// Causa em texto fixo: é ela que vai para o alerta. O resto do erro (caminho, saída do tar) não sai daqui.
const falha = (causa) => Object.assign(new Error(causa), { causaFixa: true });
const dentroDe = (pasta, caminho) => {
  const r = relative(pasta, caminho);
  return r === "" || (!r.startsWith("..") && !/^([A-Za-z]:|[\\/])/.test(r));
};

// Um backup. Devolve { arquivo, bytes, entradas, removidos }; lança com causa fixa se algo falhar,
// sem deixar arquivo pela metade com o nome final. `executar(args)` roda o tar e devolve { status, stdout }.
// `despejar`, quando vem, devolve a pasta com o dump do banco, que entra no mesmo .tgz.
export function fazerBackup({ raiz, estado, destino, perfil = "", manter = MANTER_PADRAO, agora = Date.now(), executar = executarTar, despejar = null }) {
  if (!existsSync(estado) || !statSync(estado).isDirectory()) throw falha("pasta de estado do OpenClaw não existe");
  // Destino que sumiu é disco desligado ou nuvem desmontada: criar a pasta esconderia isso.
  if (!existsSync(destino) || !statSync(destino).isDirectory()) throw falha("destino do backup não existe ou não é pasta");
  if (dentroDe(resolve(raiz), destino)) throw falha("destino do backup fica dentro do repositório");
  if (dentroDe(estado, destino)) throw falha("destino do backup fica dentro da pasta de estado");

  const entradas = readdirSync(estado).filter((n) => !FORA.includes(n)).map((n) => `./${n}`);
  if (!entradas.length) throw falha("pasta de estado do OpenClaw está vazia");
  const final = join(destino, `openclaw${sufixoDo(perfil)}-${diaDe(agora)}.tgz`);
  const parcial = final + ".parcial";
  let dump = null;
  try {
    // Banco sem dump também é falha: o backup da noite sairia sem o histórico.
    if (despejar) dump = despejar();
    // Qualquer aviso do tar (arquivo que não abriu) conta como falha: backup sem a credencial não serve.
    const feito = executar(["-czf", parcial, "-C", estado, ...EXCLUIR_DENTRO.map((p) => `--exclude=${p}`), ...entradas, ...(dump ? ["-C", dump, NOME_DUMP] : [])]);
    if (feito.status !== 0) throw falha(`tar saiu com código ${feito.status ?? "nenhum (tempo esgotado ou não encontrado)"}`);
    const lido = executar(["-tzf", parcial]);
    const quantas = lido.stdout.split("\n").filter(Boolean).length;
    if (lido.status !== 0 || !quantas) throw falha("o arquivo gerado não abre");
    const bytes = statSync(parcial).size;
    renameSync(parcial, final);
    // Só depois de um backup bom os velhos saem.
    const removidos = listarBackups(destino, perfil).slice(manter);
    for (const nome of removidos) rmSync(join(destino, nome), { force: true });
    return { arquivo: final, bytes, entradas: quantas, removidos: removidos.length };
  } catch (err) {
    rmSync(parcial, { force: true });
    throw err.causaFixa ? err : falha(`erro ao gravar o backup (${err.code ?? "sem código"})`);
  } finally {
    if (dump) rmSync(dump, { recursive: true, force: true });
  }
}

// Depois do backup local, a cópia no bucket (ops/operacao/nuvem.mjs) com a mesma retenção.
// Falha aqui não desfaz o local: vira alerta próprio e `nuvem: "falhou"` no resultado.
async function copiarParaNuvem({ raiz, ambiente, cfg, arquivo, agora, enviar, buscar }) {
  const nuvem = configDaNuvem(ambiente);
  if (!nuvem) return { nuvem: "desligada" };
  try {
    await enviarArquivo(nuvem, arquivo, { buscar });
    const removidosNuvem = await podarNuvem(nuvem, cfg.perfil, cfg.manter, { buscar });
    return { nuvem: "enviado", removidosNuvem };
  } catch (err) {
    const causa = err.causaFixa ? err.message : "erro inesperado";
    const email = await alertar(raiz, { chave: "backup-nuvem", assunto: `cópia do backup na nuvem falhou: ${causa}`, linhas: [`A cópia do backup noturno no bucket falhou: ${causa}.`, "O backup desta noite existe só na pasta local, nesta máquina.", "Rodar à mão: node --env-file=.env ops/operacao/backup.mjs"], agora, ambiente, enviar });
    return { nuvem: "falhou", causaNuvem: causa, emailNuvem: email };
  }
}

// O que o agendador chama: faz o backup e, se falhar, manda o alerta. Nunca lança.
export async function rodadaDoBackup({ raiz, ambiente = process.env, casa, agora = Date.now(), executar, enviar, despejar, buscar }) {
  const cfg = configDoBackup(ambiente, casa);
  if (!cfg) return { status: "sem-destino" };
  const container = ambiente.BRAIN_DB_CONTAINER?.trim() || undefined;
  try {
    const r = fazerBackup({ raiz, ...cfg, agora, executar, despejar: despejar ?? (ambiente.BRAIN_DB_URL?.trim() ? () => despejarBanco({ container }) : null) });
    return { status: "ok", ...r, ...(await copiarParaNuvem({ raiz, ambiente, cfg, arquivo: r.arquivo, agora, enviar, buscar })) };
  } catch (err) {
    const causa = err.causaFixa ? err.message : "erro inesperado";
    const email = await alertar(raiz, { chave: "backup", assunto: `backup noturno falhou: ${causa}`, linhas: [`Backup noturno falhou: ${causa}.`, "A pasta de estado do OpenClaw (sessão e credenciais) ficou sem a cópia desta noite.", "Rodar à mão: node --env-file=.env ops/operacao/backup.mjs"], agora, ambiente, enviar });
    return { status: "falhou", causa, email };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const i = process.argv.indexOf("--raiz");
  const raiz = resolve(i > 0 && process.argv[i + 1] ? process.argv[i + 1] : resolve(dirname(process.argv[1]), "..", ".."));
  const r = await rodadaDoBackup({ raiz });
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
