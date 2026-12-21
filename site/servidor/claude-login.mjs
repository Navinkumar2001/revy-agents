// Login de uma conta do Claude pelo painel, sem terminal: `claude auth login --claudeai` com a pasta da conta e o
// stdin em pipe. O CLI imprime o link e "Paste code here if prompted >"; o código que o dono cola no painel vai
// para o stdin (visto na 2.1.332 em 7 dez 2026). Um processo por conta, 10 min no máximo. O código não vai para log.
// No PC da pessoa (app de desktop, instalação local) o navegador alcança o callback em localhost do CLI: o login termina
// sozinho, sem código, e o CLI sai com 0. `esperarFim` é para esse caso. O resultado fica um tempo guardado para quem
// chegar atrasado: um `codigo` colado depois devolve o mesmo sucesso.
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { ambienteDoFilho } from '../../ops/claude-code/ambiente.mjs';
import { SEM_CHAVE } from '../../ops/claude-code/execucao.mjs';
import { BINARIO } from '../../ops/claude-code/login.mjs';
import { pastaDaConta } from '../../ops/claude-code/contas.mjs';

const VIDA = 10 * 60_000;
// Depois que o CLI sai, o resultado fica guardado por este tempo.
const GRACA = 2 * 60_000;
const LINK = /https:\/\/\S+(?=\s)/;
// O código do claude.ai é texto curto sem espaço (letras, números, #, -, _).
const CODIGO = /^[\x21-\x7e]{8,512}$/;
const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });

// `iniciar` é o spawn (o teste passa um processo falso). `espera`: quanto aguardar o link e a resposta ao código.
export function criarLoginClaude({ bin = BINARIO(), home = homedir(), env = process.env, iniciar = spawn, espera = { link: 30_000, codigo: 60_000, fim: 50_000 } } = {}) {
  const abertos = new Map(); // nome -> { filho, saida, fim, fechado, avisar:Set, relogio }
  const fechado = () => erro(409, 'O login dessa conta não está aberto. Clique em Entrar de novo.');

  // Com `so`, fecha só se o login aberto da conta ainda for aquele: um login antigo que termina não derruba o novo.
  function encerrar(nome, so) {
    const a = abertos.get(nome);
    if (!a || (so && a !== so)) return;
    abertos.delete(nome);
    clearTimeout(a.relogio);
    a.fechado = true;
    if (!a.fim) try { a.filho.kill(); } catch { /* já saiu */ }
    for (const f of [...a.avisar]) f();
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
    // Saiu (sozinho ou depois do código): o resultado fica GRACA para quem perguntar depois, e então o login fecha.
    const terminou = (status) => {
      if (a.fim) return;
      a.fim = { status };
      clearTimeout(a.relogio);
      a.relogio = setTimeout(() => encerrar(nome, a), GRACA);
      a.relogio.unref?.();
      mudou();
    };
    filho.on('error', () => terminou(null));
    filho.on('close', (status) => terminou(status));
    abertos.set(nome, a);
    return esperar(a, () => {
      const m = a.saida.match(LINK);
      if (m) return { url: m[0] };
      if (a.fim) { encerrar(nome, a); throw erro(502, 'O Claude não mostrou o link de login.'); }
      return null;
    }, espera.link, erro(504, 'O Claude demorou para mostrar o link de login.')).catch((e) => { encerrar(nome, a); throw e; });
  }

  // Manda o código ao login aberto e espera o CLI terminar. Devolve { ok } (saiu com 0). Se o CLI já saiu sozinho
  // com 0, o login está feito e o código nem vai: devolve o mesmo sucesso.
  async function codigo(nome, texto) {
    const a = abertos.get(nome);
    if (!a) throw fechado();
    if (a.fim) { if (a.fim.status === 0) return { ok: true }; throw fechado(); }
    const limpo = typeof texto === 'string' ? texto.trim() : '';
    if (!CODIGO.test(limpo)) throw erro(400, 'Código inválido: cole o código inteiro que o Claude mostrou.');
    a.filho.stdin.write(limpo + '\n');
    try {
      const fim = await esperar(a, () => a.fim, espera.codigo, erro(504, 'O Claude não respondeu ao código. Clique em Entrar de novo.'));
      return { ok: fim.status === 0 };
    } catch (e) { encerrar(nome, a); throw e; }
  }

  // Espera o CLI sair sem código, até `tempo` ms. Devolve { ok } (saiu com 0) ou null se o tempo venceu com o login
  // ainda aberto (quem chama pergunta de novo). Login fechado, ou trocado por outro no meio, é 409.
  async function esperarFim(nome, tempo = espera.fim) {
    const a = abertos.get(nome);
    if (!a) throw fechado();
    const venceu = new Error('venceu');
    try {
      const fim = await esperar(a, () => { if (a.fim) return a.fim; if (a.fechado) throw fechado(); return null; }, tempo, venceu);
      return { ok: fim.status === 0 };
    } catch (e) { if (e === venceu) return null; throw e; }
  }

  // Aberto: o CLI ainda espera (link no ar ou código a caminho). O que já saiu só guarda o resultado.
  return { comecar, codigo, esperarFim, encerrar, aberto: (nome) => abertos.has(nome) && !abertos.get(nome).fim };
}
