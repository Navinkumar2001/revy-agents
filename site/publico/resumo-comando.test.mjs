import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumirComando } from './resumo-comando.mjs';

const r = (cmd) => { const x = resumirComando(cmd); return x.detalhe ? `${x.frase} · ${x.detalhe}` : x.frase; };

// Comandos reais dos traces da VPS (~/.openclaw/passos/*.jsonl, 19 dez 2026), do Desenvolvedor e da Revy.
const CASOS = [
  ['node --test ops/comum/util.test.mjs 2>&1 | tail -12', 'Rodando testes · util.test.mjs'],
  ['node --test a.test.mjs b.test.mjs c.test.mjs', 'Rodando testes · 3 arquivos'],
  ['for f in desktop/local/tarefa.test.mjs ops/agente/modelo.test.mjs ops/arquivos/arquivos.test.mjs ops/arquivos/design.test.mjs; do echo "== $f"; node --test $f 2>&1 | tail -3; done', 'Rodando testes · 4 arquivos'],
  ['ls node_modules >/dev/null 2>&1 && echo has-nm || echo no-nm; for f in desktop/local/tarefa.test.mjs ops/agente/modelo.test.mjs ops/comum/util.test.mjs; do node --test $f; done', 'Rodando testes · 3 arquivos'],
  ['for f in ops/operacao/deploy.test.mjs ops/operacao/estado-do-deploy.test.mjs ops/esteira/situacao.test.mjs ops/esteira/no-ar.test.mjs; do echo "== $f"; timeout 300 node --test $f 2>&1 | grep -E \'^# (tests|pass|fail|skipped)|^not ok\'; done', 'Rodando testes · 4 arquivos'],
  ['export BRAIN_WORKSPACE=/home/gustavo/gustavo-brain; for f in site/servidor/agentes.test.mjs site/publico/espera.test.mjs site/publico/agente-form.test.mjs ops/comum/sem-gustavo.test.mjs; do echo "== $f"; node --test "$f" 2>&1 | grep -E \'^# (tests|pass|fail|skipped)|^not ok\' ; done', 'Rodando testes · 4 arquivos'],
  ['for f in *.test.mjs; do node --test "$f"; done', 'Rodando testes · *.test.mjs'],
  ['timeout 300 node --test ops/operacao/estado-do-deploy.test.mjs 2>&1 | tail -30', 'Rodando testes · estado-do-deploy.test.mjs'],
  ['BRAIN_WORKSPACE=/home/gustavo/gustavo-brain node --test ops/agente/modelo.test.mjs ops/agente/config.test.mjs 2>&1 | tail -15', 'Rodando testes · 2 arquivos'],
  ['env -u BRAIN_WORKSPACE -u BRAIN_RAIZ node --test --test-name-pattern="reserva padrão" ops/agente/modelo.test.mjs 2>&1 | tail -15', 'Rodando testes · modelo.test.mjs'],
  ['npm ci --silent 2>&1 | tail -3; BRAIN_WORKSPACE=/home/gustavo/gustavo-brain node --test ops/agente/modelo.test.mjs ops/agente/config.test.mjs 2>&1 | grep -E "^# (pass|fail|skipped)|^not ok"', 'Rodando testes · 2 arquivos'],
  ['E=/home/gustavo/gustavo-brain/estado/esteira/10; cat $E/antes.txt; echo ====; node --test ops/skills/skills-repo.test.mjs 2>&1 | grep -E \'^x\' ; node --test ops/testes/sem-vanusa.test.mjs 2>&1 | grep -E \'^x\'', 'Rodando testes · 2 arquivos'],
  ['export BRAIN_DB_URL_TESTE="$(echo "$BRAIN_DB_URL_TESTE" | sed \'s#/brain_teste#/qa_card8_tmp#\')" && timeout 500 node --test site/servidor/conversa-agente-layout.test.mjs 2>&1 | grep -E \'^x\'', 'Rodando testes · conversa-agente-layout.test.mjs'],
  ['npm test', 'Rodando testes'],
  ['npm run -s test 2>&1 | tail -20', 'Rodando testes'],
  ['npx playwright test site/e2e/chat.spec.mjs', 'Rodando testes de tela · chat.spec.mjs'],
  ['npm ci', 'Instalando dependências'],
  ['npm install --no-audit 2>&1 | tail -5', 'Instalando dependências'],
  ['ls node_modules >/dev/null 2>&1 && echo has-nm || echo no-nm', 'Conferindo as dependências'],
  ['git status --short', 'Conferindo o que mudou'],
  ['git diff origin/main --stat | tail -5', 'Conferindo o que mudou'],
  ['git log --oneline -3 && git status --short', 'Conferindo o que mudou'],
  ['git rev-parse origin/main && git log origin/main..HEAD --oneline && git diff --merge-base origin/main --stat && git ls-files --others --exclude-standard', 'Conferindo o que mudou'],
  ['git fetch -q origin 2>&1 | tail -1; git status --short | head; echo ---; git diff --stat origin/main...HEAD | tail -30', 'Atualizando do GitHub'],
  ['git -C ~/repos/vagas fetch origin && git -C ~/repos/vagas show origin/main:candidaturas.md', 'Atualizando do GitHub'],
  ['git push origin HEAD', 'Mandando para o GitHub'],
  ['gh pr create --repo gustavocardoso/vagas --base main --draft --title "x" --body-file /tmp/pr_body.md', 'Abrindo a PR'],
  ['gh pr view 5 --repo gustavocardoso/vagas --json number,title,state', 'Olhando o GitHub'],
  ['cd ~/motor && W=/home/gustavo/gustavo-brain/.claude/worktrees/6446e4bd; BRAIN_RAIZ=$W npm run -s lint 2>&1 | tail -25', 'Conferindo o estilo do código'],
  ["python3 - <<'PY'\nimport json\nprint(json.dumps({}))\nPY", 'Rodando um script · Python'],
  ["cd /tmp && python3 - <<'PY' > pr_body.md\nfrom pathlib import Path\nPY", 'Rodando um script · Python'],
  ['sed -n 1,200p ~/motor/ops/conexoes/composio-mcp.mjs', 'Lendo arquivos'],
  ['grep -rn "TODO" ops | head', 'Procurando nos arquivos'],
  ["systemctl --user --no-pager --plain status brain-gateway 2>/dev/null | head -6; echo ---; journalctl --user -u brain-gateway --since \"12:17\" --no-pager 2>/dev/null | tail -30", 'Olhando o servidor'],
  ['sleep 20; systemctl --user --no-pager --plain status brain-gateway 2>/dev/null | head -8', 'Olhando o servidor'],
  ['cd /home/gustavo/repos/.worktrees/brain-motor/baa57f53', 'Entrando na pasta · baa57f53'],
  // Desconhecido: o primeiro comando, sem redirecionamento nem pipe, cortado.
  ["openclaw mcp status 2>&1 | head -60; echo ===; openclaw mcp probe composio_gustavo 2>&1 | head -60", 'Rodando um comando · openclaw mcp status'],
  ['cd ~/servicos/lacerda-tech/prospeccao && node wa.mjs status; echo "==== logs ===="; ls -lt dados/agente-log/*.log | head -5', 'Rodando um comando · node wa.mjs status'],
  ['date -u +"%Y-%m-%dT%H:%M:%SZ"', 'Rodando um comando · date -u +"%Y-%m-%dT%H:%M:%SZ"'],
];

for (const [cmd, esperado] of CASOS) {
  test(`resumo: ${cmd.split('\n')[0].slice(0, 70)}`, () => assert.equal(r(cmd), esperado));
}

test('resumo: comando desconhecido e longo é cortado em 60 letras, com reticências', () => {
  const x = resumirComando(`openclaw agent exec --json --timeout 180 "Use a ferramenta de navegador para abrir https://example.com"`);
  assert.equal(x.frase, 'Rodando um comando');
  assert.ok(x.detalhe.length <= 60, x.detalhe);
  assert.ok(x.detalhe.endsWith('…'));
  assert.ok(!x.detalhe.includes('2>&1'));
});

test('resumo: vazio, nulo e só ruído não quebram', () => {
  assert.deepEqual(resumirComando(''), { frase: 'Rodando um comando', detalhe: '' });
  assert.deepEqual(resumirComando(null), { frase: 'Rodando um comando', detalhe: '' });
  assert.equal(resumirComando('echo oi').frase, 'Rodando um comando');
});

test('resumo: o detalhe nunca traz pipe nem redirecionamento', () => {
  for (const [cmd] of CASOS) {
    const { detalhe } = resumirComando(cmd);
    assert.ok(!/\|\s|2>&1|>\/dev\/null/.test(detalhe), `${cmd} -> ${detalhe}`);
  }
});
