// Quanto um `npm install` já andou, para a barra da tela "preparando". O npm não diz bytes nem porcentagem; com
// --loglevel=silly ele diz em que fase está e cada pacote que terminou de baixar. Daí sai uma fração honesta:
//
//   resolver   (placeDep por pacote escolhido)     0    → 0,12   sem total conhecido: anda devagar, nunca chega ao fim
//   baixar     (fetch de cada .tgz terminado)       0,12 → 0,95   o pacote principal pesa `pesoDaRaiz` dessa faixa
//   scripts    (info run)                           0,95
//
// `fracao` é o mínimo que já andou de verdade; `teto` é até onde a tela pode adiantar sozinha antes do próximo marco.
import { spawn } from "node:child_process";
import { statSync } from "node:fs";

const RESOLVER = 0.12;
const SCRIPTS = 0.95;
const arredondar = (x) => Math.round(x * 1000) / 1000;

// Devolve `ler(linha)`: { fracao, teto } quando a fração ou o teto mudam, senão null. `raiz` é o nome do pacote pedido
// (openclaw, @anthropic-ai/claude-code). `aoComecarA(nome)` avisa quando o npm começa a extrair um pacote.
export function leitorDoNpm({ raiz, pesoDaRaiz = 0.45, aoComecarA = () => {} } = {}) {
  let fase = "inicio", raizBaixada = false, baixados = 0, total = 0;
  const escolhidos = new Set();
  let ultimo = null;
  const raizNaUrl = `/${raiz}/-/`;

  const calcular = () => {
    if (fase === "inicio") return { fracao: 0, teto: RESOLVER };
    if (fase === "resolver") return { fracao: RESOLVER * (escolhidos.size / (escolhidos.size + 150)), teto: RESOLVER };
    if (fase === "scripts") return { fracao: SCRIPTS, teto: 0.99 };
    const outros = Math.max(1, total - 1);
    const feito = (raizBaixada ? pesoDaRaiz : 0) + (1 - pesoDaRaiz) * Math.min(1, baixados / outros);
    const teto = raizBaixada ? SCRIPTS : RESOLVER + (SCRIPTS - RESOLVER) * (pesoDaRaiz + (1 - pesoDaRaiz) * Math.min(1, baixados / outros));
    return { fracao: RESOLVER + (SCRIPTS - RESOLVER) * feito, teto };
  };

  return (linha) => {
    const l = String(linha).trim();
    let m;
    if ((m = /^npm silly placeDep (\S+) (\S+) OK\b/.exec(l))) {
      if (fase === "inicio" || fase === "resolver") { fase = "resolver"; escolhidos.add(`${m[1]} ${m[2]}`); }
    } else if (/^npm silly (reify|tarball)\b/.test(l)) {
      if (fase === "inicio" || fase === "resolver") { fase = "baixar"; total = escolhidos.size; }
      if ((m = /^npm silly tarball no local data for (.+?)@(?:https?:|file:)/.exec(l))) aoComecarA(m[1]);
    } else if ((m = /^npm http fetch GET 2\d\d (\S+\.tgz)\b/.exec(l))) {
      if (fase !== "baixar") { if (fase === "scripts") return null; fase = "baixar"; total ||= escolhidos.size; }
      if (m[1].includes(raizNaUrl)) raizBaixada = true;
      else baixados++;
    } else if (/^npm info run\b/.test(l)) {
      fase = "scripts";
    } else return null;
    const agora = calcular();
    const novo = { fracao: arredondar(agora.fracao), teto: arredondar(agora.teto) };
    if (ultimo && novo.fracao <= ultimo.fracao && novo.teto === ultimo.teto) return null;
    // A fração nunca volta (um teto menor que a fração já dada também não).
    if (ultimo) { novo.fracao = Math.max(novo.fracao, ultimo.fracao); novo.teto = Math.max(novo.teto, novo.fracao); }
    ultimo = novo;
    return novo;
  };
}

// Linhas de log do npm (não são o erro): ficam fora do stderr que vira mensagem.
const LOG = /^npm (silly|verbose|http|timing|info|notice)\b/;

// Um `executar` para o rodarNpm/instalarRuntime do motor que roda o npm sem travar o processo, com o log silly, e manda
// cada linha para `aoLinha`. Devolve promessa de { status, stderr } (stderr sem o log, até 8000 caracteres).
export function npmQueConta(aoLinha, { gerar = spawn } = {}) {
  return (node, args, opcoes = {}) => new Promise((ok) => {
    let filho;
    try {
      filho = gerar(node, [...args, "--loglevel=silly"], { cwd: opcoes.cwd, shell: false, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) { ok({ status: 1, stderr: String(e?.message ?? e) }); return; }
    let resto = "", stderr = "";
    const linha = (l) => {
      if (!l.trim()) return;
      try { aoLinha(l); } catch { /* a barra não derruba a instalação */ }
      if (!LOG.test(l.trim()) && stderr.length < 8000) stderr += `${l}\n`;
    };
    filho.stderr.setEncoding("utf8");
    filho.stderr.on("data", (p) => {
      resto += p;
      const linhas = resto.split(/\r?\n/);
      resto = linhas.pop();
      for (const l of linhas) linha(l);
    });
    filho.on("error", (e) => ok({ status: 1, stderr: `${stderr}${e.message}\n` }));
    filho.on("close", (status) => { linha(resto); ok({ status, stderr }); });
  });
}

// Fração de um arquivo que cresce enquanto o npm baixa (o binário do Claude Code: um arquivo só, de ~300 MB, que o npm
// extrai enquanto baixa). `esperado`: o tamanho final em bytes. Devolve o tamanho lido de 0 a 1, ou null se não há arquivo.
export function fracaoDoArquivo(arquivo, esperado, { tamanho = (a) => statSync(a).size } = {}) {
  if (!(esperado > 0)) return null;
  let t;
  try { t = tamanho(arquivo); } catch { return null; }
  return Math.max(0, Math.min(1, t / esperado));
}
