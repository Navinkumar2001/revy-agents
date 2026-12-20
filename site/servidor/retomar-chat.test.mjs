// Retomar depois de reiniciar, no chat comum (retomar-chat.mjs). As unidades com motores falsos e, no fim, o reinício de verdade:
// um painel filho recebe a mensagem, morre com SIGKILL no meio do turno e outro painel sobe na mesma raiz. Agente de id
// inventado: a regra vale para qualquer agente, inclusive os criados depois.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { AVISO_INTERROMPIDO, MOTIVO_DE_NOVO, MOTIVO_VELHO, NOTA_REINICIO, PARADO, PEDIDO_CONTINUAR, criarRetomada, criarTurnosEmCurso, notaDoReinicio, pedidoDeContinuar } from './retomar-chat.mjs';
import { lerTurnoNoGateway } from '../../ops/agente/turno-no-gateway.mjs';
import { lerPassos, lerTurnoAtual, registrarPasso } from '../../ops/agente/passos.mjs';
import { arquivoPessoas } from '../../ops/comum/caminhos.mjs';
import { definirSenha } from '../../ops/pessoas/senha.mjs';
import { criarServidor } from './server.mjs';
import { comandoDoCli, criarAgente, reiniciarSondaDoScope } from './agente.mjs';
import { juntar, novoPassos } from '../publico/passos.mjs';
import { criarClaudeCode } from './claude-code.mjs';

const CONVERSA = '3e1f5a9c-7b2d-4c8e-a1f3-9d8c7b6a5e4f';
const AGENTE = 'zx-retoma-42';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function pasta(t, prefixo = 'retoma-') {
  const p = mkdtempSync(join(tmpdir(), prefixo));
  t.after(() => rmSync(p, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return p;
}
// Um pid que já morreu: o de um node que acabou.
async function pidMorto() {
  const f = spawn(process.execPath, ['-e', '']);
  await new Promise((r) => f.on('exit', r));
  return f.pid;
}

// ---------- o banco do gateway ----------
function bancoDoGateway(estado, entrada) {
  const dir = join(estado, 'agents', entrada, 'agent');
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'openclaw-agent.sqlite'));
  db.exec(`create table if not exists session_windows (session_id text primary key, session_key text not null, status text, started_at integer, created_at integer not null, updated_at integer not null);
           create table if not exists transcript_events (session_id text not null, seq integer not null, event_json text, created_at integer not null, event_zstd blob, primary key (session_id, seq));`);
  return {
    janela: (status, comecou) => db.prepare('insert or replace into session_windows values (?, ?, ?, ?, ?, ?)').run(CONVERSA, `agent:${entrada}:explicit:${CONVERSA}`, status, comecou, comecou - 1000, Date.now()),
    evento: (seq, quando, message) => db.prepare('insert into transcript_events (session_id, seq, event_json, created_at) values (?, ?, ?, ?)').run(CONVERSA, seq, JSON.stringify({ type: 'message', message }), quando),
    fechar: () => db.close(),
  };
}
const ler = (estado, entrada, desde) => lerTurnoNoGateway({ estado, entrada, conversa: CONVERSA, desde, abrir: (a) => new DatabaseSync(a, { readOnly: true }), descomprimir: () => Buffer.alloc(0) });

test('gateway: rodando, pronto com a última fala, perdido (cortado ou parado numa tool), não começou e sem registro', (t) => {
  const estado = pasta(t), entrada = `ana--${AGENTE}`, desde = 1_000_000;
  assert.equal(ler(estado, entrada, desde).estado, 'sem-registro');
  const g = bancoDoGateway(estado, entrada);
  g.janela('done', desde - 60_000);
  assert.equal(ler(estado, entrada, desde).estado, 'nao-comecou', 'a rodada que existe é a de antes do turno');
  g.janela('running', desde + 40_000);
  assert.equal(ler(estado, entrada, desde).estado, 'rodando');
  g.evento(1, desde + 41_000, { role: 'user', content: 'oi' });
  g.evento(2, desde + 42_000, { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'text', text: 'Vou ler.' }, { type: 'toolCall' }] });
  g.janela('killed', desde + 40_000);
  assert.deepEqual(ler(estado, entrada, desde), { estado: 'perdido', status: 'killed' });
  g.janela('done', desde + 40_000);
  assert.equal(ler(estado, entrada, desde).estado, 'perdido', 'a última fala chamou tool: não é resposta');
  g.evento(3, desde + 50_000, { role: 'assistant', stopReason: 'stop', provider: 'opencode-go', model: 'deepseek-v4.1-flash', content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'Pronto: li tudo.' }] });
  assert.deepEqual(ler(estado, entrada, desde), { estado: 'pronto', texto: 'Pronto: li tudo.', modelo: 'opencode-go/deepseek-v4.1-flash' });
  assert.equal(ler(estado, '../fora', desde).estado, 'sem-registro', 'entrada torta não monta caminho');
  g.fechar();
});

// ---------- o CLI do gateway fora do cgroup do painel ----------
test('CLI do turno do chat: na VPS roda num scope próprio (sobrevive ao painel); sem unidade, fora do linux ou sem systemd, direto', () => {
  const args = ['gateway.sh', 'agent', '--message', 'segredo do dono'];
  const env = { XDG_RUNTIME_DIR: '/run/user/1000' };
  reiniciarSondaDoScope();
  const r = comandoDoCli({ bash: '/bin/bash', args, unidade: 'brain-chat-1', env, plataforma: 'linux', temSystemdRun: true, sondar: () => true });
  assert.equal(r.comando, 'systemd-run');
  assert.deepEqual(r.args, ['--user', '--scope', '--quiet', '--collect', '--unit=brain-chat-1', '--description=brain-chat', '--', '/bin/bash', ...args], 'a descrição é fixa: a mensagem não vai ao journal');
  for (const caso of [{ unidade: null }, { plataforma: 'win32' }, { temSystemdRun: false }, { env: {} }]) {
    assert.deepEqual(comandoDoCli({ bash: 'bash', args, unidade: 'brain-chat-1', env, plataforma: 'linux', temSystemdRun: true, sondar: () => true, ...caso }), { comando: 'bash', args });
  }
  reiniciarSondaDoScope();
  assert.deepEqual(comandoDoCli({ bash: 'bash', args, unidade: 'brain-chat-1', env, plataforma: 'linux', temSystemdRun: true, sondar: () => false }), { comando: 'bash', args }, 'systemd-run recusado: direto, como antes');
  reiniciarSondaDoScope();
});

// ---------- a tela: o turno retomado não pisca ----------
test('tela: a retomada vira uma linha nos passos e o início do envio de novo não apaga o que já andou', () => {
  const e = juntar(novoPassos(), [{ tipo: 'inicio', t: 100 }, { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Lendo arquivos', ok: true }, { tipo: 'fim', ok: false }, { tipo: 'retomada', modo: 'retomou' }, { tipo: 'inicio', t: 900 }, { tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Editando arquivos' }]);
  assert.deepEqual(e.passos.map((p) => p.rotulo ?? p.reinicio), ['Lendo arquivos', 'retomou', 'Editando arquivos']);
  assert.equal(e.t0, 100, 'o relógio conta do começo do turno');
  assert.equal(e.fim, false);
  const s = juntar(novoPassos(), [{ tipo: 'inicio', t: 1 }, { tipo: 'retomada', modo: 'seguiu' }, { tipo: 'passo', fase: 'fim', id: 'c', rotulo: 'Lendo arquivos', ok: true }]);
  assert.deepEqual(s.passos.map((p) => p.rotulo ?? p.reinicio), ['seguiu', 'Lendo arquivos']);
  const outro = juntar(s, [{ tipo: 'inicio', t: 5 }]);
  assert.deepEqual(outro.passos, [], 'sem retomada antes, um início novo é outro turno');
});

// ---------- o arquivo do turno em curso ----------
test('turnos em curso: o do painel vivo não é órfão, o de pid morto é; arquivo torto sai; fechar apaga', async (t) => {
  const dir = pasta(t), morto = await pidMorto();
  const vivo = criarTurnosEmCurso({ pasta: dir }).abrir({ motor: 'openclaw', dono: 'ana', conversa: CONVERSA, texto: 'oi', desde: 1 });
  const caido = criarTurnosEmCurso({ pasta: dir, pid: morto }).abrir({ motor: 'claude-code', dono: 'ana', conversa: CONVERSA.replace('3e', '4e'), texto: 'faz', desde: 2 });
  writeFileSync(join(dir, '00000000-0000-4000-8000-000000000000.json'), '{torto');
  const orfaos = criarTurnosEmCurso({ pasta: dir }).orfaos();
  assert.deepEqual(orfaos.map((o) => o.id), [caido.id]);
  assert.equal(existsSync(join(dir, '00000000-0000-4000-8000-000000000000.json')), false);
  caido.atualizar({ meio: [{ id: 'm1', texto: 'e isso', lida: false }] });
  assert.deepEqual(JSON.parse(readFileSync(join(dir, `${caido.id}.json`), 'utf8')).meio, [{ id: 'm1', texto: 'e isso', lida: false }]);
  vivo.fechar(); caido.fechar();
  assert.deepEqual(readdirSync(dir), []);
});

// ---------- a retomada com motores falsos ----------
async function retomadaCom(t, turno, extra = {}) {
  const dir = pasta(t), morto = await pidMorto();
  criarTurnosEmCurso({ pasta: dir, pid: morto }).abrir({ dono: 'ana', conversa: CONVERSA, agente: AGENTE, texto: 'resume o relatório', desde: Date.now() - 5000, comecou: Date.now() - 5000, ...turno });
  const gravados = [], rodados = [], marcas = [], parados = [];
  const r = criarRetomada({
    turnos: criarTurnosEmCurso({ pasta: dir }), esperar: () => esperar(5),
    lerGateway: extra.lerGateway ?? (async () => ({ estado: 'perdido' })),
    rodar: async (tt, o) => { rodados.push([tt, o]); return extra.rodar ? extra.rodar(tt, o, rodados.length) : { mensagem: 'continuei', modelo: 'm' }; },
    gravar: async (tt, res) => { gravados.push([tt, res]); },
    marcar: (tt, modo, lidas) => marcas.push([modo, lidas]),
    pararUnidade: async (u) => parados.push(u),
    log: () => {}, ...extra.opcoes,
  });
  return { r, dir, gravados, rodados, marcas, parados };
}

test('OpenClaw: o gateway seguiu e acabou sozinho; a resposta dele vai para a conversa, sem rodar de novo', async (t) => {
  let leituras = 0;
  const { r, dir, gravados, rodados, marcas } = await retomadaCom(t, { motor: 'openclaw', entrada: `ana--${AGENTE}`, escolha: { modelo: 'opencode-go/deepseek-v4.1-flash' }, unidade: 'brain-chat-x' }, {
    lerGateway: async () => (++leituras < 3 ? { estado: 'rodando' } : { estado: 'pronto', texto: 'O relatório diz X.', modelo: 'opencode-go/deepseek-v4.1-flash' }),
  });
  assert.deepEqual(r.andamento('ana').map((a) => [a.conversa, a.texto, a.agente, a.retomando, a.modelo]), [[CONVERSA, 'resume o relatório', AGENTE, true, 'opencode-go/deepseek-v4.1-flash']]);
  assert.equal(r.ocupada('ana', CONVERSA.toUpperCase()), true);
  await r.retomar();
  assert.equal(rodados.length, 0);
  assert.deepEqual(marcas, [['seguiu', []]]);
  assert.equal(gravados[0][1].mensagem, 'O relatório diz X.');
  assert.equal(gravados[0][1].recuperada, true);
  assert.deepEqual(r.andamento('ana'), []);
  assert.deepEqual(readdirSync(dir), [], 'o arquivo do turno sai quando a troca foi gravada');
});

test('OpenClaw: o gateway cortou o turno; roda de novo na mesma conversa com a nota e um scope novo', async (t) => {
  const { r, gravados, rodados, marcas } = await retomadaCom(t, { motor: 'openclaw', escolha: {} }, { lerGateway: async () => ({ estado: 'perdido', status: 'killed' }) });
  await r.retomar();
  assert.equal(rodados.length, 1);
  assert.equal(rodados[0][1].nota, NOTA_REINICIO);
  assert.match(rodados[0][1].unidade, /^brain-chat-[0-9a-f-]{36}$/);
  assert.deepEqual(marcas, [['retomou', []]]);
  assert.equal(gravados[0][1].mensagem, 'continuei');
});

test('Claude Code: roda de novo com a nota; as do meio que ele não leu vão na nota e todas entram na conversa como lidas', async (t) => {
  const meio = [{ id: 'm1', texto: 'olha o anexo também', anexos: [], quando: 10, lida: true }, { id: 'm2', texto: 'e manda curto', anexos: [], quando: 20, lida: false }];
  const { r, gravados, rodados, marcas } = await retomadaCom(t, { motor: 'claude-code', modelo: 'claude-code', meio }, {
    rodar: (tt, o) => ({ mensagem: 'feito', noMeio: o.meioAntes.map(({ id, texto, quando }) => ({ id, texto, quando })) }),
  });
  await r.retomar();
  const o = rodados[0][1];
  assert.equal(o.nota, notaDoReinicio(meio));
  assert.match(o.nota, /e manda curto/);
  assert.doesNotMatch(o.nota, /olha o anexo/, 'a que ele já leu está na sessão');
  assert.deepEqual(o.meioAntes.map((m) => [m.id, m.lida]), [['m1', true], ['m2', true]]);
  assert.deepEqual(marcas, [['retomou', ['m2']]], 'a tela sobe a que entra pela nota');
  assert.deepEqual(gravados[0][1].noMeio.map((m) => m.id), ['m1', 'm2']);
});

test('não deu: agente apagado vira aviso com Continuar, que leva as do meio não lidas; nada se perde', async (t) => {
  const meio = [{ id: 'm2', texto: 'e manda curto', lida: false }];
  const { r, gravados } = await retomadaCom(t, { motor: 'claude-code', meio }, { rodar: () => { throw Object.assign(new Error('Esse agente não existe mais.'), { status: 404 }); } });
  await r.retomar();
  const res = gravados[0][1];
  assert.equal(res.interrompido, true);
  assert.equal(res.mensagem, `${AVISO_INTERROMPIDO}\n\nEsse agente não existe mais.`);
  assert.equal(res.continuar, pedidoDeContinuar(meio));
  assert.match(res.continuar, new RegExp(`^${PEDIDO_CONTINUAR}[\\s\\S]*e manda curto$`));
  assert.deepEqual(res.noMeio, meio);
});

test('não roda de novo o turno de um painel que caiu de novo retomando, nem o de muito tempo atrás', async (t) => {
  const a = await retomadaCom(t, { motor: 'openclaw', retomadas: 2 });
  await a.r.retomar();
  assert.equal(a.rodados.length, 0);
  assert.match(a.gravados[0][1].mensagem, new RegExp(MOTIVO_DE_NOVO));
  const b = await retomadaCom(t, { motor: 'claude-code', comecou: Date.now() - 2 * 3600_000 });
  await b.r.retomar();
  assert.equal(b.rodados.length, 0);
  assert.match(b.gravados[0][1].mensagem, new RegExp(MOTIVO_VELHO));
});

test('gateway ainda subindo (503): espera e tenta de novo', async (t) => {
  const { r, gravados, rodados } = await retomadaCom(t, { motor: 'openclaw' }, {
    rodar: (tt, o, n) => { if (n < 3) throw Object.assign(new Error('O agente está iniciando.'), { status: 503 }); return { mensagem: 'agora foi' }; },
  });
  await r.retomar();
  assert.equal(rodados.length, 3);
  assert.equal(gravados[0][1].mensagem, 'agora foi');
});

test('Parar com o gateway ainda rodando: o scope do CLI é parado (o CLI aborta o turno) e a conversa fica com o parado', async (t) => {
  const { r, gravados, rodados, parados } = await retomadaCom(t, { motor: 'openclaw', unidade: 'brain-chat-u1' }, { lerGateway: async () => ({ estado: 'rodando' }) });
  const indo = r.retomar();
  await esperar(20);
  assert.equal(r.cancelar('ana', CONVERSA), true);
  await indo;
  assert.deepEqual(parados, ['brain-chat-u1']);
  assert.equal(rodados.length, 0);
  assert.equal(gravados[0][1].mensagem, PARADO);
});

// ---------- passos: o turno retomado é um só ----------
test('passos: a página que abre depois da retomada vê o turno inteiro, de antes e de depois do reinício', (t) => {
  const estado = pasta(t);
  registrarPasso(estado, CONVERSA, { tipo: 'inicio' }, { segredos: [] });
  registrarPasso(estado, CONVERSA, { tipo: 'passo', fase: 'fim', id: 'a', rotulo: 'Lendo arquivos', ok: true }, { segredos: [] });
  registrarPasso(estado, CONVERSA, { tipo: 'fim', ok: false }, { segredos: [] }); // o gateway fechou o turno cortado
  registrarPasso(estado, CONVERSA, { tipo: 'retomada', modo: 'retomou' }, { segredos: [] });
  registrarPasso(estado, CONVERSA, { tipo: 'inicio' }, { segredos: [] });
  registrarPasso(estado, CONVERSA, { tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Editando arquivos' }, { segredos: [] });
  assert.deepEqual(lerTurnoAtual(estado, CONVERSA).eventos.map((e) => e.tipo), ['inicio', 'passo', 'fim', 'retomada', 'inicio', 'passo']);
  registrarPasso(estado, CONVERSA, { tipo: 'fim', ok: true }, { segredos: [] });
  assert.deepEqual(lerTurnoAtual(estado, CONVERSA).eventos, [], 'acabou: não há o que retomar');
});

// ---------- o reinício de verdade ----------
const PAINEL_QUE_CAI = fileURLToPath(new URL('./teste/painel-que-cai.mjs', import.meta.url));
function raizDoTeste(t) {
  const raiz = pasta(t, 'retoma-raiz-'), estado = join(raiz, 'openclaw');
  mkdirSync(join(raiz, 'config'), { recursive: true }); mkdirSync(join(raiz, 'estado'), { recursive: true }); mkdirSync(estado, { recursive: true });
  writeFileSync(arquivoPessoas(raiz), JSON.stringify({ ana: { dono: true } }));
  writeFileSync(join(raiz, 'config', 'cliente.json'), JSON.stringify({ terminal: true }));
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: { [AGENTE]: { nome: 'Retoma', personagem: 'ideias', faz: 'Testa o reinício.', instrucoes: '', contas: [] } } }));
  mkdirSync(join(raiz, 'privado', 'ana', 'agentes', AGENTE), { recursive: true });
  writeFileSync(join(raiz, 'privado', 'ana', 'agentes', AGENTE, 'AGENTE.md'), '# Retoma\n');
  writeFileSync(join(raiz, 'MEMORY.md'), '# F\n');
  definirSenha(raiz, 'ana', 'senha-da-ana-123');
  return { raiz, estado };
}
async function entrar(url) {
  const r = await fetch(url + '/entrar', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ usuario: 'ana', senha: 'senha-da-ana-123' }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const { csrf } = await (await fetch(url + '/api/agente', { headers: { cookie } })).json();
  return {
    get: async (rota) => (await fetch(url + rota, { headers: { cookie } })).json(),
    post: (rota, corpo) => fetch(url + rota, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'x-painel-csrf': csrf }, body: JSON.stringify(corpo) }),
  };
}
// Sobe o painel filho, manda a mensagem (e o que mais `durante` fizer com o turno no ar) e o mata com SIGKILL.
async function cairNoMeio(t, raiz, estado, rota, corpo, durante = async () => {}) {
  const filho = spawn(process.execPath, [PAINEL_QUE_CAI, raiz, estado], { stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { try { filho.kill('SIGKILL'); } catch { /* já foi */ } });
  const porta = await new Promise((ok, falha) => {
    let saida = '';
    filho.stdout.on('data', (p) => { saida += p; const m = /\{"porta":(\d+)\}/.exec(saida); if (m) ok(Number(m[1])); });
    filho.on('exit', (c) => falha(new Error(`o painel filho saiu (${c})`)));
  });
  const s = await entrar(`http://127.0.0.1:${porta}`);
  const indo = s.post(rota, corpo).catch((e) => e);
  const pasta = join(raiz, 'estado', 'turnos-do-chat');
  for (let i = 0; i < 300 && !(existsSync(pasta) && readdirSync(pasta).length); i++) await esperar(10);
  await durante(s);
  await esperar(100);
  const saiu = new Promise((r) => filho.on('exit', r));
  filho.kill('SIGKILL');
  await saiu;
  const erroDoPedido = await indo;
  assert.ok(erroDoPedido instanceof Error, 'o pedido de quem esperava caiu junto com o painel');
  return JSON.parse(readFileSync(join(pasta, readdirSync(pasta)[0]), 'utf8'));
}
async function subirDeNovo(t, raiz, estado, extra) {
  const registros = [], avisos = [];
  const conversas = new Proxy({ donaDe: async () => null, registrar: async (p, e) => { registros.push([p, e]); return { id: e.id }; } }, { get: (o, k) => o[k] ?? (async () => null) });
  const s = criarServidor({ raiz, senha: 'x', env: { OPENCODE_API_KEY: 'chave-de-teste' }, estadoOpenClaw: estado, conversas, push: { avisar: async (p, a) => { avisos.push(a); return {}; }, chavePublica: () => 'k' }, sincronizar: () => ({ status: 'ok' }), pausaSync: 0, esperasDaRetomada: { intervaloMs: 20, esperaTentativaMs: 10 }, ...extra });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => s.close(r)));
  return { s, registros, avisos, sessao: await entrar(`http://127.0.0.1:${s.address().port}`) };
}

test('reinício de verdade, OpenClaw: o painel morre no meio, o gateway acaba sozinho e o painel novo grava a resposta dele', async (t) => {
  const { raiz, estado } = raizDoTeste(t);
  const turno = await cairNoMeio(t, raiz, estado, '/api/agente/mensagem', { texto: 'resume o relatório', conversa: CONVERSA, agente: AGENTE, modelo: 'opencode-go/deepseek-v4.1-flash' });
  assert.equal(turno.motor, 'openclaw');
  assert.equal(turno.entrada, `ana--${AGENTE}`);
  assert.match(turno.unidade, /^brain-chat-/);
  // O gateway segue com o turno: rodando quando o painel novo sobe, pronto um pouco depois.
  const g = bancoDoGateway(estado, turno.entrada);
  g.janela('running', turno.desde + 100);
  const perguntas = [];
  const { s, registros, avisos, sessao } = await subirDeNovo(t, raiz, estado, { agente: criarAgente({ raiz, perguntar: async (...a) => { perguntas.push(a); return 'não devia rodar'; }, env: {} }) });
  const andamento = (await sessao.get('/api/agente/andamento')).andamento;
  assert.deepEqual(andamento.map((a) => [a.conversa, a.texto, a.agente, a.retomando]), [[CONVERSA, 'resume o relatório', AGENTE, true]], 'a página que voltou segue acompanhando');
  assert.equal((await sessao.post('/api/agente/mensagem', { texto: 'outra', conversa: CONVERSA, agente: AGENTE })).status, 503, 'não abre outro turno na mesma sessão');
  const indo = s.retomarChat();
  await esperar(80);
  g.evento(1, turno.desde + 200, { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'O relatório diz X.' }] });
  g.janela('done', turno.desde + 100);
  await indo;
  g.fechar();
  assert.equal(perguntas.length, 0);
  const [quem, gravada] = registros.at(-1);
  assert.equal(quem, 'ana');
  assert.equal(gravada.agente, AGENTE);
  assert.deepEqual(gravada.mensagens.map((m) => [m.role, m.texto]), [['user', 'resume o relatório'], ['assistant', 'O relatório diz X.']]);
  assert.equal(avisos.at(-1).titulo, 'Resposta pronta');
  assert.deepEqual(lerPassos(estado, CONVERSA, 0).eventos.filter((e) => e.tipo === 'retomada').map((e) => e.modo), ['seguiu']);
  assert.deepEqual((await sessao.get('/api/agente/andamento')).andamento, []);
  assert.deepEqual(readdirSync(join(raiz, 'estado', 'turnos-do-chat')), []);
});

test('reinício de verdade, OpenClaw: o gateway não tem o turno; o painel novo pergunta de novo, na mesma sessão, com a nota', async (t) => {
  const { raiz, estado } = raizDoTeste(t);
  await cairNoMeio(t, raiz, estado, '/api/agente/mensagem', { texto: 'resume o relatório', conversa: CONVERSA, agente: AGENTE });
  const perguntas = [];
  const { s, registros } = await subirDeNovo(t, raiz, estado, { agente: criarAgente({ raiz, perguntar: async (...a) => { perguntas.push(a); return 'Resumo: X.'; }, env: {} }) });
  await s.retomarChat();
  assert.equal(perguntas.length, 1);
  const [pessoa, pedido, conversa, , , entrada, opcoes] = perguntas[0];
  assert.equal(pessoa, 'ana'); assert.equal(conversa, CONVERSA); assert.equal(entrada, `ana--${AGENTE}`);
  assert.ok(pedido.includes(NOTA_REINICIO) && pedido.includes('resume o relatório'));
  assert.match(opcoes.unidade, /^brain-chat-/);
  assert.deepEqual(registros.at(-1)[1].mensagens.map((m) => [m.role, m.texto]), [['user', 'resume o relatório'], ['assistant', 'Resumo: X.']]);
});

test('reinício de verdade, Claude Code: retoma a sessão com a nota; a mensagem do meio que ele não leu não se perde', async (t) => {
  const { raiz, estado } = raizDoTeste(t);
  const turno = await cairNoMeio(t, raiz, estado, '/api/claude-code/mensagem', { texto: 'arruma o teste', conversa: CONVERSA, agente: AGENTE, modelo: 'claude-code' }, async (s) => {
    for (let i = 0; i < 100; i++) { const r = await (await s.post('/api/claude-code/no-meio', { conversa: CONVERSA, texto: 'e roda o lint' })).json(); if (r.entregue) return; await esperar(20); }
    throw new Error('a mensagem do meio não entrou');
  });
  assert.equal(turno.motor, 'claude-code');
  assert.deepEqual(turno.meio.map((m) => [m.texto, m.lida]), [['e roda o lint', false]]);
  const rodadas = [];
  const claudeCode = criarClaudeCode({
    raiz, estadoPassos: () => estado, login: async () => ({ estado: 'logado', dica: '' }), segredos: () => [],
    ciclo: { estadoDe: () => null, preparar: async () => ({ cwd: raiz, branch: 'claude/x', ub: false, primeira: false }), iniciou: () => {}, parou: () => {}, consumirParado: () => false, guardar: async () => ({ guardou: false }), fechar: async () => ({ mudou: false }), limparParadas: async () => [], navegador: () => 'nenhum' },
    rodar: async (o) => { rodadas.push(o); return { texto: 'Arrumei e rodei o lint.', erro: null, sessao: o.sessao }; },
  });
  const { s, registros } = await subirDeNovo(t, raiz, estado, { claudeCode, agente: criarAgente({ raiz, perguntar: async () => 'x', env: {} }) });
  await s.retomarChat();
  assert.equal(rodadas.length, 1);
  assert.equal(rodadas[0].primeira, false, 'a mesma sessão (--resume)');
  assert.ok(rodadas[0].texto.startsWith(NOTA_REINICIO), rodadas[0].texto.slice(0, 300));
  assert.ok(rodadas[0].texto.includes('e roda o lint') && rodadas[0].texto.includes('arruma o teste'));
  assert.deepEqual(registros.at(-1)[1].mensagens.map((m) => [m.role, m.texto]), [['user', 'arruma o teste'], ['user', 'e roda o lint'], ['assistant', 'Arrumei e rodei o lint.']]);
  const eventos = lerPassos(estado, CONVERSA, 0).eventos;
  assert.deepEqual(eventos.filter((e) => e.tipo === 'lida').map((e) => e.id), [turno.meio[0].id], 'a tela sobe a mensagem que entrou pela nota');
});

test('reinício de verdade: sem como retomar (agente apagado), a conversa fica com a pergunta e o aviso com Continuar', async (t) => {
  const { raiz, estado } = raizDoTeste(t);
  await cairNoMeio(t, raiz, estado, '/api/agente/mensagem', { texto: 'resume o relatório', conversa: CONVERSA, agente: AGENTE });
  writeFileSync(join(raiz, 'config', 'agentes.json'), JSON.stringify({ agentes: {} }));
  const { s, registros, avisos } = await subirDeNovo(t, raiz, estado, { agente: criarAgente({ raiz, perguntar: async () => 'x', env: {} }) });
  await s.retomarChat();
  const [pergunta, aviso] = registros.at(-1)[1].mensagens;
  assert.equal(pergunta.texto, 'resume o relatório');
  assert.equal(aviso.interrompido, true);
  assert.equal(aviso.continuar, PEDIDO_CONTINUAR);
  assert.ok(aviso.texto.startsWith(AVISO_INTERROMPIDO));
  assert.equal(avisos.at(-1).titulo, 'Resposta interrompida');
});
