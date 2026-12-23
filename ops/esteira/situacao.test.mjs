import test from "node:test";
import assert from "node:assert/strict";
import { situacaoAgora } from "./situacao.mjs";

const agora = Date.parse("2026-12-13T18:00:00Z"); // 15:00 em BRT
const card = { numero: 3, repo: "acme/motor", titulo: "Botão" };
const ev = (tipo, dados, quando = "2026-12-13T17:10:00Z") => ({ tipo, dados, quando: new Date(quando) });
const ENTROU = ev("entrou", { commit: "a".repeat(40), repo: "acme/motor", por: "pr" });
const leitor = (s, repo = "acme/motor") => ({ situacao: async () => s, repo: async () => repo });
const com = (s, lidos = [ENTROU], repo) => situacaoAgora({ card, lidos, deploy: leitor(s, repo), agora, arquivo: "/m/.git/brain-deploy.json" });

test("situação: sem PR, com a PR aberta e depois de entrar na main, sempre com a hora", async () => {
  const sem = await situacaoAgora({ card, lidos: [], agora, arquivo: "/m/.git/brain-deploy.json" });
  assert.match(sem, /^Situação agora \(13\/12 às 15:00/); assert.match(sem, /na VPS, no mesmo servidor do painel/); assert.match(sem, /ainda não tem PR/);
  assert.match(sem, /\/m\/\.git\/brain-deploy\.json/);
  const pr = await situacaoAgora({ card, lidos: [ENTROU, ev("pr", { pr: "https://github.com/acme/motor/pull/1" }, "2026-12-13T17:20:00Z")], agora, arquivo: null });
  assert.match(pr, /PR aberta desde 14:20: https:\/\/github\.com\/acme\/motor\/pull\/1/); assert.doesNotMatch(pr, /deploy/i); assert.doesNotMatch(pr, /VPS/);
  assert.match(await situacaoAgora({ card, lidos: [ev("main", { commit: "abc" }, "2026-12-12T17:10:00Z")], agora, arquivo: null }), /entrou na main em 12\/12 às 14:10/);
});

test("situação: cada estado do deploy em palavras", async () => {
  const casos = [
    [{ fase: "no-ar", quando: new Date("2026-12-13T17:30:00Z") }, /no ar desde 14:30/], [{ fase: "no-ar", quando: null }, /está no ar/],
    [{ fase: "caido", servicos: ["gateway"] }, /subiu, mas não voltou: gateway/], [{ fase: "falhou", motivo: "npm ci falhou" }, /não subiu: npm ci falhou/],
    [{ fase: "subindo" }, /subindo agora/], [{ fase: "esperando-conversa" }, /esperando outra conversa/],
    [{ fase: "segurando", sobeAs: new Date("2026-12-13T18:10:00Z") }, /sobe às 15:10/], [{ fase: "na-main" }, /ainda não subiu/], [{ fase: "proxima-versao" }, /próxima versão/],
    [{ fase: "esperando-testes" }, /quando os testes passarem.*"Publicar agora"/], [{ fase: "testes-falharam" }, /não subiu: os testes falharam.*"Publicar agora"/],
    [{ fase: "testes-nao-rodaram" }, /não rodou os testes.*"Publicar agora"/], [{ fase: "voltou" }, /voltou para a versão anterior.*"Publicar agora"/],
  ];
  for (const [s, frase] of casos) assert.match(await com(s), frase, s.fase);
});

test("situação: só na espera do deploy o agente sabe que publicar já é pelo botão Publicar agora, e que ele não publica", async () => {
  const segurando = await com({ fase: "segurando", sobeAs: new Date("2026-12-13T18:10:00Z"), sha: "a".repeat(40) });
  assert.match(segurando, /sobe às 15:10/);
  assert.match(segurando, /botão "Publicar agora" no card/);
  assert.match(segurando, /não publica, não mexe no deploy e não muda código/);
  for (const s of [{ fase: "subindo" }, { fase: "no-ar", quando: null }, { fase: "na-main" }]) assert.doesNotMatch(await com(s), /Publicar agora/, s.fase);
});

test("situação: outro repo, commit desconhecido ou leitor que falha não falam do deploy; segredo no motivo sai mascarado", async () => {
  assert.doesNotMatch(await com({ fase: "no-ar", quando: null }, [ENTROU], "acme/outro"), /no ar|brain-deploy/);
  assert.doesNotMatch(await com({ fase: "no-ar", quando: null }, [ev("entrou", { commit: null, repo: "acme/motor" })]), /no ar/);
  const quebrado = await situacaoAgora({ card, lidos: [ENTROU], agora, arquivo: null, deploy: { repo: async () => { throw new Error("x"); }, situacao: async () => { throw new Error("x"); } } });
  assert.match(quebrado, /entrou na main/);
  assert.doesNotMatch(await com({ fase: "falhou", motivo: "ghp_abcdefghijklmnopqrstuvwxyz0123456789AB" }), /ghp_abc/);
});
