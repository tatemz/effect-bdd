import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, FileSystem, Option, Path, Predicate } from "effect";
import { TestClock } from "effect/testing";
import { CliError, Command } from "effect/cli";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { cli } from "../src/main.ts";

const execFilePromise = promisify(execFile);

const runCli = (args: ReadonlyArray<string>) => Command.runWith(cli, { version: "0.0.0" })(args);

const childOutput = (error: unknown): { readonly stdout: string; readonly stderr: string } => ({
  stdout: stringProperty(error, "stdout") ?? "",
  stderr: stringProperty(error, "stderr") ?? "",
});

const stringProperty = (value: unknown, key: string): string | undefined => {
  if (!Predicate.hasProperty(value, key)) {
    return undefined;
  }
  const property = value[key];
  return Predicate.isString(property) ? property : undefined;
};

describe("cli", () => {
  it.effect("runs through the Node bin entrypoint", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const bddRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
        const repoRoot = path.dirname(path.dirname(bddRoot));
        const fixtureRoot = path.join(bddRoot, "test", "fixtures");
        const result = yield* Effect.promise(() =>
          execFilePromise(
            process.execPath,
            [
              path.join(bddRoot, "src", "bin.ts"),
              "--features",
              path.join(fixtureRoot, "*.feature"),
              "--steps",
              path.join(fixtureRoot, "*.step.ts"),
              "--reporter",
              "text",
              "--parallel",
              "2",
            ],
            { cwd: repoRoot },
          ),
        );

        assert.match(result.stdout, /Scenarios: 27 total, 0 failed, 27 passed \(\d+ms\)/);
        assert.strictEqual(/Discovery:/.test(result.stdout), false);
        assert.strictEqual(/RUNNING .*fixtures/.test(result.stdout), false);
        assert.strictEqual(/PASS .*fixtures/.test(result.stdout), false);
        assert.strictEqual(/RUNNING .*fixtures/.test(result.stderr), false);
        assert.strictEqual(/PASS .*fixtures/.test(result.stderr), false);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("writes passing scenarios to stdout in verbose text output", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const bddRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
        const repoRoot = path.dirname(path.dirname(bddRoot));
        const fixtureRoot = path.join(bddRoot, "test", "fixtures");
        const result = yield* Effect.promise(() =>
          execFilePromise(
            process.execPath,
            [
              path.join(bddRoot, "src", "bin.ts"),
              "--features",
              path.join(fixtureRoot, "*.feature"),
              "--steps",
              path.join(fixtureRoot, "*.step.ts"),
              "--reporter",
              "text",
              "--verbose",
            ],
            { cwd: repoRoot },
          ),
        );

        assert.match(result.stdout, /Scenarios: 27 total, 0 failed, 27 passed \(\d+ms\)/);
        assert.match(result.stdout, /PASS .*Minimal \/ minimalistic/);
        assert.strictEqual(/RUNNING .*Minimal \/ minimalistic/.test(result.stderr), false);
        assert.strictEqual(/PASS .*Minimal \/ minimalistic/.test(result.stderr), false);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("writes failure detail to stdout and leaves progress off a pipe", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Fails
    Given a clean counter
    When the counter is read
    Then the counter is 1
`,
          steps: counterStepsFor(`
  Bdd.scenario("Fails").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const path = yield* Path.Path;
        const bddRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
        const result = yield* Effect.promise(async () => {
          try {
            return await execFilePromise(
              process.execPath,
              [
                path.join(bddRoot, "src", "bin.ts"),
                "--features",
                fixture.path("*.feature"),
                "--steps",
                fixture.path("*.mjs"),
                "--reporter",
                "text",
              ],
              { cwd: bddRoot },
            );
          } catch (error) {
            return childOutput(error);
          }
        });

        assert.match(result.stdout ?? "", /FAIL .*counter\.feature:7/);
        assert.match(result.stdout ?? "", /Cause: expected 1, got 0/);
        assert.strictEqual(/RUNNING/.test(result.stderr ?? ""), false);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("colors the failure status when FORCE_COLOR is set", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Fails
    Given a clean counter
    When the counter is read
    Then the counter is 1
`,
          steps: counterStepsFor(`
  Bdd.scenario("Fails").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const path = yield* Path.Path;
        const bddRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
        const env = { ...process.env, FORCE_COLOR: "1" };
        delete env.NO_COLOR;
        const result = yield* Effect.promise(async () => {
          try {
            return await execFilePromise(
              process.execPath,
              [
                path.join(bddRoot, "src", "bin.ts"),
                "--features",
                fixture.path("*.feature"),
                "--steps",
                fixture.path("*.mjs"),
                "--reporter",
                "text",
              ],
              { cwd: bddRoot, env },
            );
          } catch (error) {
            return childOutput(error);
          }
        });

        assert.ok((result.stdout ?? "").includes("\u001b[31mFAIL\u001b[0m"));
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("runs checked-in feature and step fixtures", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const path = yield* Path.Path;
        const fixtureRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
        const textReport = yield* makeReportFile("e2e-report.txt");

        yield* runCli([
          "--features",
          path.join(fixtureRoot, "*.feature"),
          "--steps",
          path.join(fixtureRoot, "*.step.ts"),
          "--reporter",
          "text",
          "--output-file.text",
          textReport,
          "--verbose",
          "--parallel",
          "2",
        ]);

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);

        assert.match(text, /Scenarios: 27 total, 0 failed, 27 passed \(\d+ms\)/);
        assert.match(text, /Feature files:/);
        assert.match(text, /Step modules:/);
        assert.match(text, /Feature definitions:/);
        assert.match(text, /Selected scenarios:/);
        assert.match(text, /Minimal \/ minimalistic/);
        assert.match(text, /Some rules \/ A \/ Example A/);
        assert.match(text, /DocString variations \/ minimalistic/);
        assert.match(
          text,
          /Effect BDD kitchen sink \/ Checkout totals \/ capture totals include tax/,
        );
        assert.match(
          text,
          /Effect BDD kitchen sink \/ Checkout totals \/ outline examples start from initial state/,
        );
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("runs repeated feature and step globs with text and html reporters", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Increment
    Given a clean counter
    When increment
    Then the counter is 1

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: counterStepsFor(`
  Bdd.scenario("Increment").pipe(givenCleanCounter, whenIncrement, thenCounterIs),
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });

        const textReport = fixture.path("report.txt");
        const htmlReport = fixture.path("report.html");

        yield* runCli([
          "--features",
          fixture.path("*.feature"),
          "--steps",
          fixture.path("*.mjs"),
          "--reporter",
          "text",
          "--reporter",
          "html",
          "--output-file.text",
          textReport,
          "--output-file.html",
          htmlReport,
          "--verbose",
          "--parallel",
          "2",
        ]).pipe(Effect.provide(NodeServices.layer));

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);
        const html = yield* fs.readFileString(htmlReport);

        assert.match(text, /Scenarios: 2 total, 0 failed, 2 passed \(\d+ms\)/);
        assert.match(
          text,
          /Discovery: 1 feature file\(s\), 1 step module\(s\), 1 feature definition\(s\), 2 scenario\(s\) \(2 selected\)/,
        );
        assert.ok(text.indexOf("PASS ") < text.lastIndexOf("PASS "));
        assert.match(html, /effect-bdd report/);
        assert.match(html, /Starts clean/);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("emits reports before failing the command when a scenario fails", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Fails
    Given a clean counter
    When the counter is read
    Then the counter is 1
`,
          steps: counterStepsFor(`
  Bdd.scenario("Fails").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const textReport = fixture.path("failure.txt");

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            textReport,
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);

        assert.match(text, /Scenarios: 1 total, 1 failed, 0 passed \(\d+ms\)/);
        assert.match(text, /FAIL .*counter\.feature:\d+ Counter \/ Fails/);
        assert.match(text, /Cause: expected 1, got 0/);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("closes earlier scenario providers when a later provider fails setup", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Scenario providers

  Scenario: Later provider setup fails
    Given the scenario runs
    When the scenario acts
    Then the scenario finishes
`,
          steps: providerCleanupSteps,
        });

        const exit = yield* Effect.exit(
          runCli(["--features", fixture.path("*.feature"), "--steps", fixture.path("*.mjs")]).pipe(
            Effect.provide(NodeServices.layer),
          ),
        );

        assert.strictEqual(Exit.isFailure(exit), true);

        const fs = yield* FileSystem.FileSystem;
        const events = yield* fs.readFileString(fixture.path("events.log"));

        // The earlier provider is released, the failing provider never reaches
        // its steps, and the error tap observes the setup failure afterwards.
        assert.strictEqual(events, "database:acquire\nmessage:setup\ndatabase:release\ntapError\n");
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("fails a scenario when a step exceeds --step-timeout", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Timeouts

  Scenario: Hangs
    Given a step that hangs
    When the step hangs
    Then the step completes
`,
          steps: `
import { Bdd } from "effect-bdd"
import { Effect } from "effect"

export const timeouts = Bdd.feature("Timeouts").pipe(
  Bdd.scenario("Hangs").pipe(
    Bdd.given\`a step that hangs\`(() => Effect.succeed(0)),
    Bdd.when\`the step hangs\`(() => Effect.sleep("50 millis")),
    Bdd.then\`the step completes\`((state) => Effect.succeed(state))
  )
)
`,
        });
        const textReport = fixture.path("timeout.txt");

        const exit = yield* Effect.exit(
          TestClock.withLive(
            runCli([
              "--features",
              fixture.path("*.feature"),
              "--steps",
              fixture.path("*.mjs"),
              "--reporter",
              "text",
              "--output-file.text",
              textReport,
              "--step-timeout",
              "1 millis",
            ]).pipe(Effect.provide(NodeServices.layer)),
          ),
        );

        assert.strictEqual(Exit.isFailure(exit), true);

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);

        assert.match(text, /Scenarios: 1 total, 1 failed, 0 passed \(\d+ms\)/);
        assert.match(text, /StepError: Step timed out after .*: the step hangs/);
        assert.match(text, /Cause: StepTimeoutError: Timed out after .* \(timeout: .*\)/);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("reports unmatched feature files and unused feature definitions", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Missing source

  Scenario: Cannot run
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: counterStepsFor(`
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const textReport = fixture.path("unmatched-feature.txt");
        const jsonReport = fixture.path("unmatched-feature.json");

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
            "--reporter",
            "json",
            "--output-file.text",
            textReport,
            "--output-file.json",
            jsonReport,
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);
        const json = yield* fs.readFileString(jsonReport);

        assert.match(text, /Unmatched source:/);
        assert.match(text, /Feature: Missing source/);
        assert.match(text, /Scenario: Cannot run/);
        assert.match(text, /Unused definitions:/);
        assert.match(text, /Feature definition exported but no feature file matched: Counter/);
        assert.match(json, /"featureTitle": "Missing source"/);
        assert.match(json, /"scenarioTitle": "Cannot run"/);
        assert.match(json, /"featureTitle": "Counter"/);
        assert.strictEqual(/"featureName"/.test(json), false);
        assert.strictEqual(/"scenarioName"/.test(json), false);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("allows unused definitions during focused runs by default", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: `${counterStepsFor(`
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs),
  Bdd.scenario("Unused counter chain").pipe(givenCleanCounter, whenRead, thenCounterIs)
`)}

export const other = Bdd.feature("Other").pipe(
  Bdd.scenario("Unused other chain").pipe(givenCleanCounter, whenRead, thenCounterIs)
)
`,
        });
        const textReport = fixture.path("unused-default.txt");
        const junitReport = fixture.path("unused-default.xml");

        yield* runCli([
          "--features",
          fixture.path("*.feature"),
          "--steps",
          fixture.path("*.mjs"),
          "--reporter",
          "text",
          "--reporter",
          "junit",
          "--output-file.text",
          textReport,
          "--output-file.junit",
          junitReport,
        ]).pipe(Effect.provide(NodeServices.layer));

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);
        const junit = yield* fs.readFileString(junitReport);

        assert.match(text, /Scenarios: 1 total, 0 failed, 1 passed \(\d+ms\)/);
        assert.match(text, /Unused definitions:/);
        assert.match(text, /Scenario chain exported but no source scenario matched/);
        assert.match(text, /Feature definition exported but no feature file matched: Other/);
        assert.match(junit, /failures="0"/);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("fails unused definitions in strict mode", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: `${counterStepsFor(`
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs),
  Bdd.scenario("Unused counter chain").pipe(givenCleanCounter, whenRead, thenCounterIs)
`)}

export const other = Bdd.feature("Other").pipe(
  Bdd.scenario("Unused other chain").pipe(givenCleanCounter, whenRead, thenCounterIs)
)
`,
        });

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            fixture.path("unused-strict.txt"),
            "--strict",
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("marks strict diagnostics as failures in the JUnit report", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: `${counterStepsFor(`
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs),
  Bdd.scenario("Unused counter chain").pipe(givenCleanCounter, whenRead, thenCounterIs)
`)}

export const other = Bdd.feature("Other").pipe(
  Bdd.scenario("Unused other chain").pipe(givenCleanCounter, whenRead, thenCounterIs)
)
`,
        });
        const junitReport = fixture.path("unused-strict.xml");

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "junit",
            "--output-file.junit",
            junitReport,
            "--strict",
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);

        const fs = yield* FileSystem.FileSystem;
        const junit = yield* fs.readFileString(junitReport);

        assert.match(junit, /tests="3"/);
        assert.match(junit, /failures="2"/);
        assert.match(
          junit,
          /<failure message="Scenario chain exported but no source scenario matched/,
        );
        assert.match(
          junit,
          /<failure message="Feature definition exported but no feature file matched/,
        );
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("includes the feature path in a parse error", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: "Feature Broken\n\n  Scenario: Whatever\n    Given a step\n",
          steps: counterStepsFor(`
  Bdd.scenario("Whatever").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);
        if (Exit.isFailure(exit)) {
          const error = Option.getOrThrow(Cause.findErrorOption(exit.cause));
          assert.strictEqual(error instanceof CliError.UserError, true);
          if (error instanceof CliError.UserError) {
            assert.match(String(error.cause), /counter\.feature:1:1/);
          }
        }
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("reports unmatched source steps", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Unknown step
    Given a clean counter
    Then a missing transition runs
`,
          steps: counterStepsFor(`
  Bdd.scenario("Unknown step").pipe(givenCleanCounter, thenCounterIs)
`),
        });
        const textReport = fixture.path("unmatched-step.txt");

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            textReport,
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);

        assert.match(text, /FAIL .*counter\.feature:\d+ Counter \/ Unknown step/);
        assert.match(text, /Step 2 text mismatch/);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("reports source steps that only match a different keyword", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Wrong keyword
    Given a clean counter
    Given increment
`,
          steps: counterStepsFor(`
  Bdd.scenario("Wrong keyword").pipe(givenCleanCounter, whenIncrement)
`),
        });
        const textReport = fixture.path("wrong-keyword.txt");

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            textReport,
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);

        assert.match(text, /FAIL .*counter\.feature:\d+ Counter \/ Wrong keyword/);
        assert.match(text, /keyword mismatch/);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("filters scenarios by tag expression", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  @fast
  Scenario: Increment
    Given a clean counter
    When increment
    Then the counter is 1

  @slow
  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then a missing transition runs
`,
          steps: counterStepsFor(`
  Bdd.scenario("Increment").pipe(givenCleanCounter, whenIncrement, thenCounterIs),
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const textReport = fixture.path("tags.txt");

        yield* runCli([
          "--features",
          fixture.path("*.feature"),
          "--steps",
          fixture.path("*.mjs"),
          "--reporter",
          "text",
          "--output-file.text",
          textReport,
          "--tags",
          "@fast and not @slow",
          "--verbose",
        ]).pipe(Effect.provide(NodeServices.layer));

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);

        assert.match(text, /Scenarios: 1 total, 0 failed, 1 passed \(\d+ms\)/);
        assert.match(
          text,
          /Discovery: 1 feature file\(s\), 1 step module\(s\), 1 feature definition\(s\), 2 scenario\(s\) \(1 selected\)/,
        );
        assert.match(text, /Increment/);
        assert.strictEqual(/Starts clean/.test(text), false);
        assert.strictEqual(/Unmatched source/.test(text), false);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("filters scenarios by name", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Increment
    Given a clean counter
    When increment
    Then the counter is 1

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: counterStepsFor(`
  Bdd.scenario("Increment").pipe(givenCleanCounter, whenIncrement, thenCounterIs),
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const textReport = fixture.path("name.txt");

        yield* runCli([
          "--features",
          fixture.path("*.feature"),
          "--steps",
          fixture.path("*.mjs"),
          "--reporter",
          "text",
          "--output-file.text",
          textReport,
          "--title",
          "Starts",
          "--verbose",
        ]).pipe(Effect.provide(NodeServices.layer));

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);

        assert.match(text, /Scenarios: 1 total, 0 failed, 1 passed \(\d+ms\)/);
        assert.match(text, /Starts clean/);
        assert.strictEqual(/Increment/.test(text), false);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("stops after the first failure with fail-fast", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Fails first
    Given a clean counter
    When the counter is read
    Then the counter is 1

  Scenario: Fails later
    Given a clean counter
    When the counter is read
    Then the counter is 2
`,
          steps: counterStepsFor(`
  Bdd.scenario("Fails first").pipe(givenCleanCounter, whenRead, thenCounterIs),
  Bdd.scenario("Fails later").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const textReport = fixture.path("fail-fast.txt");

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            textReport,
            "--fail-fast",
            "--verbose",
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);

        const fs = yield* FileSystem.FileSystem;
        const text = yield* fs.readFileString(textReport);

        assert.match(text, /Scenarios: 1 total, 1 failed, 0 passed \(\d+ms\)/);
        assert.match(text, /Fails first/);
        assert.strictEqual(/(?:PASS|FAIL) .*Fails later/.test(text), false);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("writes json and junit reports", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Increment
    Given a clean counter
    When increment
    Then the counter is 1

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: counterStepsFor(`
  Bdd.scenario("Increment").pipe(givenCleanCounter, whenIncrement, thenCounterIs),
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const jsonReport = fixture.path("report.json");
        const junitReport = fixture.path("report.xml");

        yield* runCli([
          "--features",
          fixture.path("*.feature"),
          "--steps",
          fixture.path("*.mjs"),
          "--reporter",
          "json",
          "--reporter",
          "junit",
          "--output-file.json",
          jsonReport,
          "--output-file.junit",
          junitReport,
        ]).pipe(Effect.provide(NodeServices.layer));

        const fs = yield* FileSystem.FileSystem;
        const json = yield* fs.readFileString(jsonReport);
        const junit = yield* fs.readFileString(junitReport);

        assert.match(json, /"summary"/);
        assert.match(json, /"discovery"/);
        assert.match(json, /"status": "passed"/);
        assert.match(json, /"featureDiscoveryMillis": \d+/);
        assert.match(json, /"stepModuleLoadMillis": \d+/);
        assert.match(json, /"taskBuildMillis": \d+/);
        assert.match(json, /"filteringMillis": \d+/);
        assert.match(json, /"executionMillis": \d+/);
        assert.match(junit, /<testsuite name="effect-bdd"/);
        assert.match(junit, /<testcase classname="Counter"/);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("transports report timing without rewriting the main JSON report", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: counterStepsFor(`
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const path = yield* Path.Path;
        const bddRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
        const jsonReport = fixture.path("single-write.json");
        const timingSidecar = fixture.path("timing.txt");

        yield* Effect.promise(() =>
          execFilePromise(
            process.execPath,
            [
              path.join(bddRoot, "src", "bin.ts"),
              "--features",
              fixture.path("*.feature"),
              "--steps",
              fixture.path("*.mjs"),
              "--reporter",
              "json",
              "--output-file.json",
              jsonReport,
              "--benchmark-timing-file",
              timingSidecar,
            ],
            { cwd: bddRoot },
          ),
        );

        const fs = yield* FileSystem.FileSystem;
        const json = yield* fs.readFileString(jsonReport);
        const timing = yield* fs.readFileString(timingSidecar);

        assert.strictEqual(/reportEmissionMillis/.test(json), false);
        assert.match(timing, /^\d+\n$/);
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("releases scoped step resources before the CLI returns from a failing scenario", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Scoped resources

  Scenario: Fails after acquiring resource
    Given a scoped resource is open
    When the scenario fails
`,
          steps: `
import { Bdd } from "effect-bdd";
import { Effect } from "effect";
import { writeFileSync } from "node:fs";

const givenResource = Bdd.given\`a scoped resource is open\`(() =>
  Effect.acquireRelease(
    Effect.succeed({}),
    () => Effect.sync(() => writeFileSync(${JSON.stringify("${RELEASED}")}, "released"))
  )
);
const whenFails = Bdd.when\`the scenario fails\`(() => Effect.fail("boom"));

export const scopedResources = Bdd.feature("Scoped resources").pipe(
  Bdd.scenario("Fails after acquiring resource").pipe(givenResource, whenFails)
);
`,
        });
        const releasedPath = fixture.path("released.txt");
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(
          fixture.path("steps.mjs"),
          (yield* fs.readFileString(fixture.path("steps.mjs"))).replace(
            "${RELEASED}",
            releasedPath,
          ),
        );

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("steps.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            fixture.path("scoped-failure.txt"),
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);
        assert.strictEqual(yield* fs.readFileString(releasedPath), "released");
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("fails when multiple step modules export the same feature definition", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: counterStepsFor(`
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(
          fixture.path("duplicate.mjs"),
          counterStepsFor(`
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        );

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            fixture.path("duplicate.txt"),
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);
        if (Exit.isFailure(exit)) {
          const error = Option.getOrThrow(Cause.findErrorOption(exit.cause));
          assert.strictEqual(error instanceof CliError.UserError, true);
          if (error instanceof CliError.UserError) {
            assert.match(String(error.cause), /Multiple feature definitions matched/);
          }
        }
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("fails when a feature file has duplicate scenario titles", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Duplicate
    Given a clean counter
    When the counter is read
    Then the counter is 0

  Scenario: Duplicate
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: counterStepsFor(`
  Bdd.scenario("Duplicate").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            fixture.path("duplicate-source.txt"),
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);
        if (Exit.isFailure(exit)) {
          const error = Option.getOrThrow(Cause.findErrorOption(exit.cause));
          assert.strictEqual(error instanceof CliError.UserError, true);
          if (error instanceof CliError.UserError) {
            assert.match(String(error.cause), /Duplicate scenario title in Gherkin feature/);
          }
        }
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("surfaces the underlying reason when a step module fails to load", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: `throw new Error("boom while importing step module")`,
        });

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("steps.mjs"),
            "--reporter",
            "text",
            "--output-file.text",
            fixture.path("load-error.txt"),
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);
        if (Exit.isFailure(exit)) {
          const error = Option.getOrThrow(Cause.findErrorOption(exit.cause));
          assert.strictEqual(error instanceof CliError.UserError, true);
          if (error instanceof CliError.UserError) {
            const cause = String(error.cause);
            assert.match(cause, /Could not load step module/);
            assert.match(cause, /boom while importing step module/);
          }
        }
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("requires an output file for the html reporter", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeFixture({
          feature: `
Feature: Counter

  Scenario: Starts clean
    Given a clean counter
    When the counter is read
    Then the counter is 0
`,
          steps: counterStepsFor(`
  Bdd.scenario("Starts clean").pipe(givenCleanCounter, whenRead, thenCounterIs)
`),
        });

        const exit = yield* Effect.exit(
          runCli([
            "--features",
            fixture.path("*.feature"),
            "--steps",
            fixture.path("*.mjs"),
            "--reporter",
            "html",
          ]).pipe(Effect.provide(NodeServices.layer)),
        );

        assert.strictEqual(Exit.isFailure(exit), true);
        if (Exit.isFailure(exit)) {
          const error = Option.getOrThrow(Cause.findErrorOption(exit.cause));
          assert.strictEqual(error instanceof CliError.UserError, true);
        }
      }),
    ).pipe(Effect.provide(NodeServices.layer)),
  );
});

const makeReportFile = Effect.fnUntraced(function* (name: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({
    directory: path.dirname(fileURLToPath(import.meta.url)),
    prefix: ".effect-bdd-report-",
  });
  return path.join(directory, name);
});

const makeFixture = Effect.fnUntraced(function* (options: {
  readonly feature: string;
  readonly steps: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({
    directory: path.dirname(fileURLToPath(import.meta.url)),
    prefix: ".effect-bdd-",
  });
  yield* fs.writeFileString(path.join(directory, "counter.feature"), options.feature);
  yield* fs.writeFileString(path.join(directory, "steps.mjs"), options.steps);
  return {
    path: (name: string) => path.join(directory, name),
  };
});

const counterStepsFor = (scenarios: string) => `
import { Bdd } from "effect-bdd"
import { Effect, Schema } from "effect"

const expected = Bdd.capture("expected", Schema.NumberFromString)
const givenCleanCounter = Bdd.given\`a clean counter\`(() => Effect.succeed(0))
const whenRead = Bdd.when\`the counter is read\`((state) => Effect.succeed(state ?? 0))
const whenIncrement = Bdd.when\`increment\`((state) => Effect.succeed((state ?? 0) + 1))
const thenCounterIs = Bdd.then\`the counter is \${expected}\`(({ expected }, state) =>
  (state ?? 0) === expected
    ? Effect.succeed(state ?? 0)
    : Effect.fail(\`expected \${expected}, got \${state ?? 0}\`)
)

export const counter = Bdd.feature("Counter").pipe(
${scenarios}
)
`;

/**
 * Steps that acquire one provider, then fail a later provider's setup. Each
 * provider event is appended to `events.log` beside this module, so the CLI
 * test can inspect what ran after the child process exits.
 */
const providerCleanupSteps = `
import { Bdd } from "effect-bdd"
import { Context, Effect, Layer } from "effect";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const eventsLog = join(dirname(fileURLToPath(import.meta.url)), "events.log");
const record = (event) => Effect.sync(() => appendFileSync(eventsLog, event + "\\n"));

class Database extends Context.Service("Database") {}
class Message extends Context.Service("Message") {}

const database = Layer.effect(
  Database,
  Effect.acquireRelease(record("database:acquire"), () => record("database:release")).pipe(
    Effect.as({ inUse: true })
  )
);
const message = Layer.effect(
  Message,
  Effect.andThen(record("message:setup"), Effect.fail("message provider is not available"))
);

export const providers = Bdd.feature("Scenario providers").pipe(
  Bdd.scenario("Later provider setup fails").pipe(
    Bdd.given\`the scenario runs\`(() => record("step")),
    Bdd.when\`the scenario acts\`(() => record("step")),
    Bdd.then\`the scenario finishes\`(() => record("step")),
    Bdd.provide(database),
    Bdd.provide(message),
    Bdd.tapError(() => record("tapError"))
  )
);
`;
