import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chamadasDoTrace, filtrar, marcas, milhares, montarTrace, passosDoModelo, posicao, rotuloDaMemoria, tempoCurto, tokensDaChamada, traceParaGravar, traceValido } from './trace.mjs';
import { estadoDoCartao, fontesDoResumo, passoNaLista } from './cartao.mjs';
import { dinheiro } from './numeros.mjs';
import { fimDaSaida, juntar, novoPassos, passoParaGravar } from './passos.mjs';
import { turnoGravavel } from './turnos.mjs';

// Um turno de 36 s: 3 chamadas ao modelo, 6 ferramentas (2 em paralelo, 1 falhou, 1 espera).
const TURNO = {
  duracao: 36_400, custo: 0.25,
  passos: [
    { rotulo: 'Lendo as anotações', detalhe: 'USER.md', ms: 900, ok: true, ini: 3200 },
    { texto: 'Vou olhar o e-mail e a agenda.', ok: true },
    { rotulo: 'Olhando o Gmail', detalhe: 'is:unread', ms: 8900, ok: true, ini: 7400 },
    { rotulo: 'Olhando a agenda', detalhe: 'hoje', ms: 2100, ok: true, ini: 7500 },
    { rotulo: 'Rodando um comando', detalhe: 'git push', ms: 1200, ok: false, ini: 16_900 },
    { rotulo: 'Esperando as partes', detalhe: '2 de 2 partes voltaram', ms: 6000, ok: true, ini: 18_500 },
    { rotulo: 'Lendo uma página', detalhe: 'https://x.com', ms: 1800, ok: true, ini: 25_000 },
  ],
  trace: {
    modelos: [{ ini: 0, ms: 3100, entrada: 12_000, saida: 300, cacheLido: 40_000 }, { ini: 4200, ms: 3000, entrada: 20_000, saida: 500, cacheLido: 58_100, texto: 'Vou olhar o e-mail e a agenda.' }, { ini: 27_000, ms: 9100, entrada: 21_000, saida: 1200, cacheLido: 60_000 }],
    resumo: { ms: 36_100, chamadas: 3, ferramentas: 6, erros: 1, entrada: 53_000, saida: 2000, cacheLido: 158_100, cacheEscrito: 0 },
  },
};

test('formatos: tempo, milhares e dinheiro em pt-BR', () => {
  assert.deepEqual([420, 8900, 10_000, 36_400, 125_000, 3_780_000].map(tempoCurto), ['420 ms', '8,9s', '10s', '36s', '2 min 5s', '1 h 3 min']);
  assert.deepEqual([940, 55_000, 158_100, 1_234_567].map(milhares), ['940', '55 mil', '158 mil', '1,2 mi']);
  assert.equal(milhares(12_340), '12,3 mil');
  assert.equal(dinheiro(0.25), 'US$ 0,25');
});

test('montarTrace: o nome cru da ferramenta só com os detalhes técnicos ligados, no rótulo, no detalhe e na busca', () => {
  const passos = [{ rotulo: 'Trabalhando', detalhe: 'mcp__lojinha__empacotar_pedido · pedido 12', ms: 1300, ok: true, ini: 100 }, { rotulo: 'Usando CarimbarNota', ms: 900, ok: false, ini: 1500 }, { rotulo: 'Lendo arquivos', detalhe: '/home/deploy/loja/a.md', ms: 20, ok: true, ini: 2500 }];
  const ver = (t) => t.linhas.map((l) => [l.rotulo, l.detalhe]), sem = montarTrace({ passos });
  assert.deepEqual(ver(sem), [['Trabalhando', ''], ['Trabalhando', ''], ['Lendo arquivos', 'loja/a.md']]);
  assert.equal(filtrar(sem.linhas, 'lojinha').length, 0);
  assert.deepEqual(ver(montarTrace({ passos }, { tecnico: true })), [['Trabalhando', 'mcp__lojinha__empacotar_pedido · pedido 12'], ['Usando CarimbarNota', ''], ['Lendo arquivos', '/home/deploy/loja/a.md']]);
});

test('régua: passo redondo com no máximo 5 intervalos', () => {
  assert.deepEqual(marcas(36_400).map(m => m.texto), ['0s', '10s', '20s', '30s']);
  assert.deepEqual(marcas(4000).map(m => m.ms), [0, 1000, 2000, 3000, 4000]);
  assert.deepEqual(marcas(9 * 60_000).map(m => m.texto), ['0s', '2 min', '4 min', '6 min', '8 min']);
  assert.deepEqual(marcas(0), [{ ms: 0, texto: '0s' }]);
});

test('posição: começo e largura em % da faixa, largura mínima e nunca passa de 100', () => {
  assert.deepEqual(posicao(9000, 9000, 36_000), { esq: 25, larg: 25 });
  assert.deepEqual(posicao(1000, 10, 36_000), { esq: 2.778, larg: 0.5 });
  assert.deepEqual(posicao(36_000, 50, 36_000), { esq: 99.5, larg: 0.5 });
  assert.deepEqual(posicao(-5, 500, 0), { esq: 0, larg: 0.5 });
});

test('montarTrace: linhas na ordem do tempo, paralelos sobrepostos, mais lento e números do topo', () => {
  const t = montarTrace(TURNO);
  assert.equal(t.medido, true); assert.equal(t.comModelo, true);
  assert.equal(t.total, 36_100); assert.equal(t.duracao, 36_100);
  assert.deepEqual(t.linhas.map(l => [l.tipo, l.ini]), [['modelo', 0], ['ferramenta', 3200], ['modelo', 4200], ['ferramenta', 7400], ['ferramenta', 7500], ['ferramenta', 16_900], ['espera', 18_500], ['ferramenta', 25_000], ['modelo', 27_000]]);
  const [gmail, agenda] = t.linhas.filter(l => l.rotulo.startsWith('Olhando'));
  assert.ok(agenda.ini < gmail.ini + gmail.ms, 'os dois rodaram juntos');
  assert.deepEqual(t.linhas.filter(l => l.lento).map(l => l.ms), [9100]);
  assert.equal(t.linhas.find(l => !l.ok).rotulo, 'Rodando um comando');
  assert.equal(t.linhas.find(l => l.ini === 4200).rotulo, 'Vou olhar o e-mail e a agenda.');
  assert.equal(t.linhas[0].rotulo, 'Chamada ao modelo');
  assert.deepEqual(t.numeros.map(n => [n.rotulo, n.valor]), [['Duração', '36s'], ['Custo', 'US$ 0,25'], ['Tokens', '213 mil'], ['Entrada em cache', '158 mil'], ['Chamadas ao modelo', '3'], ['Chamadas de ferramenta', '6'], ['Erros', '1']]);
  assert.equal(t.numeros.at(-1).alerta, true);
  const gm = t.linhas.find(l => l.rotulo === 'Olhando o Gmail');
  assert.equal(gm.tempo, '8,9s'); assert.deepEqual([gm.esq, gm.larg], [posicao(7400, 8900, 36_100).esq, posicao(7400, 8900, 36_100).larg]);
});

test('montarTrace: o que não foi medido some (custo zero, tokens, chamadas); sem modelos diz isso', () => {
  const t = montarTrace({ ...TURNO, custo: 0, trace: { resumo: { ms: 36_000, ferramentas: 6, erros: 1 } } });
  assert.deepEqual(t.numeros.map(n => n.chave), ['duracao', 'ferramentas', 'erros']);
  assert.equal(t.comModelo, false);
  assert.ok(t.linhas.every(l => l.tipo !== 'modelo'));
});

test('montarTrace: mensagem antiga sem início desenha em sequência e diz isso; sem ferramenta com tempo, nada', () => {
  const antigo = { duracao: 20_000, passos: [{ rotulo: 'A', ms: 1000, ok: true }, { texto: 'x', ok: true }, { rotulo: 'B', ms: 3000, ok: false }, { rotulo: 'C', ms: null, ok: true }] };
  const t = montarTrace(antigo);
  assert.equal(t.medido, false);
  assert.deepEqual(t.linhas.map(l => [l.rotulo, l.ini, l.ms]), [['A', 0, 1000], ['B', 1000, 3000]]);
  assert.equal(t.total, 4000);
  assert.equal(t.numeros[0].rotulo, 'Soma dos passos');
  // Um passo com início e outro sem: não mistura, fica em sequência.
  assert.equal(montarTrace({ passos: [{ rotulo: 'A', ms: 10, ini: 5 }, { rotulo: 'B', ms: 10 }] }).medido, false);
  assert.equal(montarTrace({ passos: [{ texto: 'só fala' }] }), null);
  assert.equal(montarTrace({ passos: [{ rotulo: 'A', ms: null }] }), null);
  assert.equal(montarTrace({}), null);
  // Um passo só não tem "mais lento".
  assert.ok(!montarTrace({ passos: [{ rotulo: 'A', ms: 10 }] }).linhas[0].lento);
});

test('busca: sem acento e sem caixa, no rótulo e no detalhe', () => {
  const t = montarTrace(TURNO);
  assert.deepEqual(filtrar(t.linhas, 'AGENDA').map(l => l.rotulo), ['Vou olhar o e-mail e a agenda.', 'Olhando a agenda']);
  assert.deepEqual(filtrar(t.linhas, 'anotacoes').map(l => l.rotulo), ['Lendo as anotações']);
  assert.deepEqual(filtrar(t.linhas, 'git push').map(l => l.rotulo), ['Rodando um comando']);
  assert.equal(filtrar(t.linhas, '  ').length, t.linhas.length);
});

test('do estado ao vivo ao banco: passos com ini, chamadas com ini e texto, resumo; forma estranha não passa', () => {
  const e = novoPassos();
  juntar(e, [
    { t: 1_000_000, tipo: 'inicio' },
    { t: 1_000_100, tipo: 'modelo', fase: 'inicio', id: 'modelo-1', desde: 1_000_100 },
    { t: 1_003_100, tipo: 'modelo', fase: 'fim', id: 'modelo-1', desde: 1_000_100, ms: 3000, entrada: 10, saida: 5, lixo: 'x' },
    { t: 1_003_100, tipo: 'texto', texto: 'Vou ler.\nE depois.' },
    { t: 1_003_200, tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Lendo arquivos' },
    { t: 1_004_300, tipo: 'passo', fase: 'fim', id: 'a', ms: 1000, ok: true, desde: 1_003_300 },
    { t: 1_004_400, tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Rodando um comando' },
    { t: 1_005_400, tipo: 'passo', fase: 'fim', id: 'b', ms: 1000, ok: false },
    { t: 1_009_000, tipo: 'resumo', ms: 9000, chamadas: 1, ferramentas: 2, erros: 1, custo: 3 },
    { t: 1_009_000, tipo: 'fim' },
  ]);
  assert.equal(e.t0, 1_000_000);
  assert.deepEqual(e.passos.filter(p => p.rotulo).map(p => p.desde), [1_003_300, 1_004_400]);
  assert.deepEqual(e.modelos, [{ id: 'modelo-1', desde: 1_000_100, ms: 3000, entrada: 10, saida: 5, texto: 'Vou ler.' }]);
  assert.deepEqual(e.resumo, { ms: 9000, chamadas: 1, ferramentas: 2, erros: 1 });
  assert.deepEqual(e.passos.filter(p => p.rotulo).map(p => passoParaGravar(p, e.t0).ini), [3300, 4400]);
  const gravado = traceParaGravar(e);
  assert.deepEqual(gravado, { modelos: [{ ini: 100, ms: 3000, entrada: 10, saida: 5, texto: 'Vou ler.' }], resumo: { ms: 9000, chamadas: 1, ferramentas: 2, erros: 1 } });
  assert.deepEqual(traceValido(gravado), gravado);
  assert.equal(traceValido({ modelos: [{ ini: -1, ms: 2 }], resumo: { ms: 'x' } }), null);
  assert.equal(traceParaGravar(novoPassos()), null);
  // `ini` já gravado sobrevive à volta pelo banco (passosValidos roda de novo ao ler).
  assert.equal(passoParaGravar({ rotulo: 'A', ms: 5, ok: true, ini: 700 }).ini, 700);
  assert.ok(!('ini' in passoParaGravar({ rotulo: 'A', ms: 5, ok: true })));
});

test('eventos antigos, sem hora: a lista de passos de hoje não muda e não há início', () => {
  const e = novoPassos();
  juntar(e, [{ tipo: 'inicio' }, { tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'X' }, { tipo: 'passo', fase: 'fim', id: 'a', ms: 10, ok: true }, { tipo: 'fim' }]);
  assert.deepEqual(e.passos, [{ id: 'a', rotulo: 'X', ms: 10, ok: true }]);
  assert.equal(e.t0, null);
});

test('memória: singular e plural', () => {
  assert.equal(rotuloDaMemoria(1), 'Memória: 1 salva');
  assert.equal(rotuloDaMemoria(3), 'Memória: 3 salvas');
  assert.equal(rotuloDaMemoria(0), 'Memória: 0 salvas');
});

test('montarTrace: turno só com chamadas ao modelo (sem ferramenta) também abre, com o tempo de cada chamada', () => {
  const t = montarTrace({ passos: [{ texto: 'oi', ok: true }], trace: { modelos: [{ ini: 10, ms: 890, entrada: 50, saida: 20 }], resumo: { ms: 950, chamadas: 1 } }, duracao: 950 });
  assert.ok(t);
  assert.deepEqual(t.linhas.map((l) => [l.tipo, l.ms]), [['modelo', 890]]);
  assert.equal(montarTrace({ passos: [{ texto: 'oi', ok: true }] }), null, 'sem nada medido, nada');
});

test('tokens: a entrada inteira (nova, do cache e gravada no cache) mais a saída; a dica diz o que entrou', () => {
  const tok = (t) => montarTrace(t).numeros.find((n) => n.chave === 'tokens');
  assert.equal(tok(TURNO).dica, '211 mil de entrada (158 mil do cache) e 2 mil de saída.');
  // O caso do Conferir: 16 chamadas do Claude Code, 2 tokens novos cada e ~70 mil do cache; a saída de cada chamada não
  // vem (o fluxo só tem a do começo dela) e não há resumo. Antes dava "Tokens 32".
  const conferir = { passos: [{ rotulo: 'Rodando um comando', ms: 352_000, ini: 1000, ok: false }], trace: { modelos: Array.from({ length: 16 }, (_, i) => ({ ini: i * 1000, ms: 500, entrada: 2, cacheLido: 70_000 })) } };
  assert.deepEqual([tok(conferir).valor, tok(conferir).dica], ['1,1 mi', '1,1 mi de entrada (1,1 mi do cache). A saída não foi medida.']);
  assert.equal(montarTrace(conferir).linhas.find((l) => l.tipo === 'modelo').detalhe, '70 mil de entrada (70 mil do cache)');
});

test('fimDaSaida: as últimas 40 linhas e, delas, os últimos 4 KB, sem partir caractere; cortada começa com …', () => {
  const linhas = Array.from({ length: 100 }, (_, i) => `linha ${i}`).join('\n');
  const f = fimDaSaida(linhas);
  assert.equal(f.split('\n').length, 40); assert.ok(f.startsWith('…linha 60')); assert.ok(f.endsWith('linha 99'));
  const larga = fimDaSaida('ç'.repeat(5000));
  assert.ok(new TextEncoder().encode(larga).length <= 4096 + 3); assert.ok(!larga.includes('\uFFFD'));
  assert.equal(fimDaSaida('erro curto\n\n'), 'erro curto');
});

test('Trace de turno lido do motor: o passo que falhou leva a saída do erro; o que deu certo, não; o banco segue sem', () => {
  const eventos = [
    { t: 1000, tipo: 'inicio' },
    { t: 1100, tipo: 'passo', fase: 'inicio', id: 'a', rotulo: 'Rodando um comando', detalhe: 'npm test' },
    { t: 1200, tipo: 'passo', fase: 'fim', id: 'a', ms: 100, ok: true, saida: 'tudo certo', desde: 1100 },
    { t: 1300, tipo: 'passo', fase: 'inicio', id: 'b', rotulo: 'Rodando um comando', detalhe: 'npm run conferir' },
    { t: 9000, tipo: 'passo', fase: 'fim', id: 'b', ms: 7700, ok: false, saida: 'Error: timeout de 5 min', desde: 1300 },
    { t: 9100, tipo: 'fim' },
  ];
  const m = turnoGravavel({ desde: 1000, fim: 9100, eventos });
  assert.deepEqual(m.passos.map((p) => [p.detalhe, p.saida]), [['npm test', undefined], ['npm run conferir', 'Error: timeout de 5 min']]);
  const t = montarTrace(m);
  assert.equal(t.linhas.find((l) => !l.ok).saida, 'Error: timeout de 5 min');
  assert.ok(!('saida' in t.linhas.find((l) => l.ok)));
  // Sem a opção (o que vai ao banco com a resposta), a saída do erro fica de fora, como antes.
  assert.ok(!('saida' in passoParaGravar({ rotulo: 'Rodando um comando', ok: false, saida: 'x' })));
});

// Resposta curta do gateway (DeepSeek, Ember) ou do Claude Code, sem ferramenta: os eventos que cada motor grava viram o mesmo
// formato (trace.modelos com ini/ms/tokens/cache) e as chamadas viram os passos do cartão. Sem lista de agente nem de modelo.
const GATEWAY_OI = [
  { t: 1000, tipo: 'inicio' },
  { t: 1300, tipo: 'modelo', fase: 'inicio', id: 'modelo-1', desde: 1300 },
  { t: 2900, tipo: 'modelo', fase: 'fim', id: 'modelo-1', desde: 1300, ms: 1600, entrada: 40, saida: 12, cacheLido: 15_000 },
  { t: 2950, tipo: 'resumo', ms: 1950, chamadas: 1, ferramentas: 0, erros: 0, entrada: 40, saida: 12, cacheLido: 15_000, cacheEscrito: 0 },
  { t: 3000, tipo: 'fim', ok: true },
];
// Claude Code com DeepSeek: o usage vem zerado, então a chamada vai só com o tempo.
const CLAUDE_CODE_DEEPSEEK_OI = [{ t: 500, tipo: 'inicio' }, { t: 2500, tipo: 'modelo', fase: 'fim', id: 'modelo-1', desde: 600, ms: 1900 }, { t: 2600, tipo: 'resumo', ms: 2000, chamadas: 1, ferramentas: 0, erros: 0 }, { t: 2700, tipo: 'fim' }];

test('resposta sem ferramenta: o turno do gateway vira trace.modelos com ini, ms, tokens e cache', () => {
  const e = juntar(novoPassos(), GATEWAY_OI);
  assert.deepEqual(traceParaGravar(e), { modelos: [{ ini: 300, ms: 1600, entrada: 40, saida: 12, cacheLido: 15_000 }], resumo: { ms: 1950, chamadas: 1, ferramentas: 0, erros: 0, entrada: 40, saida: 12, cacheLido: 15_000, cacheEscrito: 0 } });
  const t = montarTrace({ passos: [], trace: traceParaGravar(e), duracao: 2000 });
  assert.equal(t.linhas.length, 1);
  assert.deepEqual([t.linhas[0].tipo, t.linhas[0].rotulo, t.linhas[0].detalhe], ['modelo', 'Chamada ao modelo', '15 mil de entrada (15 mil do cache), 12 de saída']);
  // Sem número do motor, sem número na tela.
  const cc = traceParaGravar(juntar(novoPassos(), CLAUDE_CODE_DEEPSEEK_OI));
  assert.deepEqual(cc, { modelos: [{ ini: 100, ms: 1900 }], resumo: { ms: 2000, chamadas: 1, ferramentas: 0, erros: 0 } });
});

test('passosDoModelo: cada chamada vira um passo do cartão com tempo e tokens; ao vivo, a aberta fica rodando', () => {
  assert.equal(tokensDaChamada({ ms: 10 }), '');
  assert.equal(tokensDaChamada({ entrada: 40, cacheLido: 15_000, cacheEscrito: 200, saida: 12 }), '15,2 mil de entrada (15 mil do cache), 12 de saída');
  const gravados = passosDoModelo([{ ini: 300, ms: 1600, entrada: 40, saida: 12, cacheLido: 15_000 }, { ini: 2000, ms: 900 }]);
  assert.deepEqual(gravados, [
    { rotulo: 'Chamada ao modelo', modelo: true, detalhe: '15 mil de entrada (15 mil do cache), 12 de saída', ms: 1600, ok: true },
    { rotulo: 'Chamada ao modelo', modelo: true, ms: 900, ok: true },
  ]);
  // O cartão conta as chamadas como passos, com a frase delas (não "Trabalhando") e sem fonte.
  assert.equal(estadoDoCartao({ passos: gravados, fim: true }), 'pronto');
  assert.equal(fontesDoResumo(gravados), '2 passos');
  assert.equal(passoNaLista(gravados[0]).rotulo, 'Chamada ao modelo');
  // Ao vivo (passos.mjs): a chamada que começou e não acabou não tem ms nem ok.
  const vivo = passosDoModelo(juntar(novoPassos(), GATEWAY_OI.slice(0, 2)).modelos);
  assert.deepEqual(vivo, [{ rotulo: 'Chamada ao modelo', modelo: true, desde: 1300 }]);
  assert.equal(estadoDoCartao({ passos: vivo, fim: false }), 'trabalhando');
  assert.deepEqual(passosDoModelo(undefined), []);
  assert.deepEqual(passosDoModelo([{ ini: 1 }, null]), [], 'sem tempo nenhum, não vira passo');
});

// Arquivo real da VPS (19 dez, "teste" ao DeepSeek pelo gateway da 2026.9.6): sem o fim da chamada ao modelo, só o resumo.
const VPS_SEM_FIM = [
  { t: 1797711383854, tipo: 'inicio', run: 'r' },
  { t: 1797711383855, tipo: 'modelo', fase: 'inicio', id: 'modelo-1', desde: 1797711383855 },
  { t: 1797711386087, tipo: 'resumo', ms: 2232, chamadas: 1, ferramentas: 0, erros: 0 },
  { t: 1797711386088, tipo: 'fim', ok: true },
  { t: 1797711386096, tipo: 'pensamento', texto: 'The user sent "teste" again...' },
];
test('sem o fim da chamada, o resumo (1 chamada, sem ferramenta) vira a chamada com o tempo do turno, e o detalhe diz', () => {
  const gravado = traceParaGravar(juntar(novoPassos(), VPS_SEM_FIM));
  assert.deepEqual(gravado, { resumo: { ms: 2232, chamadas: 1, ferramentas: 0, erros: 0 } });
  assert.deepEqual(chamadasDoTrace(gravado), [{ ini: 0, ms: 2232, doResumo: true }]);
  assert.deepEqual(passosDoModelo(chamadasDoTrace(gravado)), [{ rotulo: 'Chamada ao modelo', modelo: true, detalhe: 'tempo do turno inteiro', ms: 2232, ok: true }]);
  const t = montarTrace({ trace: gravado, duracao: 2300 });
  assert.deepEqual(t.linhas.map((l) => [l.tipo, l.rotulo, l.detalhe, l.ms]), [['modelo', 'Chamada ao modelo', 'tempo do turno inteiro', 2232]]);
  assert.equal(t.numeros.find((n) => n.chave === 'chamadas').valor, '1');
  // Medida vale mais; mais de uma chamada sem medida, ou com ferramenta, não se inventa.
  assert.deepEqual(chamadasDoTrace({ modelos: [{ ini: 1, ms: 2 }], resumo: { ms: 9, chamadas: 1 } }), [{ ini: 1, ms: 2 }]);
  assert.deepEqual(chamadasDoTrace({ resumo: { ms: 9, chamadas: 2, ferramentas: 0 } }), []);
  assert.deepEqual(chamadasDoTrace({ resumo: { ms: 9, chamadas: 1, ferramentas: 1 } }), []);
  assert.deepEqual(chamadasDoTrace({ resumo: { ms: 9, chamadas: 1 } }, 1), []);
  assert.deepEqual(chamadasDoTrace(null), []);
});

// Chat ao vivo (20 dez): o turno mandado da tela mede a espera do envio até o `inicio` do motor (o CLI do gateway subindo).
test('espera antes do motor: abre a linha do tempo, empurra o resto e a duração é a do cartão; curta ou ausente, nada muda', () => {
  const estado = { t0: 10_000, espera: 6_500, modelos: [{ id: 'modelo-1', desde: 10_200, ms: 3_000 }], resumo: { ms: 3_400, chamadas: 1, ferramentas: 1, erros: 0 } };
  const gravado = traceParaGravar(estado);
  assert.equal(gravado.espera, 6_500);
  assert.deepEqual(traceValido(gravado), gravado, 'a espera volta do banco');
  const m = { duracao: 10_300, trace: gravado, passos: [{ rotulo: 'Lendo arquivos', ms: 400, ok: true, ini: 1_000 }] };
  const t = montarTrace(m);
  const [primeira] = t.linhas;
  assert.deepEqual([primeira.id, primeira.rotulo, primeira.tipo, primeira.ini, primeira.ms], ['espera', 'Preparando o agente', 'espera', 0, 6_500]);
  assert.equal(t.linhas.find((l) => l.rotulo === 'Lendo arquivos').ini, 7_500, 'a ferramenta anda para depois da espera');
  assert.equal(t.linhas.find((l) => l.tipo === 'modelo').ini, 6_700);
  assert.equal(t.duracao, 10_300, 'a duração é a do cartão (do envio à resposta)');
  assert.equal(t.numeros.find((n) => n.chave === 'ferramentas').valor, '1', 'a espera não conta como ferramenta');
  assert.equal(traceParaGravar({ ...estado, espera: 400 }).espera, undefined, 'abaixo de 1 s é só o caminho do pedido');
  const semEspera = montarTrace({ ...m, trace: traceParaGravar({ ...estado, espera: undefined }) });
  assert.equal(semEspera.linhas.some((l) => l.id === 'espera'), false);
  assert.equal(semEspera.duracao, 3_400, 'sem espera medida, vale a duração do motor, como antes');
});

// O passo segurado pelo pedido de aprovação, no Trace: uma espera com o que aconteceu no detalhe, sem contar como erro.
test('montarTrace: o passo esperando o sim é espera, não erro; recusado também; sem o pedido na mensagem, "pediu seu sim"', () => {
  const pedido = { id: '0123456789abcdef', titulo: 't', onde: '', detalhes: [], criado: Date.now(), expira: Date.now() + 60_000, estado: 'pendente' };
  const m = (estado) => ({ passos: [{ rotulo: 'Procurando a ferramenta', ms: 40, ok: true, ini: 0 }, { rotulo: 'Mandando a mensagem no WhatsApp', ms: 92, ok: false, ini: 100, sim: pedido.id, barrado: true }], aprovacoes: estado ? [{ ...pedido, estado }] : undefined, trace: { resumo: { ms: 1000 } } });
  for (const [estado, texto] of [['pendente', 'esperando seu sim'], ['recusado', 'recusado'], ['aceito', 'aceito'], [null, 'pediu seu sim']]) {
    const t = montarTrace(m(estado));
    const envio = t.linhas.find((l) => l.rotulo.startsWith('Mandando'));
    assert.deepEqual([envio.tipo, envio.ok, envio.detalhe], ['espera', true, texto], String(estado));
    assert.equal(t.numeros.find((n) => n.chave === 'erros').valor, '0', String(estado));
  }
  const falha = montarTrace({ passos: [{ rotulo: 'Lendo arquivos', ms: 10, ok: false, ini: 0 }] });
  assert.equal(falha.numeros.find((n) => n.chave === 'erros').valor, '1', 'erro de verdade segue erro');
});

test('estadoDoCartao: turno que acabou no passo esperando o sim não é "erro"; o erro de verdade é', () => {
  const pedido = { id: '0123456789abcdef', titulo: 't', expira: 10_000, estado: 'aceito' };
  const barrado = { rotulo: 'Mandando a mensagem', ok: false, sim: pedido.id, barrado: true };
  assert.equal(estadoDoCartao({ passos: [barrado], fim: true, aprovacoes: [pedido], agora: 5000 }), 'pronto');
  assert.equal(estadoDoCartao({ passos: [barrado], fim: true, aprovacoes: [{ ...pedido, estado: 'recusado' }], agora: 5000 }), 'pronto');
  assert.equal(estadoDoCartao({ passos: [{ rotulo: 'Lendo arquivos', ok: false }], fim: true, aprovacoes: [], agora: 5000 }), 'erro');
});

test('turnoGravavel: o turno lido do motor leva os pedidos, e o Trace dele não conta o envio barrado como erro', () => {
  const id = '0123456789abcdef';
  const eventos = [
    { tipo: 'inicio', t: 1000 },
    { tipo: 'passo', fase: 'inicio', id: 'd1', rotulo: 'Mandando a mensagem no WhatsApp', t: 1100 },
    { tipo: 'aprovacao', id, titulo: 't', expira: Date.now() + 60_000, estado: 'pendente', passo: 'd1' },
    { tipo: 'passo', fase: 'fim', id: 'd1', rotulo: 'Mandando a mensagem no WhatsApp', ok: false, ms: 90, t: 1190, sim: id },
    { tipo: 'resumo', ms: 500, erros: 0, ferramentas: 1 },
    { tipo: 'fim', t: 1500 },
  ];
  const m = turnoGravavel({ desde: 1000, fim: 1500, eventos });
  assert.equal(m.aprovacoes?.[0]?.id, id);
  assert.deepEqual([m.passos[0].sim, m.passos[0].barrado], [id, true]);
  assert.equal(montarTrace(m).numeros.find((n) => n.chave === 'erros').valor, '0');
});
