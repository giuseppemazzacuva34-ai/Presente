// D158 B (Giuseppe, 30/11): niente stanza straordinaria nel test interno; la prima stanza si forma lunedì 7/12.
// Il workflow «Stanze» non deve offrire il modo che scrive la stanza straordinaria (resta solo la prova, che legge e conta).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const yml = readFileSync(new URL("../.github/workflows/stanze.yml", import.meta.url), "utf8");
const riga = yml.split("\n").find((r) => r.trim().startsWith("options:"));

test("D158 B: il workflow Stanze non offre il modo «straordinaria» che scrive", () => {
  assert.ok(riga, "riga options presente");
  const modi = riga.replace(/.*\[/, "").replace(/\].*/, "").split(",").map((s) => s.trim());
  assert.deepEqual(modi, ["prova", "automatico", "straordinaria_prova"]);
});
