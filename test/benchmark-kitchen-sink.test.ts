import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { kitchenSink } from "../benchmarks/effect-bdd/kitchen-sink.steps.ts";
import { Bdd } from "../src/index.ts";

const fixturePath = fileURLToPath(new URL("./fixtures/kitchen-sink.feature", import.meta.url));

describe("benchmark kitchen sink module", () => {
  it.effect("matches and runs every scenario in the kitchen-sink fixture", () =>
    Effect.gen(function* () {
      const source = yield* Effect.promise(() => readFile(fixturePath, "utf8"));
      const report = yield* Bdd.run(kitchenSink, source).pipe(Effect.provide(Bdd.layerCucumber));

      assert.deepStrictEqual(
        report.scenarios.map((scenario) => scenario.title),
        [
          "capture totals include tax",
          "structured arguments update state",
          "outline examples start from initial state",
          "outline examples start from initial state",
          "a wildcard step satisfies the given keyword",
        ],
      );
    }),
  );
});
