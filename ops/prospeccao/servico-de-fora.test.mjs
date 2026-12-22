import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { comandosSystemd, gerarUnits, unitDoServico } from "../operacao/servico.mjs";

// No Windows o join usa barra invertida (e a unit a escapa); a unit é de Linux, então comparo só com "/".
const barras = (texto) => texto.replace(/\\+/g, "/");
const LACERDA = { motor: "/r", workspace: "/w", node: "/home/g/.nvm/versions/node/v24/bin/node", deFora: "/home/g/servicos/lacerda-tech", casa: "/home/g" };

test("lacerda avisa pelo avisar.mjs do motor", () => {
  assert.match(unitDoServico("lacerda-prospeccao", { motor: "/m", workspace: "/w", node: "/n/node", casa: "/h" }).service, /\/m\/ops\/canal\/avisar\.mjs/);
});

test("unit da Lacerda: roda o servidor da prospecção no clone, com as variáveis e o claude no PATH, sem segredo", () => {
  const { timer, service: bruto } = unitDoServico("lacerda-prospeccao", LACERDA);
  const service = barras(bruto);
  assert.equal(timer, null);
  assert.match(service, /WorkingDirectory=\/home\/g\/servicos\/lacerda-tech\n/);
  assert.match(service, /ExecStart=\/home\/g\/\.nvm\/versions\/node\/v24\/bin\/node prospeccao\/servidor\.mjs\n/);
  assert.match(service, /Environment=PROSPECCAO_PAINEL=nenhum\n/);
  assert.match(service, /Environment=PROSPECCAO_AGENTE=openclaw\n/);
  assert.match(service, /Environment=PROSPECCAO_CONSTRUTOR=claude\n/);
  // O segredo e a sessão do WhatsApp ficam fora do clone (virada do DeepSeek, 02/12): sem estas linhas o servidor
  // sobe sem PROSPECCAO_TOKEN e com a sessão vazia do clone.
  assert.match(service, /EnvironmentFile=\/home\/g\/\.config\/lacerda-prospeccao\/env\n/);
  assert.match(service, /Environment="?PROSPECCAO_SESSAO=\/home\/g\/\.local\/share\/lacerda-prospeccao\/wa-sessao"?\n/);
  assert.match(service, /Environment="PROSPECCAO_AVISO_CMD=\/home\/g\/\.nvm\/versions\/node\/v24\/bin\/node \/r\/ops\/canal\/avisar\.mjs"\n/);
  assert.match(service, /Environment="?PATH=\/home\/g\/\.nvm\/versions\/node\/v24\/bin:\/home\/g\/\.local\/bin:\/usr\/local\/bin:\/usr\/bin:\/bin"?\n/);
  assert.match(service, /Environment=TZ=America\/Sao_Paulo/);
  assert.match(service, /Restart=always\nRestartSec=10\n/);
  assert.match(service, /WantedBy=default\.target/);
  assert.doesNotMatch(service, /--env-file|PROSPECCAO_TOKEN/);
});

test("unit da Lacerda: sem a pasta informada, o padrão é ~/servicos/lacerda-tech", () => {
  const service = barras(unitDoServico("lacerda-prospeccao", { motor: "/r", workspace: "/w", node: "/n/node", casa: "/home/g" }).service);
  assert.match(service, /WorkingDirectory=\/home\/g\/servicos\/lacerda-tech\n/);
});

test("gerarUnits: a unit da Lacerda só sai com o clone (prospeccao/servidor.mjs) e sem o prefixo brain-", () => {
  const raiz = mkdtempSync(join(tmpdir(), "brain-units-"));
  const clone = mkdtempSync(join(tmpdir(), "lacerda-"));
  const nomes = (feitos) => feitos.map((f) => f.nome);
  assert.ok(!nomes(gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", deFora: clone })).includes("lacerda-prospeccao"));
  mkdirSync(join(clone, "prospeccao"));
  writeFileSync(join(clone, "prospeccao", "servidor.mjs"), "");
  const feitos = gerarUnits({ workspace: raiz, motor: "/m", node: "/n/node", deFora: clone });
  const f = feitos.find((x) => x.nome === "lacerda-prospeccao");
  assert.deepEqual(f.arquivos.map((a) => basename(a)), ["lacerda-prospeccao.service"]);
  assert.ok(readFileSync(f.arquivos[0], "utf8").includes(`WorkingDirectory=${clone}\n`));
  const cmds = comandosSystemd(feitos);
  assert.ok(cmds.some((c) => c.startsWith("cp ") && c.includes("lacerda-prospeccao.service")));
  assert.ok(cmds.includes("systemctl --user enable --now lacerda-prospeccao.service"));
  assert.ok(cmds.includes("systemctl --user disable --now lacerda-prospeccao.service"));
});
