import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EXEMPLO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".env.example");

// O gateway.sh faz `source .env` com set -euo pipefail: um valor de exemplo com < > ou espaço derruba o gateway.
test(".env.example copiado para .env passa por `source` no bash com set -euo pipefail", () => {
  const r = spawnSync("bash", ["-c", 'set -euo pipefail; source "$1"', "bash", EXEMPLO], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});
