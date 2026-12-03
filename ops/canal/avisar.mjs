#!/usr/bin/env node
// Manda um aviso ao tópico "Alertas" do grupo no Telegram. Quem chama é outro serviço (o servidor
// de prospecção da Lacerda), que roda este arquivo sem shell e sem --env-file, de outra pasta:
//   node <raiz do brain>/ops/canal/avisar.mjs "<título>" "<texto>"
// Por isso, como comando, ele carrega o .env do brain sozinho (sem sobrescrever o que já está no ambiente).
// Sai 0 se enviou, 1 se não; na falha, uma linha curta no stderr.
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { enviarTelegram, configDoTelegram } from "./telegram.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";
import { raizDoWorkspace } from "../comum/raizes.mjs";

// Devolve { ok: true } ou { ok: false, erro }: "entrada-invalida" (texto vazio), "sem-telegram"
// (sem token, dono ou tópico alertas) ou "falhou" (o Telegram recusou ou a rede caiu; `detalhe` leva a
// causa, sem o token). Nunca lança.
export async function avisar({ titulo = "", texto } = {}, { env = process.env, buscar = fetch, pessoas = {} } = {}) {
  if (typeof texto !== "string" || !texto.trim()) return { ok: false, erro: "entrada-invalida" };
  const cfg = configDoTelegram(env, pessoas);
  if (!cfg || cfg.grupo == null || cfg.topicos?.alertas == null) return { ok: false, erro: "sem-telegram" };
  const corpo = titulo ? `${titulo}\n\n${texto}` : texto;
  try {
    await enviarTelegram(cfg, { para: "alertas", texto: corpo }, { buscar });
    return { ok: true };
  } catch (err) {
    // a mensagem do enviarTelegram não leva o token
    return { ok: false, erro: "falhou", detalhe: err.message };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const raiz = raizDoWorkspace();
  const arquivoEnv = resolve(raiz, ".env");
  if (existsSync(arquivoEnv)) {
    // loadEnvFile não sobrescreve variável já definida no ambiente
    try {
      process.loadEnvFile(arquivoEnv);
    } catch {
      // .env ilegível: segue com o ambiente que veio
    }
  }
  let pessoas = {};
  try {
    pessoas = lerPessoas(raiz);
  } catch {
    // pessoas.json ilegível: cai em sem-telegram
  }
  const [titulo, texto] = process.argv.slice(2);
  const r = await avisar({ titulo, texto }, { pessoas });
  if (!r.ok) console.error(`avisar: ${r.erro}${r.detalhe ? ` (${r.detalhe.replace(/\s+/g, " ")})` : ""}`);
  process.exit(r.ok ? 0 : 1);
}
