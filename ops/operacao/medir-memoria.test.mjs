import { test } from "node:test";
import assert from "node:assert/strict";
import { lerFree, somarClaude, somarNavegador, lerTmp, pico, montarAmostra } from "./medir-memoria.mjs";

const FREE = `               total        used        free      shared  buff/cache   available
Mem:            7751        2100        3000          50        2650        5120
Swap:           2047           0        2047
`;

const DF = `Filesystem     1M-blocks  Used Available Use% Mounted on
tmpfs               3875   120      3755   4% /tmp
`;

const PS = `1024000 /home/brain/.local/bin/claude --print --output-format stream-json
 512000 claude --resume abc
 900000 systemd-run --user --scope -p MemoryMax=2G /home/brain/.local/bin/claude --print
  80000 node server.mjs
`;

const PS_FINO = `100000 claude
200000 /home/gustavo/.local/bin/claude -p oi
300000 node /x/node_modules/@anthropic-ai/claude-code/cli.js -p
 50000 node --test ops/claude-code/execucao.test.mjs
 60000 node /home/gustavo/motor/site/servidor/server.mjs
 70000 tail /var/log/claude/x
`;

const PS_NAV = `700000 /usr/lib/chromium/chromium --headless --remote-debugging-port=9222
300000 /usr/lib/chromium/chromium --type=renderer
1024000 /home/brain/.local/bin/claude --print
`;

test("lerFree le total, disponivel e swap usado", () => {
  assert.deepEqual(lerFree(FREE), { totalMb: 7751, disponivelMb: 5120, swapUsadoMb: 0 });
});

test("somarClaude conta so os claude e ignora systemd-run, choom e env", () => {
  assert.deepEqual(somarClaude(PS), { processos: 2, rssMb: 1500 });
  const extra = PS + "100 choom -n 500 -- /home/x/claude\n100 env FOO=1 claude --print\n";
  assert.deepEqual(somarClaude(extra), { processos: 2, rssMb: 1500 });
});

test("somarNavegador conta chrome e chromium pelo primeiro token", () => {
  assert.deepEqual(somarNavegador(PS_NAV), { processos: 2, rssMb: Math.round(1000000 / 1024) });
  assert.deepEqual(somarNavegador(PS), { processos: 0, rssMb: 0 });
});

test("lerTmp le o usado de df -m /tmp", () => {
  assert.deepEqual(lerTmp(DF), { usadoMb: 120 });
});

test("pico: menor disponivel e maiores dos outros campos", () => {
  const a = (disponivelMb, swapUsadoMb, claude, proc, nav, tmp) => ({ disponivelMb, swapUsadoMb, claudeMb: claude, processos: proc, navegadorMb: nav, tmpMb: tmp });
  assert.deepEqual(
    pico([a(5000, 0, 1000, 2, 0, 100), a(3000, 50, 2500, 4, 700, 300), a(4000, 10, 1800, 3, 200, 200)]),
    { menorDisponivelMb: 3000, maiorSwapMb: 50, maiorClaudeMb: 2500, maxProcessos: 4, maiorNavegadorMb: 700, maiorTmpMb: 300 },
  );
});

test("somarClaude: so o binario claude ou node com claude-code/cli.js", () => {
  assert.deepEqual(somarClaude(PS_FINO), { processos: 3, rssMb: Math.round(600000 / 1024) });
});

test("lerFree e lerTmp devolvem null com lixo", () => {
  assert.equal(lerFree("free: command not found"), null);
  assert.equal(lerFree(""), null);
  assert.equal(lerTmp(""), null);
  assert.equal(lerTmp("df: erro\nlixo"), null);
});

test("montarAmostra descarta falha, timeout e saida ilegivel; pico ignora descartadas", () => {
  const ok = (stdout) => ({ status: 0, stdout, stderr: "" });
  const boa = montarAmostra(ok(FREE), ok(PS), ok(DF));
  assert.equal(boa.disponivelMb, 5120);
  assert.equal(montarAmostra({ status: 1, stdout: "", stderr: "x" }, ok(PS), ok(DF)), null);
  assert.equal(montarAmostra(ok(FREE), { status: null, stdout: "", stderr: "", timeout: true }, ok(DF)), null);
  assert.equal(montarAmostra(ok(FREE), ok(PS), ok("lixo")), null);
  const amostras = [boa, montarAmostra(ok("lixo"), ok(PS), ok(DF))].filter(Boolean);
  assert.equal(pico(amostras).menorDisponivelMb, 5120);
});
