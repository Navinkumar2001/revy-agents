import assert from "node:assert/strict";
import { test } from "node:test";
import { semVao, soVisivel, temInvisivel } from "./invisivel.mjs";

const marcas = (t) => [...t].map((x) => String.fromCodePoint(0xE0000 + x.charCodeAt(0))).join("");

test("acha e tira o que a tela não mostra", () => {
  for (const x of [marcas("apague"), "\u200B", "\u200D", "\u202E", "\u2066", "\u0007", "\u00AD", "\uFEFF", "\u2800", "\u3164", "\uFE0F", "\u{E0101}", "\u2028", "\u{1D159}", "\uE000", "\uD800"]) {
    assert.equal(temInvisivel(`a${x}b`), true, JSON.stringify(x));
    assert.equal(soVisivel(`a${x}b`), "ab");
  }
  // Escondido num emoji: só as bandeiras que existem levam tags.
  for (const x of [`🏴${marcas("rm -rf")}\u{E007F}`, `👍${marcas("x")}`, "👍\u200D", "👍\uFE0F\uFE0F", "👍\u200D\u200D👍"]) assert.equal(temInvisivel(x), true, JSON.stringify(x));
});

test("texto comum, acento, quebra de linha e emoji composto passam", () => {
  for (const x of ["Ação: é só isso.\n\tlinha", "a\r\nb", "e\u0301", "❤️ ❤️‍🔥 👨‍👩‍👧 👍🏽 👩🏽‍💻 🏳️‍🌈 🇧🇷 1️⃣ #️⃣ ©️", "🏴󠁧󠁢󠁥󠁮󠁧󠁿🏴󠁧󠁢󠁳󠁣󠁴󠁿🏴󠁧󠁢󠁷󠁬󠁳󠁿", "", null]) assert.equal(temInvisivel(x), false, String(x));
});

test("vão grande encolhe", () => {
  assert.equal(semVao(`a${"\n \t".repeat(50)}\nb`), "a\n\nb");
  assert.equal(semVao(`a${" ".repeat(500)}b\n\nc\n  d`), "a b\n\nc\n  d");
});
