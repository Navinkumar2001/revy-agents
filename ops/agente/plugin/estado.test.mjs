import assert from "node:assert/strict";
import { test } from "node:test";
import { pastaDoEstado, perfilDoEstado } from "./estado.js";
import { join } from "node:path";

test("sem BRAIN_PERFIL a pasta é ~/.openclaw", () => assert.equal(pastaDoEstado({}, "/h"), join("/h", ".openclaw")));
test("BRAIN_PERFIL=x vira ~/.openclaw-x", () => assert.equal(pastaDoEstado({ BRAIN_PERFIL: "x" }, "/h"), join("/h", ".openclaw-x")));
test("OPENCLAW_STATE_DIR vence", () => assert.equal(pastaDoEstado({ OPENCLAW_STATE_DIR: "/s", BRAIN_PERFIL: "x" }, "/h"), "/s"));
test("perfil de ~/.openclaw é vazio", () => assert.equal(perfilDoEstado("/h/.openclaw"), ""));
test("perfil de ~/.openclaw-x é x", () => assert.equal(perfilDoEstado("/h/.openclaw-x"), "x"));
test("nunca devolve vanusa sem pedir", () => assert.notEqual(perfilDoEstado(pastaDoEstado({}, "/h")), "vanusa"));
