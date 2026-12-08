// #3 spec v1.5 DEFINITIVA (D146 A, 22/11): nella formazione delle stanze, dopo i filtri reciproci (rigidi),
// prima lo stesso «cosa cerco», poi età vicina (max 12 anni tra il più giovane e il più grande), poi affinità e legami.
// Se non bastano per fare 12: si allarga l'età di 4 anni alla volta e poi si accetta «cosa cerco» diverso,
// sempre dentro i filtri di ciascuno. Solo profili inventati.
import { test } from "node:test";
import assert from "node:assert/strict";
import { componi, compatibili, STANZA } from "../api/stanze.js";

// id mescolati (non in ordine di età), così l'ordine per id non mette insieme per caso le età vicine.
const idDi = (i) => `x${String((i * 37 + 11) % 101).padStart(3, "0")}`;
const p = (i, eta, altro = {}) => ({
  id: idDi(i), eta, presento: i % 2 ? "uomo" : "donna", cerco: i % 2 ? "donne" : "uomini",
  eta_min: 18, eta_max: 60, raggio: "italia", paese: "IT", citta: "milano", ...altro,
});
const etaDi = (persone) => new Map(persone.map((x) => [x.id, x]));
const ampiezza = (stanza, perId) => {
  const e = stanza.map((id) => perId.get(id).eta);
  return Math.max(...e) - Math.min(...e);
};

test("età vicina: 30 persone compatibili di 25–55 anni, ogni stanza con differenza ≤ 12 anni quando si può", () => {
  // Due gruppi che si possono fare entrambi entro 12 anni: 12 persone di 25–36 e 12 di 43–54, più 6 sparse.
  const persone = [
    ...Array.from({ length: 12 }, (_, i) => p(i, 25 + i)),
    ...Array.from({ length: 12 }, (_, i) => p(12 + i, 43 + i)),
    ...Array.from({ length: 6 }, (_, i) => p(24 + i, 37 + i % 6)),
  ];
  const perId = etaDi(persone);
  const { stanze } = componi(persone);
  assert.ok(stanze.length >= 2, "si formano almeno due stanze");
  for (const s of stanze) assert.ok(ampiezza(s, perId) <= 12, `stanza con ${ampiezza(s, perId)} anni di differenza`);
});

test("età vicina: se entro 12 anni non si arriva a 6, si allarga e la stanza si forma lo stesso", () => {
  const persone = Array.from({ length: 8 }, (_, i) => p(i, 25 + i * 5)); // 25–60
  const { stanze, inAttesa } = componi(persone);
  assert.equal(stanze.length, 1);
  assert.equal(stanze[0].length, 8);
  assert.equal(inAttesa.length, 0);
});

test("età vicina: allargando si sceglie prima chi tiene la differenza più piccola", () => {
  // 10 persone tra 30 e 39, poi candidati a 45 e a 58: con 12 posti entrano prima quelli più vicini.
  const persone = [
    ...Array.from({ length: 10 }, (_, i) => p(i, 30 + i)),
    p(10, 45), p(11, 46), p(12, 58), p(13, 59),
  ];
  const perId = etaDi(persone);
  const { stanze } = componi(persone);
  assert.equal(stanze.length, 1);
  assert.equal(stanze[0].length, 12);
  assert.ok(ampiezza(stanze[0], perId) <= 16, `differenza ${ampiezza(stanze[0], perId)}`);
});

test("«cosa cerco»: con risposte uguali disponibili nessuna stanza le mischia", () => {
  const persone = Array.from({ length: 24 }, (_, i) =>
    p(i, 30 + (i % 8), { cosa_cerco: Math.floor(i / 2) % 2 ? "storia_seria" : "senza_fretta" }));
  const perId = etaDi(persone);
  const { stanze } = componi(persone);
  assert.equal(stanze.length, 2);
  for (const s of stanze) assert.equal(new Set(s.map((id) => perId.get(id).cosa_cerco)).size, 1, "una sola risposta per stanza");
});

test("«cosa cerco»: se servono per riempire la stanza, risposte diverse stanno insieme", () => {
  const persone = Array.from({ length: 8 }, (_, i) => p(i, 30 + i, { cosa_cerco: i < 4 ? "storia_seria" : "senza_fretta" }));
  const { stanze } = componi(persone);
  assert.equal(stanze.length, 1);
  assert.equal(stanze[0].length, 8);
});

test("allargando non esce mai dai filtri reciproci", () => {
  // Filtri stretti: nessuno accetta chi ha più di 5 anni di differenza. L'allargamento dell'età non li scavalca.
  const persone = Array.from({ length: 20 }, (_, i) => {
    const eta = 25 + i * 2;
    return p(i, eta, { eta_min: Math.max(18, eta - 5), eta_max: Math.min(60, eta + 5), cosa_cerco: i % 3 ? "storia_seria" : "senza_fretta" });
  });
  const perId = etaDi(persone);
  for (const s of componi(persone).stanze) {
    assert.ok(s.length >= STANZA.minimo && s.length <= STANZA.massimo);
    for (const id of s) {
      const io = perId.get(id);
      const vicini = s.filter((a) => a !== id && compatibili(io, perId.get(a))).length;
      assert.ok(vicini >= STANZA.compatibiliMinimi);
      for (const a of s) {
        const altro = perId.get(a);
        if (a === id || io.presento === altro.presento) continue;
        assert.ok(compatibili(io, altro), `${id} e ${a} sono nella stessa stanza fuori dai filtri`);
      }
    }
  }
});
