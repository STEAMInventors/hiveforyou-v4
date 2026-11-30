import assert from "node:assert/strict";
import test from "node:test";

import { missingCatalogJsonInTrace, traceHasExamples } from "./assert-packs-traced.mjs";

const catalog = {
  editions: [
    { directory: "drafts/iep-us-federal/v0.5.0", version: "0.5.0" },
    { directory: "drafts/iep-us-federal/v0.5.2", version: "0.5.2" },
  ],
};

const jsonNamesByDirectory = {
  "drafts/iep-us-federal/v0.5.0": ["iep-domain-pack-source.v0.5.0.json"],
  "drafts/iep-us-federal/v0.5.2": [
    "iep-domain-ontology-spec.json",
    "iep-domain-pack-source.v0.5.2.json",
  ],
};

test("fails when a catalog edition directory is absent from the trace", () => {
  const traced = [
    "..\\..\\..\\..\\packs\\drafts\\iep-us-federal\\v0.5.0\\iep-domain-pack-source.v0.5.0.json",
    "../../../../packs/archive/note.md",
  ];
  const missing = missingCatalogJsonInTrace(catalog, jsonNamesByDirectory, traced);
  assert.deepEqual(missing, [
    "packs/drafts/iep-us-federal/v0.5.2/iep-domain-ontology-spec.json",
    "packs/drafts/iep-us-federal/v0.5.2/iep-domain-pack-source.v0.5.2.json",
  ]);
});

test("passes when every catalog edition JSON file is in the trace", () => {
  const traced = [
    "../../../../packs/drafts/iep-us-federal/v0.5.0/iep-domain-pack-source.v0.5.0.json",
    "../../../../packs/drafts/iep-us-federal/v0.5.2/iep-domain-ontology-spec.json",
    "../../../../packs/drafts/iep-us-federal/v0.5.2/iep-domain-pack-source.v0.5.2.json",
  ];
  assert.deepEqual(missingCatalogJsonInTrace(catalog, jsonNamesByDirectory, traced), []);
});

test("does not treat a longer edition directory as a traced match", () => {
  const traced = ["../../../../packs/drafts/iep-us-federal/v0.5.20/iep-domain-pack-source.v0.5.2.json"];
  const missing = missingCatalogJsonInTrace(catalog, jsonNamesByDirectory, traced);
  assert.ok(missing.some((catalogPath) => catalogPath.includes("/v0.5.2/")));
});

test("recognises a traced examples folder", () => {
  assert.equal(traceHasExamples(["../../packs/examples/README.md"]), true);
  assert.equal(traceHasExamples(["../../packs/published/domain-pack-catalog.json"]), false);
});
