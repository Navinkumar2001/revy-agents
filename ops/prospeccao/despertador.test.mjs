import test from 'node:test'
import assert from 'node:assert/strict'
import {
  abandonou, chegou, comecou, ligar, ligarRespostas, novoDespertador, prontas, respondida, soltar, soltarNaMao, terminou, travar,
} from './despertador.mjs'

test('rodada parada pelo Gustavo não conta tentativa e a loja continua esperando', () => {
  const d = novoDespertador()
  const J1 = '5551000000001@s.whatsapp.net'
  ligar(d, true)
  chegou(d, J1, new Date(Date.UTC(2026, 9, 27, 13, 0)))
  comecou(d, [J1], new Date(Date.UTC(2026, 9, 27, 13, 2)))
  abandonou(d)
  assert.equal(d.rodando, null)
  assert.equal(d.pendentes[J1].tentativas, 0)
  assert.deepEqual(prontas(d, new Date(Date.UTC(2026, 9, 27, 13, 3)), { silencioMs: 15_000 }), [J1])
})

test('terminou ok devolve quem saiu dos pendentes (quem escreveu no meio fica)', () => {
  const d = novoDespertador()
  const [A, B] = ['5551000000001@s.whatsapp.net', '5551000000002@s.whatsapp.net']
  const t = Date.UTC(2026, 9, 27, 13, 0)
  chegou(d, A, new Date(t))
  chegou(d, B, new Date(t))
  comecou(d, [A, B], new Date(t + 60_000))
  chegou(d, B, new Date(t + 70_000))
  const r = terminou(d, { ok: true })
  assert.deepEqual(r.respondidas, [A])
  assert.ok(d.pendentes[B])
})

const J = '5551999998888@s.whatsapp.net'
const TERCA_10H = Date.UTC(2026, 9, 27, 13, 0) // terça, 10h em SP
const DOMINGO_23H = Date.UTC(2026, 10, 2, 2, 0) // domingo, 23h em SP
const em = (ms, s) => new Date(ms + s * 1000)
const SIL = { silencioMs: 15_000 }

const novoLigado = () => {
  const d = novoDespertador()
  ligar(d, true)
  return d
}

test('novoDespertador começa desligado', () => {
  assert.equal(novoDespertador().ligado, false)
})

test('desligado não acorda ninguém; ao ligar acorda as acumuladas', () => {
  const d = novoDespertador()
  chegou(d, J, em(TERCA_10H, 0))
  assert.deepEqual(prontas(d, em(TERCA_10H, 90), SIL), [])
  ligar(d, true)
  assert.deepEqual(prontas(d, em(TERCA_10H, 90), SIL), [J])
})

test('ligado responde fora do horário', () => {
  const d = novoDespertador()
  chegou(d, J, new Date(DOMINGO_23H))
  ligar(d, true)
  assert.deepEqual(prontas(d, em(DOMINGO_23H, 90), SIL), [J])
})

test('três mensagens seguidas acordam uma vez, 15 s depois da última', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 0))
  chegou(d, J, em(TERCA_10H, 20))
  chegou(d, J, em(TERCA_10H, 40))
  assert.deepEqual(prontas(d, em(TERCA_10H, 50), SIL), [])
  assert.deepEqual(prontas(d, em(TERCA_10H, 56), SIL), [J])
})

test('com o agente rodando, nada', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 0))
  comecou(d, ['outro@s.whatsapp.net'], em(TERCA_10H, 10))
  assert.deepEqual(prontas(d, em(TERCA_10H, 100), SIL), [])
})

test('trava do Gustavo segura por 30 min', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 0))
  travar(d, em(TERCA_10H, 0))
  assert.deepEqual(prontas(d, em(TERCA_10H, 29 * 60), SIL), [])
  assert.deepEqual(prontas(d, em(TERCA_10H, 31 * 60), SIL), [J])
  travar(d, em(TERCA_10H, 31 * 60))
  soltar(d)
  assert.deepEqual(prontas(d, em(TERCA_10H, 32 * 60), SIL), [J])
})

test('falha volta uma vez; na segunda desiste', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 0))
  comecou(d, [J], em(TERCA_10H, 100))
  assert.deepEqual(terminou(d, { ok: false }), { desistiu: [], respondidas: [] })
  assert.deepEqual(prontas(d, em(TERCA_10H, 200), SIL), [J])
  comecou(d, [J], em(TERCA_10H, 200))
  assert.deepEqual(terminou(d, { ok: false }), { desistiu: [J], respondidas: [] })
  assert.deepEqual(prontas(d, em(TERCA_10H, 300), SIL), [])
})

test('acumulada com 1 falha anterior entra uma vez ao ligar e some no ok', () => {
  const d = novoDespertador()
  chegou(d, J, em(TERCA_10H, 0))
  ligar(d, true)
  comecou(d, [J], em(TERCA_10H, 100))
  terminou(d, { ok: false })
  assert.equal(d.pendentes[J].tentativas, 1)
  assert.deepEqual(prontas(d, em(TERCA_10H, 200), SIL), [J])
  comecou(d, [J], em(TERCA_10H, 200))
  terminou(d, { ok: true })
  assert.equal(d.pendentes[J], undefined)
})

test('ok tira dos pendentes', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 0))
  comecou(d, [J], em(TERCA_10H, 100))
  assert.deepEqual(terminou(d, { ok: true }), { desistiu: [], respondidas: [J] })
  assert.deepEqual(prontas(d, em(TERCA_10H, 300), SIL), [])
})

test('mensagem que chega durante a execução fica para a próxima', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 0))
  comecou(d, [J], em(TERCA_10H, 100))
  chegou(d, J, em(TERCA_10H, 150))
  terminou(d, { ok: true })
  assert.deepEqual(prontas(d, em(TERCA_10H, 300), SIL), [J])
})

test('respondida tira o jid', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 0))
  respondida(d, J)
  assert.deepEqual(prontas(d, em(TERCA_10H, 100), SIL), [])
})

test('resposta mais antiga que a última mensagem dela não tira da fila', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 30))
  respondida(d, J, em(TERCA_10H, 10).getTime())
  assert.deepEqual(prontas(d, em(TERCA_10H, 100), SIL), [J])
  respondida(d, J, em(TERCA_10H, 40).getTime())
  assert.deepEqual(prontas(d, em(TERCA_10H, 200), SIL), [])
})

test('trava com o agente rodando é recusada', () => {
  const d = novoLigado()
  comecou(d, [J], em(TERCA_10H, 0))
  assert.deepEqual(travar(d, em(TERCA_10H, 1)), { ok: false, erro: 'agente-rodando' })
  assert.equal(d.trava, null)
  terminou(d, { ok: true })
  assert.equal(travar(d, em(TERCA_10H, 2)).ok, true)
})

test('trava nunca encurta: a do pedido (600 min) segura mesmo com um W trava no meio', () => {
  const d = novoLigado()
  chegou(d, J, em(TERCA_10H, 0))
  travar(d, em(TERCA_10H, 0), 600)
  const r = travar(d, em(TERCA_10H, 60))
  assert.deepEqual(r, { ok: true, ate: TERCA_10H + 600 * 60_000 })
  assert.deepEqual(prontas(d, em(TERCA_10H, 40 * 60), SIL), [])
})

test('soltar na mão solta a trava', () => {
  const d = novoLigado()
  travar(d, em(TERCA_10H, 0), 600)
  assert.deepEqual(soltarNaMao(d), { ok: true })
  assert.equal(d.trava, null)
})

test('o despertador lembra o modelo de quem ligou as respostas', () => {
  const d = novoDespertador()
  assert.equal(d.modelo, null)
  ligar(d, true, 'claude')
  assert.equal(d.modelo, 'claude')
  ligar(d, true)
  assert.equal(d.modelo, 'claude')
  ligar(d, false)
  assert.equal(d.modelo, 'claude')
  assert.equal(d.ligado, false)
})

test('ligarRespostas: ligar exige o motor do modelo pronto e, recusado, não muda nada', () => {
  const d = novoDespertador()
  d.modelo = 'claude'
  const pronto = (m) => m === 'claude'
  assert.deepEqual(ligarRespostas(d, { ligar: true, modelo: 'deepseek' }, pronto), { ok: false, erro: 'agente-desligado' })
  assert.equal(d.ligado, false)
  assert.equal(d.modelo, 'claude')
  // Sem modelo, vale o atual.
  d.modelo = 'deepseek'
  assert.deepEqual(ligarRespostas(d, { ligar: true }, pronto), { ok: false, erro: 'agente-desligado' })
  assert.equal(d.ligado, false)
  assert.deepEqual(ligarRespostas(d, { ligar: true, modelo: 'claude' }, pronto), { ok: true })
  assert.equal(d.ligado, true)
  assert.equal(d.modelo, 'claude')
})

test('ligarRespostas: desligar só mexe no interruptor, mesmo com modelo e motor fora', () => {
  const d = novoDespertador()
  ligar(d, true, 'claude')
  assert.deepEqual(ligarRespostas(d, { ligar: false, modelo: 'deepseek' }, () => false), { ok: true })
  assert.equal(d.ligado, false)
  assert.equal(d.modelo, 'claude')
})

test('ligarRespostas: ligar sem modelo no bloco recusa', () => {
  const d = novoDespertador()
  assert.deepEqual(ligarRespostas(d, { ligar: true }, (m) => Boolean(m)), { ok: false, erro: 'agente-desligado' })
  assert.equal(d.ligado, false)
  assert.deepEqual(ligarRespostas(d, { ligar: true, modelo: 'claude-code-deepseek' }, (m) => Boolean(m)), { ok: true })
  assert.equal(d.modelo, 'claude-code-deepseek')
})
