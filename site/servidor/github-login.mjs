// GitHub do Desenvolvedor pelo painel (passo de Configurações): o `gh` desta máquina entra na conta do dono pelo código de
// aparelho. O painel mostra o código, o dono cola em github.com/login/device e autoriza; nenhum token passa pela tela.
// O mesmo login do app de desktop (desktop/local/desenvolvedor.mjs), aqui com o `gh` do PATH e o GH_CONFIG_DIR do
// ambiente (ambienteGit): na VPS é o ~/.config/gh do serviço, no app é a pasta de dados dele.
// Só entra quando ainda não há login: trocar a conta que o Desenvolvedor já usa continua sendo coisa do terminal.
import { spawn } from 'node:child_process';
import { executar } from '../../ops/claude-code/proc.mjs';
import { ambienteGit } from '../../ops/claude-code/git-seguro.mjs';
import { erro } from '../../ops/comum/util.mjs';

export const PAGINA_DO_CODIGO = 'https://github.com/login/device';
const ESTADO_MS = 60_000, CODIGO_MS = 20_000, VALIDADE_MS = 15 * 60_000, ESPERA_MS = 25_000;
const FALHOU = 'O login do GitHub não terminou. Tente de novo.';

// "! One-time code (5BC6-5C40) copied to clipboard" (2.108) ou "First copy your one-time code: 5BC6-5C40".
export const codigoDoGh = (texto) => /one-time code\W*([A-Z0-9]{4}-[A-Z0-9]{4})/i.exec(String(texto))?.[1] ?? null;
// O gh nunca abre navegador aqui (o servidor não tem tela): o painel mostra o código e abre o GitHub num botão.
export const ambienteDoGh = (env, plataforma = process.platform) => ambienteGit({ GH_BROWSER: plataforma === 'win32' ? 'cmd /c rem' : 'true', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' }, env);

export function criarLoginGithub({ env = process.env, gerar = spawn, rodar = executar, agora = Date.now, validadeMs = VALIDADE_MS, codigoMs = CODIGO_MS } = {}) {
  let guardado = null; // { quando, valor }
  let atual = null; // { codigo, estado: 'esperando' | 'pronto' | 'falhou' | 'expirou', ouvintes, parar }

  async function estado({ forcar = false } = {}) {
    if (!forcar && guardado && agora() - guardado.quando < ESTADO_MS) return guardado.valor;
    let valor;
    try {
      const r = await rodar('gh', ['auth', 'status', '--hostname', 'github.com'], { ambiente: ambienteDoGh(env), tempo: 20_000 });
      const texto = `${r.stdout ?? ''}${r.stderr ?? ''}`;
      const conta = r.status === 0 ? (/account\s+([A-Za-z0-9-]{1,39})/.exec(texto)?.[1] ?? /as\s+([A-Za-z0-9-]{1,39})/.exec(texto)?.[1] ?? null) : null;
      valor = { gh: true, logado: r.status === 0, conta };
    } catch { valor = { gh: false, logado: false, conta: null }; } // sem o gh no PATH
    guardado = { quando: agora(), valor };
    return valor;
  }

  function mudar(novo) {
    if (!atual || atual.estado !== 'esperando') return;
    atual.estado = novo; clearTimeout(atual.relogio);
    for (const f of atual.ouvintes.splice(0)) f();
  }

  async function entrar() {
    if (atual?.estado === 'esperando' && atual.codigo) return { codigo: atual.codigo, url: PAGINA_DO_CODIGO };
    const e = await estado({ forcar: true });
    if (!e.gh) throw erro(409, 'O GitHub CLI (gh) não está instalado aqui.');
    if (e.logado) throw erro(409, 'O GitHub já está conectado.');
    const ambiente = ambienteDoGh(env);
    let p;
    try { p = gerar('gh', ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--skip-ssh-key', '--scopes', 'workflow'], { env: ambiente, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); }
    catch { throw erro(502, FALHOU); }
    const este = { codigo: null, estado: 'esperando', ouvintes: [], relogio: null };
    atual = este;
    // Sem autorizar em 15 minutos o código do GitHub vence: o processo sai e o passo volta ao começo.
    este.relogio = setTimeout(() => { if (atual === este) { mudar('expirou'); try { p.kill(); } catch { /* já saiu */ } } }, validadeMs);
    return new Promise((ok, falha) => {
      let saida = '';
      const desistir = setTimeout(() => { if (!este.codigo) { mudar('falhou'); try { p.kill(); } catch { /* já saiu */ } falha(erro(502, FALHOU)); } }, codigoMs);
      const ler = (d) => {
        saida = (saida + d).slice(-4000);
        const c = este.codigo ? null : codigoDoGh(saida);
        if (!c) return;
        este.codigo = c; clearTimeout(desistir);
        // O gh pode pedir Enter para "abrir o navegador": o GH_BROWSER não faz nada, e a espera segue.
        try { p.stdin.end('\n'); } catch { /* stdin fechado */ }
        ok({ codigo: c, url: PAGINA_DO_CODIGO });
      };
      p.stdout.on('data', ler); p.stderr.on('data', ler);
      p.on('error', () => { clearTimeout(desistir); mudar('falhou'); falha(erro(502, FALHOU)); });
      p.on('exit', async (codigo) => {
        clearTimeout(desistir);
        if (!este.codigo) { mudar('falhou'); return falha(erro(502, FALHOU)); }
        if (atual !== este || este.estado !== 'esperando') return;
        if (codigo !== 0) return mudar('falhou');
        // Entrou: o git passa a usar o gh para o push por https, como no app de desktop.
        try { await rodar('gh', ['auth', 'setup-git', '--hostname', 'github.com'], { ambiente, tempo: 20_000 }); } catch { /* o login vale; o push avisa se faltar */ }
        guardado = null;
        mudar('pronto');
      });
    });
  }

  // Espera longa: volta quando o estado muda, quando `esperaMs` passa ou quando a tela fecha (`sinal`).
  async function esperar({ sinal, esperaMs = ESPERA_MS } = {}) {
    const este = atual;
    if (!este) return { estado: 'nada' };
    if (este.estado === 'esperando') {
      await new Promise((ok) => {
        const fim = () => { clearTimeout(t); sinal?.removeEventListener?.('abort', fim); ok(); };
        const t = setTimeout(fim, esperaMs);
        este.ouvintes.push(fim);
        sinal?.addEventListener?.('abort', fim, { once: true });
      });
    }
    if (este.estado === 'pronto') { const e = await estado({ forcar: true }); return { estado: 'pronto', conta: e.conta }; }
    if (este.estado === 'esperando') return { estado: 'esperando' };
    return { estado: este.estado, erro: este.estado === 'expirou' ? 'O código venceu. Peça outro.' : FALHOU };
  }

  return { estado, entrar, esperar };
}
