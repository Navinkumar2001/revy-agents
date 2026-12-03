import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { configMcpProspeccao } from './prospeccao-mcp.mjs';

test('configMcpProspeccao: só as quatro tools da prospecção e Claude como modelo padrão', () => {
  const c = configMcpProspeccao({ raiz: '/srv/brain', motor: '/srv/brain', pessoa: 'gustavo', env: { PROSPECCAO_TOKEN: 't', PROSPECCAO_PORTA: '9000' }, node: '/usr/bin/node' });
  assert.deepEqual(c, { prospeccao: {
    command: '/usr/bin/node',
    args: [join('/srv/brain', 'ops', 'empresa', 'brain-mcp.mjs')],
    env: { BRAIN_PESSOA: 'gustavo', BRAIN_RAIZ: '/srv/brain', BRAIN_MCP_SO: 'prospeccao', BRAIN_MCP_MODELO_PROSPECCAO: 'claude', PROSPECCAO_TOKEN: 't', PROSPECCAO_PORTA: '9000' },
  } });
});

test('configMcpProspeccao: nenhum outro segredo do env de entrada passa, e variável ausente não vira chave', () => {
  const { prospeccao } = configMcpProspeccao({ raiz: '/r', pessoa: 'g', env: { OPENCODE_API_KEY: 'sk-x', SEGREDO_X: 'y', PROSPECCAO_TOKEN: 't' } });
  assert.ok(!('OPENCODE_API_KEY' in prospeccao.env) && !('SEGREDO_X' in prospeccao.env));
  assert.ok(!('PROSPECCAO_PORTA' in prospeccao.env));
  assert.ok(!JSON.stringify(prospeccao).includes('sk-x'));
  assert.equal(prospeccao.command, process.execPath);
});
