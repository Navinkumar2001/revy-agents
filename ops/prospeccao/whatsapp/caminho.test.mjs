import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { FORA, soEmPrints } from './caminho.mjs'

// Uma raiz descartável com prospeccao/prints/, uma pasta vizinha prints-evil/ e um segredo fora.
function montar(t) {
  const raiz = mkdtempSync(join(tmpdir(), 'caminho-'))
  t.after(() => rmSync(raiz, { recursive: true, force: true, maxRetries: 9, retryDelay: 50 }))
  const dados = join(raiz, 'prospeccao', 'prints')
  mkdirSync(join(dados, 'msg'), { recursive: true })
  mkdirSync(join(raiz, 'prints-evil'))
  mkdirSync(join(raiz, 'fora'))
  writeFileSync(join(dados, 'msg', 'oi.txt'), 'oi')
  writeFileSync(join(raiz, 'fora', 'segredo'), 'chave')
  writeFileSync(join(raiz, 'prints-evil', 'x.txt'), 'x')
  for (const p of ['wa-sessao', 'perfil-chrome', 'perfil-instagram']) {
    mkdirSync(join(dados, p))
    writeFileSync(join(dados, p, 'creds.json'), '{}')
  }
  return { raiz, dados }
}

const recusa = (fn) => assert.throws(fn, (e) => e.code === FORA)

test('soEmPrints aceita arquivo dentro de prints (ler e gravar, absoluto e relativo ao cwd)', (t) => {
  const { dados } = montar(t)
  const real = realpathSync.native(dados)
  assert.equal(soEmPrints(join(dados, 'msg', 'oi.txt'), { pasta: dados }), join(real, 'msg', 'oi.txt'))
  assert.equal(soEmPrints(relative(process.cwd(), join(dados, 'msg', 'oi.txt')), { pasta: dados }), join(real, 'msg', 'oi.txt'))
  // Gravar: o arquivo (e até a pasta) ainda não existe.
  assert.equal(soEmPrints(join(dados, 'novo.json'), { pasta: dados, gravar: true }), join(real, 'novo.json'))
  assert.equal(soEmPrints(join(dados, 'msg', 'sub', 'novo.json'), { pasta: dados, gravar: true }), join(real, 'msg', 'sub', 'novo.json'))
})

test('soEmPrints recusa fora de prints: relativo com .., absoluto, pasta vizinha, a própria dados', (t) => {
  const { raiz, dados } = montar(t)
  for (const gravar of [false, true]) {
    recusa(() => soEmPrints(join(dados, '..', '..', 'fora', 'segredo'), { pasta: dados, gravar }))
    recusa(() => soEmPrints(relative(process.cwd(), join(raiz, 'fora', 'segredo')), { pasta: dados, gravar }))
    recusa(() => soEmPrints(join(tmpdir(), 'qualquer.txt'), { pasta: dados, gravar }))
    recusa(() => soEmPrints(join(raiz, 'prints-evil', 'x.txt'), { pasta: dados, gravar }))
    recusa(() => soEmPrints(dados, { pasta: dados, gravar }))
    recusa(() => soEmPrints('', { pasta: dados, gravar }))
    recusa(() => soEmPrints(undefined, { pasta: dados, gravar }))
  }
})

test('soEmPrints recusa as pastas de sessão e perfil dentro de prints', (t) => {
  const { dados } = montar(t)
  for (const p of ['wa-sessao', 'perfil-chrome', 'perfil-instagram']) {
    for (const gravar of [false, true]) {
      recusa(() => soEmPrints(join(dados, p, 'creds.json'), { pasta: dados, gravar }))
      recusa(() => soEmPrints(join(dados, p, 'novo.json'), { pasta: dados, gravar }))
      recusa(() => soEmPrints(join(dados, p), { pasta: dados, gravar }))
    }
  }
})

test('soEmPrints segue links: um link dentro de prints que aponta para fora é recusado', (t) => {
  const { raiz, dados } = montar(t)
  // junction: no Windows não pede privilégio; no Linux vira um link de pasta comum.
  symlinkSync(join(raiz, 'fora'), join(dados, 'atalho'), 'junction')
  symlinkSync(join(dados, 'wa-sessao'), join(dados, 'sessao2'), 'junction')
  // Link quebrado: gravar por ele criaria o alvo fora.
  symlinkSync(join(raiz, 'fora', 'nao-existe'), join(dados, 'quebrado'), 'junction')
  for (const gravar of [false, true]) {
    recusa(() => soEmPrints(join(dados, 'quebrado'), { pasta: dados, gravar }))
    recusa(() => soEmPrints(join(dados, 'quebrado', 'novo.json'), { pasta: dados, gravar }))
    recusa(() => soEmPrints(join(dados, 'atalho', 'segredo'), { pasta: dados, gravar }))
    recusa(() => soEmPrints(join(dados, 'atalho', 'novo.json'), { pasta: dados, gravar }))
    recusa(() => soEmPrints(join(dados, 'sessao2', 'creds.json'), { pasta: dados, gravar }))
  }
})

test('soEmPrints recusa link de arquivo para fora e link quebrado (quando o sistema deixa criar)', (t) => {
  const { raiz, dados } = montar(t)
  try {
    symlinkSync(join(raiz, 'fora', 'segredo'), join(dados, 'msg', 'link.txt'), 'file')
    symlinkSync(join(raiz, 'fora', 'nao-existe'), join(dados, 'msg', 'quebrado.txt'), 'file')
  } catch (e) {
    if (e.code === 'EPERM') return t.skip('sem permissão para link de arquivo')
    throw e
  }
  for (const gravar of [false, true]) {
    recusa(() => soEmPrints(join(dados, 'msg', 'link.txt'), { pasta: dados, gravar }))
    recusa(() => soEmPrints(join(dados, 'msg', 'quebrado.txt'), { pasta: dados, gravar }))
  }
})

test('soEmPrints com prints que não existe recusa tudo', (t) => {
  const { raiz } = montar(t)
  recusa(() => soEmPrints(join(raiz, 'nada', 'x.txt'), { pasta: join(raiz, 'nada') }))
})
