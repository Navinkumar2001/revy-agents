// Login de uma conta do Claude pelo painel, sem terminal: `claude auth login --claudeai` com a pasta da conta e o
// stdin em pipe. O CLI imprime o link e "Paste code here if prompted >"; o código que o Gustavo cola no painel vai
// para o stdin (visto na 2.1.332 em 7 dez 2026). Um processo por conta, 10 min no máximo. O código não vai para log.
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { ambienteDoFilho } from '../../ops/claude-code/ambiente.mjs';
import { SEM_CHAVE } from '../../ops/claude-code/execucao.mjs';
import { BINARIO } from '../../ops/claude-code/login.mjs';
import { pastaDaConta } from '../../ops/claude-code/contas.mjs';

const VIDA = 10 * 60_000;
const LINK = /https:\/\/\S+(?=\s)/;
// O código do claude.ai é texto curto sem espaço (letras, números, #, -, _).
const CODIGO = /^[\x21-\x7e]{8,512}$/;
const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });

// `iniciar` é o spawn (o teste passa um processo falso). `espera`: quanto aguardar o link e a resposta ao código.
export function criarLoginClaude({ bin = BINARIO(), home = homedir(), env = process.env, iniciar = spawn, espera = { link: 30_000, codigo: 60_000 } } = {}) {
  const abertos = new Map(); // nome -> { filho, saida, fim, avisar:Set, relogio }

  // Com `so`, fecha só se o login aberto da conta ainda for aquele: um login antigo que termina não derruba o novo.
  function encerrar(nome, so) {
    const a = abertos.get(nome);
    if (!a || (so && a !== so)) return;
    abertos.delete(nome);
    clearTimeout(a.relogio);
    if (!a.fim) try { a.filho.kill(); } catch { /* já saiu */ }
  }

  // Resolve quando `pronto()` devolver algo; `pronto` pode lançar para recusar. Vence em `tempo` com a `falha`.
  function esperar(a, pronto, tempo, falha) {
    return new Promise((ok, nao) => {
      const conferir = () => {
        let v;
        try { v = pronto(); } catch (e) { sair(); return nao(e); }
        if (v) { sair(); ok(v); }
      };
      const relogio = setTimeout(() => { sair(); nao(falha); }, tempo);
      const sair = () => { clearTimeout(relogio); a.avisar.delete(conferir); };
      a.avisar.add(conferir);
      conferir();
    });
  }

  // Abre o login da conta e devolve { url }. Um login aberto antes para a mesma conta é encerrado.
  async function comecar(nome) {
    encerrar(nome);
    const ambiente = ambienteDoFilho(env);
    for (const k of SEM_CHAVE) delete ambiente[k];
    // A pessoal é o ~/.claude de sempre: com CLAUDE_CONFIG_DIR o CLI passaria a guardar o .claude.json em outro lugar.
    if (nome !== 'pessoal') ambiente.CLAUDE_CONFIG_DIR = pastaDaConta(nome, home);
    let filho;
    try { filho = iniciar(bin, ['auth', 'login', '--claudeai'], { env: ambiente, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false }); }
    catch { return Promise.reject(erro(502, 'Não consegui abrir o login do Claude na VPS.')); }
    const a = { filho, saida: '', fim: null, avisar: new Set() };
    a.relogio = setTimeout(() => encerrar(nome, a), VIDA);
    a.relogio.unref?.();
    const mudou = () => { for (const f of [...a.avisar]) f(); };
    const juntar = (p) => { if (a.saida.length < 65536) a.saida += p; mudou(); };
    filho.stdout?.on('data', juntar);
    filho.stderr?.on('data', juntar);
    filho.stdin?.on('error', () => {});
    filho.on('error', () => { a.fim = { status: null }; mudou(); });
    filho.on('close', (status) => { a.fim = { status }; mudou(); });
    abertos.set(nome, a);
    return esperar(a, () => {
      const m = a.saida.match(LINK);
      if (m) return { url: m[0] };
      if (a.fim) { encerrar(nome, a); throw erro(502, 'O Claude não mostrou o link de login.'); }
      return null;
    }, espera.link, erro(504, 'O Claude demorou para mostrar o link de login.')).catch((e) => { encerrar(nome, a); throw e; });
  }

  // Manda o código ao login aberto e espera o CLI terminar. Devolve { ok } (saiu com 0).
  async function codigo(nome, texto) {
    const a = abertos.get(nome);
    if (!a || a.fim) throw erro(409, 'O login dessa conta não está aberto. Clique em Entrar de novo.');
    const limpo = typeof texto === 'string' ? texto.trim() : '';
    if (!CODIGO.test(limpo)) throw erro(400, 'Código inválido: cole o código inteiro que o Claude mostrou.');
    a.filho.stdin.write(limpo + '\n');
    try {
      const fim = await esperar(a, () => a.fim, espera.codigo, erro(504, 'O Claude não respondeu ao código. Clique em Entrar de novo.'));
      return { ok: fim.status === 0 };
    } finally { encerrar(nome, a); }
  }

  return { comecar, codigo, encerrar, aberto: (nome) => abertos.has(nome) };
}
