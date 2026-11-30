import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ambienteDoFilho } from './ambiente.mjs';

const chavesDoEnvExample = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8')
  .split('\n').map((l) => /^#?\s*([A-Z][A-Z0-9_]+)=/.exec(l)?.[1]).filter(Boolean);

test('o ambiente montado não leva nenhuma chave do .env.example nem GH_TOKEN/GITHUB_TOKEN', () => {
  const cheio = { PATH: '/bin', HOME: '/h', USER: 'g', LANG: 'pt_BR.UTF-8', LC_ALL: 'x', TZ: 'America/Sao_Paulo', TERM: 'xterm', TMPDIR: '/t', GH_TOKEN: 'a', GITHUB_TOKEN: 'b', GH_CONFIG_DIR: '/h/.config/gh', ANTHROPIC_BASE_URL: 'x', CLAUDE_CODE_USE_BEDROCK: '1' };
  for (const k of chavesDoEnvExample) cheio[k] = 'segredo';
  assert.ok(chavesDoEnvExample.length > 20, 'leu o .env.example');
  const e = ambienteDoFilho(cheio, { ghConfigDir: '/vazio' });
  for (const k of [...chavesDoEnvExample, 'GH_TOKEN', 'GITHUB_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK']) assert.equal(Object.hasOwn(e, k), false, k);
  assert.ok(!Object.values(e).includes('segredo'));
  assert.equal(e.GH_CONFIG_DIR, '/vazio', 'gh aponta para uma pasta vazia');
  for (const k of ['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'TZ', 'TERM', 'TMPDIR']) assert.equal(e[k], cheio[k], k);
});
