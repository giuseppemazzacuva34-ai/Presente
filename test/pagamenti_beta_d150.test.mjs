// D150 (Giuseppe ha scelto B il 22/11): pagamento vero con Gomry nella beta SOLO se entro l'1/12 c'erano commissioni
// Gomry, contratto per i dati e ok del legale, con una decisione di Giuseppe. L'1/12 è passato senza quella decisione:
// vale A, crediti di prova. Questo test tiene spento l'interruttore nella configurazione pubblicata.
// Linea A (sviluppatore). Nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pagamentiAccesi } from "../worker/coin_api.js";

const conf = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");

test("D150: wrangler.jsonc non accende PAGAMENTI_GOMRY (beta con crediti di prova)", () => {
  assert.doesNotMatch(conf, /"PAGAMENTI_GOMRY"\s*:\s*"si"/);
});

test("D150: senza la variabile i pagamenti restano spenti", () => {
  assert.equal(pagamentiAccesi({}), false);
  assert.equal(pagamentiAccesi(undefined), false);
  assert.equal(pagamentiAccesi({ PAGAMENTI_GOMRY: "no" }), false);
});
