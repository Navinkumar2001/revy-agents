// Canal WhatsApp das pessoas do registro (peça 3 da fase 2). Só vale com `whatsappAtivo(raiz)`. Todo envio do motor pelo WhatsApp passa por `enviarWhatsapp`. `BRAIN_WHATSAPP_SAIDA` é o transporte falso dos testes: só dentro de estado/ e nunca num .env.
// A forma do número que o WhatsApp usa para cada pessoa. Conta antiga de celular brasileiro segue
// identificada sem o nono dígito (+55 51 0000-0001), e o envio para a forma com 9 é aceito e não
// chega a ninguém (medido em 24 out 2026). O WhatsApp não diz qual forma existe, então o plugin
// anota a que chegou numa mensagem e o envio usa essa. Mora no estado do perfil, fora do repo.
import { execFile } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { moduloLigado } from "../comum/cliente.mjs";
import { ambienteComRaizes, scriptDoMotor } from "../comum/raizes.mjs";
import { gravarAtomico } from "../comum/util.mjs";
import { lerPessoas } from "../pessoas/pessoa.mjs";

export function formasDoNumero(numero) {
  const m = /^\+55(\d{2})9(\d{8})$/.exec(numero);
  return m ? [numero, `+55${m[1]}${m[2]}`] : [numero];
}

// ---- Forma do número ----

const arquivoDe = (estado) => join(estado, "whatsapp-numeros.json");

function ler(estado) {
  try { const d = JSON.parse(readFileSync(arquivoDe(estado), "utf8")); return d && typeof d === "object" ? d : {}; } catch { return {}; }
}

// Anota a forma de `remetente` se ela é uma das formas do número de alguém do cadastro. Devolve se mudou.
export function anotarNumero(estado, pessoas, remetente) {
  const r = String(remetente ?? "");
  if (!/^\+\d{10,15}$/.test(r)) return false;
  const numero = Object.values(pessoas ?? {}).map((p) => p?.numero).find((n) => typeof n === "string" && formasDoNumero(n).includes(r));
  if (!numero) return false;
  const atual = ler(estado);
  if ((atual[numero] ?? numero) === r) return false;
  const novo = { ...atual };
  if (r === numero) delete novo[numero]; else novo[numero] = r;
  gravarAtomico(arquivoDe(estado), JSON.stringify(novo, null, 2) + "\n");
  return true;
}

export function numeroParaEnvio(estado, numero) {
  return ler(estado)[numero] ?? numero;
}

// ---- Predicado e envio ----

const NUMERO = /^\+[1-9]\d{7,14}$/;

// Slugs com número no cadastro, na ordem do registro.
export function pessoasComWhatsapp(pessoas) {
  return Object.entries(pessoas ?? {})
    .filter(([, p]) => typeof p?.numero === "string" && NUMERO.test(p.numero))
    .map(([pessoa]) => pessoa);
}

// Lido a cada chamada: ligar o módulo ou cadastrar um número vale sem reiniciar o motor.
export function whatsappAtivo(raiz) {
  try {
    return moduloLigado("whatsapp", raiz) && pessoasComWhatsapp(lerPessoas(raiz)).length > 0;
  } catch {
    return false;
  }
}

const dentroDeEstado = (raiz, caminho) => {
  const rel = relative(resolve(raiz, "estado"), resolve(caminho));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

export async function enviarWhatsapp({ chat, conta }, texto, { raiz, env = process.env, executar = execFile } = {}) {
  const saida = env.BRAIN_WHATSAPP_SAIDA;
  if (saida) {
    const caminho = resolve(saida);
    if (!dentroDeEstado(raiz, caminho)) throw new Error("BRAIN_WHATSAPP_SAIDA fora de estado/");
    mkdirSync(dirname(caminho), { recursive: true });
    appendFileSync(caminho, JSON.stringify({ quando: new Date().toISOString(), chat, texto }) + "\n");
    return;
  }
  await new Promise((ok, falha) => {
    executar("bash", [scriptDoMotor("ops/agente/gateway.sh", { barra: true }), "message", "send", "--channel", "whatsapp", "--target", chat, "--message", texto, ...(conta ? ["--account", conta] : [])], { cwd: raiz, env: { ...ambienteComRaizes(raiz), BRAIN_CONFIG_GERAR: "0" }, timeout: 180_000 }, (err) => (err ? falha(err) : ok()));
  });
}
