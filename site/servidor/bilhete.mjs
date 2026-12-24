// A prova de que quem pede para entrar é a pessoa. Estar na mesma máquina não prova: um agente com terminal também fala com
// 127.0.0.1. A prova vem por onde ele não alcança, e aqui só chega o hash dela:
// - do app de desktop, pela entrada padrão do painel, que só o app escreve;
// - do terminal de quem manda no Docker, num arquivo do root do container (ops/docker/entrar.mjs);
// - da primeira subida do Docker, pelo ambiente do painel, enquanto ninguém entrou.
// E há o bilhete da volta do Google pelo app (desktop/google.mjs): nasce aqui, passa pelo navegador do computador e só abre junto do
// segredo que nunca saiu do app. Quem mandar de longe um endereço de entrar não recebe nada de volta; um programa nesta máquina poderia se
// passar pelo app, e por isso o navegador dos agentes não abre o endereço do Google (ops/claude-code/navegadores.mjs).
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BILHETE_MS, CODIGO_MS, hashDaProva, normalizarCodigo, novoBilhete } from '../../ops/docker/entrar.mjs';

// Por quanto tempo uma sessão aberta com bilhete ainda pode criar a senha da instalação.
export const RECENTE_MS = 5 * 60_000;
const HASH = /^[0-9a-f]{64}$/;

// { hash, quando } do arquivo, só se ele e a pasta são do root.
function doRoot(arquivo, uid) {
  try {
    const pasta = lstatSync(dirname(arquivo)), a = lstatSync(arquivo);
    if (pasta.uid !== uid || a.uid !== uid || !a.isFile()) return null;
    const hash = readFileSync(arquivo, 'utf8').trim();
    return HASH.test(hash) ? { hash, quando: a.mtimeMs } : null;
  } catch { return null; }
}
// "<hash>.<validade>", o que ops/docker/entrada.mjs põe no ambiente.
export function lerInicial(texto) {
  const [hash, validade] = String(texto ?? '').split('.');
  return HASH.test(hash) && Number(validade) > 0 ? { hash, validade: Number(validade) } : null;
}

// `dono()`: quem manda na instalação agora. `ninguemEntrou()`: nenhuma sessão foi aberta até hoje.
export function criarBilhetes({ agora = () => Date.now(), dono, pasta = null, inicial = null, ninguemEntrou = () => false, uid = 0 }) {
  const guardados = new Map(), usados = new Set(), subiu = agora(); // hash -> { pessoa, validade }
  const doApp = new Map(); // hash -> { pessoa, prova, para, validade }
  const doTerminal = (hash) => {
    if (usados.has(hash)) return null;
    const a = pasta && doRoot(join(pasta, 'bilhete'), uid);
    // O de antes desta subida não vale: este processo não sabe se ele já foi usado.
    if (a?.hash === hash && a.quando >= subiu) return { pessoa: dono(), validade: a.quando + BILHETE_MS };
    return inicial?.hash === hash && ninguemEntrou() ? { pessoa: dono(), validade: inicial.validade } : null;
  };
  return {
    guardar(hash) {
      if (typeof hash !== 'string' || !HASH.test(hash)) return;
      for (const [h, b] of guardados) if (b.validade <= agora()) guardados.delete(h);
      guardados.set(hash, { pessoa: dono(), validade: agora() + BILHETE_MS });
    },
    // `prova`: o hash do segredo do app.
    novoDoApp({ pessoa, prova, para }) {
      const bilhete = novoBilhete();
      for (const [h, b] of doApp) if (b.validade <= agora()) doApp.delete(h);
      doApp.set(hashDaProva(bilhete), { pessoa, prova, para, validade: agora() + BILHETE_MS });
      return bilhete;
    },
    // "<bilhete>.<segredo>": { pessoa, para } ou null. Com o segredo errado o bilhete se perde: ninguém tenta de novo com ele.
    usarDoApp(texto) {
      const [, bilhete, segredo] = /^([\w-]{43})\.([\w-]{43})$/.exec(texto ?? '') ?? [];
      if (!bilhete) return null;
      const hash = hashDaProva(bilhete), b = doApp.get(hash);
      doApp.delete(hash);
      return b && b.validade > agora() && b.prova === hashDaProva(segredo) ? { pessoa: b.pessoa, para: b.para } : null;
    },
    // A pessoa que o bilhete abre, ou null. Num passo só, sem esperar nada no meio: dois pedidos juntos não usam o mesmo.
    usar(bilhete) {
      if (typeof bilhete !== 'string' || !/^[\w-]{43}$/.test(bilhete)) return null;
      const hash = hashDaProva(bilhete), b = guardados.get(hash) ?? doTerminal(hash);
      guardados.delete(hash);
      if (!b?.pessoa || b.validade <= agora() || b.pessoa !== dono()) return null;
      usados.add(hash);
      return b.pessoa;
    },
  };
}

// O código de instalação. Vale o último pedido; quem confere se a conta já existe é a entrada.
export function criarCodigos({ agora = () => Date.now(), pasta, inicial = null, uid = 0 }) {
  return {
    confere(texto) {
      const a = doRoot(join(pasta, 'codigo'), uid), hash = hashDaProva(normalizarCodigo(texto));
      const ultimo = [a && { hash: a.hash, validade: a.quando + CODIGO_MS }, inicial].filter(Boolean).sort((x, y) => y.validade - x.validade)[0];
      return ultimo?.hash === hash && ultimo.validade > agora();
    },
  };
}
