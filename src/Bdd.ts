/**
 * @since 0.1.0
 */
import * as Duration from "effect/Duration";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fn from "effect/Function";
import type * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type { Pipeable } from "effect/Pipeable";
import * as PipeableRuntime from "effect/Pipeable";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import type * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Str from "effect/String";
import {
  MatchError,
  ParseError,
  ScenarioSetupError,
  ScenarioTeardownError,
  StepError,
  StepTimeoutError,
  TapError as TapErrorClass,
  type StepDefinition,
} from "./Errors.ts";
import * as ErrorsModule from "./Errors.ts";
import * as cucumberCompiler from "./internal/cucumberCompiler.ts";
import * as expression from "./internal/expression.ts";
import * as parser from "./internal/parser.ts";
import * as runner from "./internal/runner.ts";
import { filePathFromStackUrl, parseStackLocation } from "./internal/stackLocation.ts";

const FeatureTypeId: unique symbol = Symbol.for("~effect-bdd/Bdd/Feature");
const ScenarioTypeId: unique symbol = Symbol.for("~effect-bdd/Bdd/Scenario");
const StepTypeId: unique symbol = Symbol.for("~effect-bdd/Bdd/Step");
const StepArgTypeId: unique symbol = Symbol.for("~effect-bdd/Bdd/StepArg");
const TapTypeId: unique symbol = Symbol.for("~effect-bdd/Bdd/Tap");

const hideTypeId = (self: object, typeId: symbol): void => {
  Object.defineProperty(self, typeId, {
    enumerable: false,
  });
};

const hasTypeId = (u: unknown, typeId: symbol): boolean =>
  Predicate.hasProperty(u, typeId) && u[typeId] === typeId;

/**
 * The scenario failure errors observable with `Bdd.tapError`.
 *
 * @category errors
 * @since 0.10.0
 */
export type ScenarioFailure = ErrorsModule.ScenarioFailure;

/**
 * Error type returned by `Bdd.run`.
 *
 * @category errors
 * @since 0.1.0
 */
export type RunError = ErrorsModule.RunError;

/**
 * A tap handler observes the scenario state without changing it.
 *
 * @category models
 * @since 0.10.0
 */
export type TapHandler<In> = ErrorsModule.TapHandler<In>;

/**
 * A tap error handler observes a scenario failure without swallowing it.
 *
 * @category models
 * @since 0.10.0
 */
export type TapErrorHandler = ErrorsModule.TapErrorHandler;

/**
 * Service used to compile Gherkin source into executable scenarios.
 *
 * @category services
 * @since 0.1.0
 */
export const GherkinCompiler = parser.GherkinCompiler;

/**
 * Service used to compile Gherkin source into executable scenarios.
 *
 * @category services
 * @since 0.1.0
 */
export type GherkinCompiler = parser.GherkinCompiler;

/**
 * A {@link GherkinCompiler} layer backed by Cucumber's parser and Pickle
 * compiler.
 *
 * @category layers
 * @since 0.2.0
 */
export const layerCucumber: Layer.Layer<GherkinCompiler> = cucumberCompiler.layerCucumber;

/**
 * Gherkin step keyword metadata attached to a step definition.
 *
 * @category models
 * @since 0.1.0
 */
export type StepKind = "Step" | "Given" | "When" | "Then";

/**
 * A named capture decoded from step text with a Schema.
 *
 * @category models
 * @since 0.1.0
 */
export interface Capture<Name extends string, A> {
  readonly _tag: "Capture";
  readonly name: Name;
  readonly schema: Schema.Codec<A, string>;
}

/**
 * Maps capture definitions to their decoded handler shape.
 *
 * @category type-level
 * @since 0.1.0
 */
export type CapturesOf<Captures extends ReadonlyArray<Capture<string, any>>> = {
  readonly [C in Captures[number] as C["name"]]: C extends Capture<string, infer A> ? A : never;
};

/**
 * A compiled step expression.
 *
 * @category models
 * @since 0.1.0
 */
export interface Expression<_A> {
  readonly source: string;
  readonly match: (text: string) => Option.Option<unknown>;
}

/**
 * The cell structure of a Gherkin DataTable supplied to a {@link TableArg}
 * decoder.
 *
 * @category models
 * @since 0.2.0
 */
export interface DataTable {
  readonly rows: ReadonlyArray<{
    readonly cells: ReadonlyArray<{
      readonly value: string;
    }>;
  }>;
}

/**
 * The content of a Gherkin DocString supplied to a {@link DocStringArg}
 * decoder.
 *
 * @category models
 * @since 0.2.0
 */
export interface DocString {
  readonly content: string;
}

/**
 * A decoded DataTable argument.
 *
 * @category models
 * @since 0.1.0
 */
export interface TableArg<A> {
  readonly [StepArgTypeId]: typeof StepArgTypeId;
  readonly _tag: "TableArg";
  readonly decode: (table: DataTable) => Effect.Effect<A, unknown>;
}

/**
 * A decoded DocString argument.
 *
 * @category models
 * @since 0.1.0
 */
export interface DocStringArg<A> {
  readonly [StepArgTypeId]: typeof StepArgTypeId;
  readonly _tag: "DocStringArg";
  readonly decode: (docString: DocString) => Effect.Effect<A, unknown>;
}

/**
 * Advanced union of decoded step argument descriptors.
 *
 * @category models
 * @since 0.1.0
 */
export type StepArg<A> = TableArg<A> | DocStringArg<A>;

/**
 * A standalone step definition. A step is both executable metadata and a
 * scenario transformer.
 *
 * @category models
 * @since 0.3.0
 */
export interface Step<
  Kind extends StepKind,
  In,
  Out,
  E = never,
  R = never,
  Captures = unknown,
  Argument = undefined,
> extends Pipeable {
  <E0, R0>(self: Scenario<In, E0, R0>): Scenario<Out, E | E0, R | R0>;
  readonly [StepTypeId]: typeof StepTypeId;
  readonly kind: Kind;
  readonly expression: Expression<Captures>;
  readonly argument?: StepArg<Argument>;
  readonly timeout?: Duration.Duration;
  readonly definition?: StepDefinition;
  readonly run: (captures: Captures, argument: Argument, state: In) => Effect.Effect<Out, E, R>;
}

/**
 * Existential step type stored in scenario chains.
 *
 * @category models
 * @since 0.3.0
 */
export type AnyStep = Step<StepKind, any, any, any, any, any, any>;

/**
 * A tap node stored in a scenario chain between step definitions.
 *
 * @category models
 * @since 0.10.0
 */
export interface TapNode extends Pipeable {
  readonly [TapTypeId]: typeof TapTypeId;
  readonly taps: ReadonlyArray<TapHandler<any>>;
}

/**
 * Existential tap node type stored in scenario chains.
 *
 * @category models
 * @since 0.10.0
 */
export type AnyTap = TapNode;

/**
 * Existential step or tap node type stored in scenario chains.
 *
 * @category models
 * @since 0.10.0
 */
export type AnyStepOrTap = AnyStep | AnyTap;

/**
 * Existential tap error type stored on features and scenario chains.
 *
 * @category models
 * @since 0.10.0
 */
export type AnyTapError = TapErrorHandler;

/**
 * Existential provider type stored in scenario chains.
 *
 * @category models
 * @since 0.5.0
 */
export type AnyProvider = Layer.Layer<any, any, any>;

/**
 * A titled scenario chain. The type parameter tracks the current state after
 * the last appended step or tap.
 *
 * @category models
 * @since 0.3.0
 */
export interface Scenario<State = void, E = never, R = never> extends Pipeable {
  <E0, R0>(self: Feature<E0, R0>): Feature<E | E0, R | R0>;
  readonly [ScenarioTypeId]: typeof ScenarioTypeId;
  readonly _State?: State;
  readonly title: string;
  readonly steps: ReadonlyArray<AnyStepOrTap>;
  readonly providers: ReadonlyArray<AnyProvider>;
  /** @since 0.10.0 */
  readonly errorTaps: ReadonlyArray<AnyTapError>;
}

/**
 * A tap node anchored to its declaration position within a feature: it runs
 * once at that boundary — before the first scenario when nothing precedes it,
 * otherwise after the scenario declared before it.
 *
 * @category models
 * @since 0.10.0
 */
export interface FeatureTapNode {
  readonly afterScenarios: number;
  readonly taps: ReadonlyArray<TapHandler<any>>;
}

/**
 * A feature definition made from explicit scenario chains.
 *
 * @category models
 * @since 0.1.0
 */
export interface Feature<E = never, R = never> extends Pipeable {
  readonly [FeatureTypeId]: typeof FeatureTypeId;
  readonly _E?: E;
  readonly _R?: R;
  readonly title: string;
  readonly scenarios: ReadonlyArray<Scenario<any, any, any>>;
  /** @since 0.10.0 */
  readonly taps: ReadonlyArray<FeatureTapNode>;
}

/**
 * Checks whether a value is a {@link Feature} definition.
 *
 * This is a strict structural guard: it validates the complete nested scenario
 * and step tree in addition to the feature's symbol brand.
 *
 * @category guards
 * @since 0.2.0
 */
export const isFeature = (u: unknown): u is Feature<unknown, unknown> =>
  hasTypeId(u, FeatureTypeId) && hasStringProperty(u, "title") && hasTaps(u) && hasScenarios(u);

/**
 * Checks whether a value is a {@link Scenario} definition.
 *
 * @category guards
 * @since 0.6.0
 */
export const isScenario = (u: unknown): u is Scenario<unknown, unknown, unknown> =>
  hasTypeId(u, ScenarioTypeId) && hasScenarioStructure(u);

const hasScenarioStructure = (u: unknown): boolean =>
  hasStringProperty(u, "title") && hasErrorTaps(u) && hasSteps(u) && hasProviders(u);

/**
 * Checks whether a value is a {@link Step} definition.
 *
 * @category guards
 * @since 0.6.0
 */
// oxlint-disable-next-line complexity
export const isStep = (u: unknown): u is AnyStep =>
  hasTypeId(u, StepTypeId) &&
  hasStepKind(u) &&
  hasExpression(u) &&
  hasFunctionProperty(u, "run") &&
  hasValidArgument(u);

const hasStringProperty = <Key extends string>(
  u: unknown,
  key: Key,
): u is { readonly [K in Key]: string } =>
  Predicate.hasProperty(u, key) && typeof u[key] === "string";

const hasFunctionProperty = <Key extends string>(
  u: unknown,
  key: Key,
): u is { readonly [K in Key]: (...args: ReadonlyArray<never>) => unknown } =>
  Predicate.hasProperty(u, key) && typeof u[key] === "function";

const isReadonlyArray = (u: unknown): u is ReadonlyArray<unknown> => Arr.Array.isArray(u);

const hasScenarios = (u: unknown): boolean =>
  Predicate.hasProperty(u, "scenarios") &&
  isReadonlyArray(u.scenarios) &&
  Arr.every(u.scenarios, isScenario);

const hasSteps = (u: unknown): boolean =>
  Predicate.hasProperty(u, "steps") && isReadonlyArray(u.steps) && Arr.every(u.steps, isStepOrTap);

const hasProviders = (u: unknown): boolean =>
  Predicate.hasProperty(u, "providers") && isReadonlyArray(u.providers);

const hasTaps = (u: unknown): boolean =>
  Predicate.hasProperty(u, "taps") && isReadonlyArray(u.taps);

const hasErrorTaps = (u: unknown): boolean =>
  Predicate.hasProperty(u, "errorTaps") && isReadonlyArray(u.errorTaps);

const hasStepKind = (u: unknown): boolean => Predicate.hasProperty(u, "kind") && isStepKind(u.kind);

export const isTap = (u: unknown): u is AnyTap => hasTypeId(u, TapTypeId);

const isStepOrTap = (u: unknown): u is AnyStepOrTap => isStep(u) || isTap(u);

// oxlint-disable-next-line complexity
const hasExpression = (u: unknown): boolean =>
  Predicate.hasProperty(u, "expression") &&
  typeof u.expression === "object" &&
  u.expression !== null &&
  hasStringProperty(u.expression, "source") &&
  hasFunctionProperty(u.expression, "match");

const hasValidArgument = (u: unknown): boolean =>
  !Predicate.hasProperty(u, "argument") || isStepArg(u.argument);

/**
 * Result returned after all scenarios pass.
 *
 * @category models
 * @since 0.1.0
 */
export interface Report {
  readonly feature: string;
  readonly scenarios: ReadonlyArray<{
    readonly title: string;
    readonly steps: number;
    readonly tags: ReadonlyArray<string>;
  }>;
}

type FeatureType<E, R> = Feature<E, R>;
type ScenarioType<State, E, R> = Scenario<State, E, R>;
type StepType<Kind extends StepKind, In, Out, E, R, Captures, Argument> = Step<
  Kind,
  In,
  Out,
  E,
  R,
  Captures,
  Argument
>;
type TapType = Tap;
type StepDefinitionType = StepDefinition;
type TapErrorCombinatorType = TapError;
type TapNodeType = TapNode;
type ReportType = Report;
type RunErrorType = RunError;
type ScenarioFailureType = ScenarioFailure;
type GherkinCompilerType = GherkinCompiler;
type CaptureType<Name extends string, A> = Capture<Name, A>;
type TableArgType<A> = TableArg<A>;
type DocStringArgType<A> = DocStringArg<A>;
type DataTableType = DataTable;
type DocStringType = DocString;
type RunOptionsType = RunOptions;
type StepTimeoutErrorType = StepTimeoutError;
type ScenarioSetupErrorType = ScenarioSetupError;
type ScenarioTeardownErrorType = ScenarioTeardownError;
type TapErrorClassType = TapErrorClass;

/**
 * Options that control `Bdd.run` execution policy.
 *
 * @category models
 * @since 0.4.0
 */
export interface RunOptions {
  readonly stepTimeout?: Duration.Duration;
}

/**
 * Creates a named capture decoded from step text.
 *
 * @category constructors
 * @since 0.1.0
 */
const capture_: <const Name extends string, A>(
  name: Name,
  schema: Schema.Codec<A, string>,
) => Capture<Name, A> = expression.makeCapture;

/**
 * Creates a DataTable decoder from a row Schema.
 *
 * @category constructors
 * @since 0.1.0
 */
const table_ = <S extends Schema.ConstraintDecoder<unknown, never>>(
  row: S,
): TableArg<ReadonlyArray<S["Type"]>> => {
  const argument: TableArg<ReadonlyArray<S["Type"]>> = {
    [StepArgTypeId]: StepArgTypeId,
    _tag: "TableArg",
    decode: runner.decodeTable(row),
  };
  hideTypeId(argument, StepArgTypeId);
  return argument;
};

/**
 * Creates a DocString decoder from a Schema.
 *
 * @category constructors
 * @since 0.1.0
 */
const docString_ = <S extends Schema.ConstraintDecoder<unknown, never>>(
  schema: S,
): DocStringArg<S["Type"]> => {
  const argument: DocStringArg<S["Type"]> = {
    [StepArgTypeId]: StepArgTypeId,
    _tag: "DocStringArg",
    decode: runner.decodeDocString(schema),
  };
  hideTypeId(argument, StepArgTypeId);
  return argument;
};

/**
 * Creates a feature definition.
 *
 * @category constructors
 * @since 0.1.0
 */
const feature_ = (title: string): Feature => makeFeature(title, []);

/**
 * Creates a scenario chain.
 *
 * @category constructors
 * @since 0.3.0
 */
const scenario_ = (title: string): Scenario<void> => makeScenario(title, []);

/**
 * Tagged-template step factory that is keyword agnostic.
 *
 * @category constructors
 * @since 0.1.0
 */
const step_: StepTag<"Step"> = makeStepTag("Step");

/**
 * Tagged-template step factory for `Given`.
 *
 * @category constructors
 * @since 0.1.0
 */
const given_: StepTag<"Given"> = makeStepTag("Given");

/**
 * Tagged-template step factory for `When`.
 *
 * @category constructors
 * @since 0.1.0
 */
const when_: StepTag<"When"> = makeStepTag("When");

/**
 * Tagged-template step factory for `Then`.
 *
 * @category constructors
 * @since 0.1.0
 */
const then_: StepTag<"Then"> = makeStepTag("Then");

/**
 * Overrides the run-level step timeout for a single step definition.
 *
 * @example
 * ```ts
 * import { Bdd } from "effect-bdd"
 * import { Duration, Effect } from "effect"
 *
 * const eventuallyConsistent = Bdd.then`the projection catches up`(() =>
 *   Effect.void
 * ).pipe(Bdd.withTimeout(Duration.seconds(30)))
 * ```
 *
 * @category combinators
 * @since 0.4.0
 */
export interface WithTimeout {
  (
    timeout: Duration.Duration,
  ): <Kind extends StepKind, In, Out, E, R, Captures, Argument>(
    self: Step<Kind, In, Out, E, R, Captures, Argument>,
  ) => Step<Kind, In, Out, E, R, Captures, Argument>;
  <Kind extends StepKind, In, Out, E, R, Captures, Argument>(
    self: Step<Kind, In, Out, E, R, Captures, Argument>,
    timeout: Duration.Duration,
  ): Step<Kind, In, Out, E, R, Captures, Argument>;
}

const withTimeout_: WithTimeout = Fn.dual(
  2,
  <Kind extends StepKind, In, Out, E, R, Captures, Argument>(
    self: Step<Kind, In, Out, E, R, Captures, Argument>,
    timeout: Duration.Duration,
  ): Step<Kind, In, Out, E, R, Captures, Argument> =>
    makeStep({
      kind: self.kind,
      expression: self.expression,
      ...(self.argument === undefined ? {} : { argument: self.argument }),
      ...(self.definition === undefined ? {} : { definition: self.definition }),
      timeout,
      run: self.run,
    }),
);

/**
 * Provides scenario-local services to the matched scenario program.
 *
 * `Bdd.provide` mirrors `Effect.provide`, but attaches provision before the
 * scenario program exists. The runner applies the layer once per matched
 * scenario, so scoped resources are finalized at scenario end.
 *
 * @example
 * ```ts
 * import { Bdd } from "effect-bdd"
 * import { Context, Effect, Layer } from "effect"
 *
 * class BrowserPage extends Context.Service<BrowserPage, {
 *   readonly close: () => Effect.Effect<void>
 * }>()("BrowserPage") {}
 *
 * const BrowserPageLive = Layer.effect(
 *   BrowserPage,
 *   Effect.acquireRelease(
 *     Effect.succeed({ close: () => Effect.void }),
 *     (page) => page.close()
 *   )
 * )
 *
 * const opensPage = Bdd.scenario("Opens page").pipe(
 *   Bdd.given`the app is open`(() => Effect.void),
 *   Bdd.provide(BrowserPageLive)
 * )
 * ```
 *
 * @category combinators
 * @since 0.5.0
 */
export interface Provide {
  <ROut, E2, RIn>(
    provider: Layer.Layer<ROut, E2, RIn>,
  ): <State, E, R>(self: Scenario<State, E, R>) => Scenario<State, E | E2, Exclude<R, ROut> | RIn>;
  <State, E, R, ROut, E2, RIn>(
    self: Scenario<State, E, R>,
    provider: Layer.Layer<ROut, E2, RIn>,
  ): Scenario<State, E | E2, Exclude<R, ROut> | RIn>;
}

const provide_: Provide = Fn.dual(
  2,
  <State, E, R, ROut, E2, RIn>(
    self: Scenario<State, E, R>,
    provider: Layer.Layer<ROut, E2, RIn>,
  ): Scenario<State, E | E2, Exclude<R, ROut> | RIn> =>
    makeScenario(self.title, self.steps, [...self.providers, provider], self.errorTaps),
);

/**
 * Applies a tap handler to a scenario chain whose state the handler accepts, or
 * — only when the handler accepts `unknown` state — to a feature, because a
 * feature's scenarios may use different state types.
 *
 * @category combinators
 * @since 0.10.0
 */
export interface TapApplicator<In> {
  <S extends Scenario<In, any, any> | ([unknown] extends [In] ? Feature<any, any> : never)>(
    self: S,
  ): S;
}

/**
 * Observes the scenario state without changing it.
 *
 * `Bdd.tap` mirrors `Effect.tap`. In a scenario chain it runs wherever it is
 * piped, receiving the state produced so far and passing it through unchanged.
 * On a feature it runs once at its declared position — before the first
 * scenario when nothing precedes it (receiving `undefined` state), otherwise
 * after the scenario declared before it, receiving that scenario's final
 * state on success. Feature tap handlers must accept `unknown` state because
 * scenarios may use different state types.
 *
 * If the handler fails, the scenario fails with a {@link TapError}.
 *
 * @example
 * ```ts
 * import { Bdd } from "effect-bdd"
 * import { Effect } from "effect"
 *
 * interface Cart {
 *   readonly items: ReadonlyArray<string>
 * }
 *
 * const showCart = Bdd.tap((state: Cart) => Effect.log(`${state.items.length} item(s)`))
 *
 * const scenario = Bdd.scenario("Add item").pipe(
 *   Bdd.given`an empty cart`(() => Effect.succeed({ items: [] as ReadonlyArray<string> })),
 *   showCart,
 *   Bdd.when`an item is added`((state: Cart) => Effect.succeed({ items: ["sku"] })),
 *   showCart,
 *   Bdd.then`the cart has one item`((state: Cart) =>
 *     state.items.length === 1
 *       ? Effect.succeed(state)
 *       : Effect.fail(`expected one item, got ${state.items.length}` as const),
 *   ),
 * )
 * ```
 *
 * @category combinators
 * @since 0.10.0
 */
export interface Tap {
  <In>(handler: TapHandler<In>): TapApplicator<In>;
  <In, State extends In, E, R>(
    self: Scenario<State, E, R>,
    handler: TapHandler<In>,
  ): Scenario<State, E, R>;
  <E, R>(self: Feature<E, R>, handler: TapHandler<unknown>): Feature<E, R>;
}

const tap_: Tap = Fn.dual(
  2,
  <State, E, R, In>(
    self: Scenario<State, E, R> | Feature<E, R>,
    handler: TapHandler<In>,
  ): Scenario<State, E, R> | Feature<E, R> => {
    const tap: TapHandler<any> = handler;
    return isScenario(self)
      ? makeScenario(
          self.title,
          [...self.steps, makeTapNode([tap])],
          self.providers,
          self.errorTaps,
        )
      : makeFeature(self.title, self.scenarios, [
          ...self.taps,
          makeFeatureTapNode(self.scenarios.length, [tap]),
        ]);
  },
);

/**
 * Applies a tap error handler to a scenario chain or a feature.
 *
 * @category combinators
 * @since 0.10.0
 */
export interface TapErrorOn {
  <S extends Scenario<any, any, any> | Feature<any, any>>(self: S): S;
}

/**
 * Observes a scenario failure without swallowing it.
 *
 * `Bdd.tapError` mirrors `Effect.tapError`. On a scenario it observes that
 * scenario's failures. On a feature it observes the failures of the scenarios
 * declared before it — a tap declared before every scenario observes nothing.
 * The handler receives the failure — {@link ScenarioSetupError},
 * {@link StepError}, {@link ScenarioTeardownError}, {@link TapError}, or a
 * {@link MatchError} from step verification — and the scenario still fails with
 * the original error. `ParseError` is never observed because it fails before a
 * scenario executes.
 *
 * If the handler itself fails, its {@link TapError} replaces the original
 * failure, exactly as an `Effect.tapError` handler failure would.
 *
 * @example
 * ```ts
 * import { Bdd } from "effect-bdd"
 * import { Effect } from "effect"
 *
 * const reportFailure = Bdd.tapError((failure) =>
 *   Effect.logError(`${failure._tag}: ${failure.message}`)
 * )
 *
 * const feature = Bdd.feature("Shopping cart").pipe(
 *   Bdd.scenario("Failed assertion").pipe(
 *     Bdd.when`the assertion fails`(() => Effect.fail("expected 1, got 0")),
 *   ),
 *   reportFailure,
 * )
 * ```
 *
 * @category combinators
 * @since 0.10.0
 */
export interface TapError {
  (handler: TapErrorHandler): TapErrorOn;
  <State, E, R>(self: Scenario<State, E, R>, handler: TapErrorHandler): Scenario<State, E, R>;
  <E, R>(self: Feature<E, R>, handler: TapErrorHandler): Feature<E, R>;
}

// The dual implementation accepts the union that `isScenario` narrows; the
// assertion restores the overload view for callers.
// oxlint-disable-next-line effect-bdd/no-type-assertions
const tapError_ = Fn.dual(
  2,
  <State, E, R>(
    self: Scenario<State, E, R> | Feature<E, R>,
    handler: TapErrorHandler,
  ): Scenario<State, E, R> | Feature<E, R> => {
    if (isScenario(self)) {
      return makeScenario(self.title, self.steps, self.providers, [...self.errorTaps, handler]);
    }
    // A feature tapError observes only the scenarios declared before it, so it
    // bakes into those scenarios when declared rather than firing for every
    // scenario unconditionally.
    const scenarios = Arr.map(self.scenarios, (scenario) =>
      makeScenario(scenario.title, scenario.steps, scenario.providers, [
        ...scenario.errorTaps,
        handler,
      ]),
    );
    return makeFeature(self.title, scenarios, self.taps);
  },
) as TapError;

/**
 * Runs Gherkin source against a feature definition.
 *
 * When discovery finds multiple issues, the first issue in deterministic source
 * order is returned as a {@link MatchError}. Use the CLI to collect all
 * non-fatal discovery diagnostics in one run.
 *
 * @category execution
 * @since 0.1.0
 */
const run_ = <E, R>(
  self: Feature<E, R>,
  source: string,
  options: RunOptions = {},
): Effect.Effect<Report, RunError, Exclude<R, Scope.Scope> | GherkinCompiler> =>
  runner.run(self, source, options);

/**
 * Checks whether a value is a {@link StepTimeoutError}.
 *
 * @category guards
 * @since 0.4.0
 */
const isStepTimeoutError_ = (u: unknown): u is StepTimeoutError => u instanceof StepTimeoutError;

/**
 * Namespace-style API for building and running BDD feature definitions.
 *
 * @category namespaces
 * @since 0.1.0
 */
export const Bdd = {
  ParseError,
  MatchError,
  StepError,
  ScenarioSetupError,
  ScenarioTeardownError,
  StepTimeoutError,
  TapError: TapErrorClass,
  GherkinCompiler,
  layerCucumber,
  isFeature,
  isScenario,
  isStep,
  isTap,
  isStepTimeoutError: isStepTimeoutError_,
  capture: capture_,
  table: table_,
  docString: docString_,
  feature: feature_,
  scenario: scenario_,
  step: step_,
  given: given_,
  when: when_,
  // oxlint-disable-next-line unicorn/no-thenable
  then: then_,
  withTimeout: withTimeout_,
  provide: provide_,
  tap: tap_,
  tapError: tapError_,
  run: run_,
};

/**
 * Type helpers for the {@link Bdd} value namespace.
 *
 * @since 0.1.0
 */
export declare namespace Bdd {
  /**
   * A feature definition made from explicit scenario chains.
   *
   * @category models
   * @since 0.1.0
   */
  export type Feature<E = never, R = never> = FeatureType<E, R>;

  /**
   * A titled scenario chain.
   *
   * @category models
   * @since 0.3.0
   */
  export type Scenario<State = void, E = never, R = never> = ScenarioType<State, E, R>;

  /**
   * A standalone step definition.
   *
   * @category models
   * @since 0.3.0
   */
  export type Step<
    Kind extends StepKind,
    In,
    Out,
    E = never,
    R = never,
    Captures = unknown,
    Argument = undefined,
  > = StepType<Kind, In, Out, E, R, Captures, Argument>;

  export type StepDefinition = StepDefinitionType;

  /**
   * Result returned after all scenarios pass.
   *
   * @category models
   * @since 0.1.0
   */
  export type Report = ReportType;

  /**
   * Error type returned by `Bdd.run`.
   *
   * @category errors
   * @since 0.1.0
   */
  export type RunError = RunErrorType;

  /**
   * Options that control `Bdd.run` execution policy.
   *
   * @category models
   * @since 0.4.0
   */
  export type RunOptions = RunOptionsType;

  /**
   * Structured cause used when a matched step exceeds its configured timeout.
   *
   * @category errors
   * @since 0.4.0
   */
  export type StepTimeoutError = StepTimeoutErrorType;

  /**
   * Error raised when scenario setup fails before Gherkin steps run.
   *
   * @category errors
   * @since 0.5.0
   */
  export type ScenarioSetupError = ScenarioSetupErrorType;

  /**
   * Error raised when scenario teardown fails.
   *
   * @category errors
   * @since 0.5.0
   */
  export type ScenarioTeardownError = ScenarioTeardownErrorType;

  /**
   * Error raised when a tap handler fails.
   *
   * @category errors
   * @since 0.10.0
   */
  export type TapError = TapErrorClassType;

  /**
   * The scenario failure errors observable with `Bdd.tapError`.
   *
   * @category errors
   * @since 0.10.0
   */
  export type ScenarioFailure = ScenarioFailureType;

  /**
   * The tap combinator type.
   *
   * @category combinators
   * @since 0.10.0
   */
  export type Tap = TapType;

  export type TapNode = TapNodeType;

  /**
   * The tapError combinator type.
   *
   * @category combinators
   * @since 0.10.0
   */
  export type TapErrorCombinator = TapErrorCombinatorType;

  /**
   * Service used to compile Gherkin source into executable scenarios.
   *
   * @category services
   * @since 0.1.0
   */
  export type GherkinCompiler = GherkinCompilerType;

  /**
   * A named capture decoded from step text with a Schema.
   *
   * @category models
   * @since 0.1.0
   */
  export type Capture<Name extends string, A> = CaptureType<Name, A>;

  /**
   * A decoded DataTable argument.
   *
   * @category models
   * @since 0.1.0
   */
  export type TableArg<A> = TableArgType<A>;

  /**
   * A decoded DocString argument.
   *
   * @category models
   * @since 0.1.0
   */
  export type DocStringArg<A> = DocStringArgType<A>;

  /**
   * The cell structure of a Gherkin DataTable supplied to a TableArg decoder.
   *
   * @category models
   * @since 0.2.0
   */
  export type DataTable = DataTableType;

  /**
   * The content of a Gherkin DocString supplied to a DocStringArg decoder.
   *
   * @category models
   * @since 0.2.0
   */
  export type DocString = DocStringType;
}

/**
 * Tagged-template function type used to create steps.
 *
 * @category models
 * @since 0.3.0
 */
export interface StepTag<Kind extends StepKind> {
  (strings: TemplateStringsArray): EmptyStepFactory<Kind>;
  <const Captures extends readonly [Capture<string, any>, ...Array<Capture<string, any>>]>(
    strings: TemplateStringsArray,
    ...captures: Captures
  ): CapturedStepFactory<CapturesOf<Captures>, Kind>;
}

interface EmptyStepFactory<Kind extends StepKind> {
  readonly kind: Kind;
  readonly expression: Expression<{}>;
  <In, Out, E, R>(impl: (state: In) => Effect.Effect<Out, E, R>): Step<Kind, In, Out, E, R, {}>;
  <Out, E, R>(impl: () => Effect.Effect<Out, E, R>): Step<Kind, unknown, Out, E, R, {}>;
  <Arg, In, Out, E, R>(
    arg: StepArg<Arg>,
    impl: (arg: Arg, state: In) => Effect.Effect<Out, E, R>,
  ): Step<Kind, In, Out, E, R, {}, Arg>;
  <Arg, Out, E, R>(
    arg: StepArg<Arg>,
    impl: (arg: Arg) => Effect.Effect<Out, E, R>,
  ): Step<Kind, unknown, Out, E, R, {}, Arg>;
}

interface CapturedStepFactory<Captures, Kind extends StepKind> {
  readonly kind: Kind;
  readonly expression: Expression<Captures>;
  <In, Out, E, R>(
    impl: (captures: Captures, state: In) => Effect.Effect<Out, E, R>,
  ): Step<Kind, In, Out, E, R, Captures>;
  <Out, E, R>(
    impl: (captures: Captures) => Effect.Effect<Out, E, R>,
  ): Step<Kind, unknown, Out, E, R, Captures>;
  <Out, E, R>(impl: () => Effect.Effect<Out, E, R>): Step<Kind, unknown, Out, E, R, Captures>;
  <Arg, In, Out, E, R>(
    arg: StepArg<Arg>,
    impl: (captures: Captures, arg: Arg, state: In) => Effect.Effect<Out, E, R>,
  ): Step<Kind, In, Out, E, R, Captures, Arg>;
  <Arg, Out, E, R>(
    arg: StepArg<Arg>,
    impl: (captures: Captures, arg: Arg) => Effect.Effect<Out, E, R>,
  ): Step<Kind, unknown, Out, E, R, Captures, Arg>;
}

const makeFeature = <E, R>(
  title: string,
  scenarios: ReadonlyArray<Scenario<any, any, any>>,
  taps: ReadonlyArray<FeatureTapNode> = [],
): Feature<E, R> => {
  const feature: Feature<E, R> = {
    [FeatureTypeId]: FeatureTypeId,
    title,
    scenarios: Object.freeze(scenarios),
    taps: Object.freeze(taps),
    pipe() {
      return PipeableRuntime.pipeArguments(this, arguments);
    },
  };
  hideTypeId(feature, FeatureTypeId);
  return Object.freeze(feature);
};

const makeScenario = <State, E, R>(
  title: string,
  steps: ReadonlyArray<AnyStepOrTap>,
  providers: ReadonlyArray<AnyProvider> = [],
  errorTaps: ReadonlyArray<AnyTapError> = [],
): Scenario<State, E, R> => {
  function appendScenario<E0, R0>(self: Feature<E0, R0>): Feature<E | E0, R | R0> {
    if (!isFeature(self)) {
      // oxlint-disable-next-line effect-bdd/no-throw-statements
      throw new TypeError("Expected a Bdd.Feature when appending a scenario.");
    }
    return makeFeature(self.title, [...self.scenarios, scenario], self.taps);
  }
  const properties: Pick<
    Scenario<State, E, R>,
    typeof ScenarioTypeId | "title" | "steps" | "providers" | "errorTaps" | "pipe"
  > = {
    [ScenarioTypeId]: ScenarioTypeId,
    title,
    steps: Object.freeze(steps),
    providers: Object.freeze(providers),
    errorTaps: Object.freeze(errorTaps),
    pipe() {
      return PipeableRuntime.pipeArguments(this, arguments);
    },
  };
  // oxlint-disable-next-line effect-bdd/no-native-object-methods-in-src
  const scenario: Scenario<State, E, R> = Object.assign(appendScenario, properties);
  hideTypeId(scenario, ScenarioTypeId);
  return Object.freeze(scenario);
};

const makeTapNode = (taps: ReadonlyArray<TapHandler<any>>): TapNode => {
  const node: TapNode = {
    [TapTypeId]: TapTypeId,
    taps: Object.freeze(taps),
    pipe() {
      return PipeableRuntime.pipeArguments(this, arguments);
    },
  };
  hideTypeId(node, TapTypeId);
  return Object.freeze(node);
};

const makeFeatureTapNode = (
  afterScenarios: number,
  taps: ReadonlyArray<TapHandler<any>>,
): FeatureTapNode => Object.freeze({ afterScenarios, taps: Object.freeze(taps) });

interface StepOptions<Kind extends StepKind, In, Out, E, R, Captures, Argument> {
  readonly kind: Kind;
  readonly expression: Expression<Captures>;
  readonly argument?: StepArg<Argument>;
  readonly timeout?: Duration.Duration;
  readonly definition?: StepDefinition;
  readonly run: (captures: Captures, argument: Argument, state: In) => Effect.Effect<Out, E, R>;
}

const makeStep = <Kind extends StepKind, In, Out, E, R, Captures, Argument>(
  options: StepOptions<Kind, In, Out, E, R, Captures, Argument>,
): Step<Kind, In, Out, E, R, Captures, Argument> => {
  function appendStep<E0, R0>(self: Scenario<In, E0, R0>): Scenario<Out, E | E0, R | R0> {
    if (!isScenario(self)) {
      // oxlint-disable-next-line effect-bdd/no-throw-statements
      throw new TypeError("Expected a Bdd.Scenario when appending a step.");
    }
    return makeScenario(self.title, [...self.steps, step], self.providers, self.errorTaps);
  }
  const definition = resolveStepDefinition(options.definition);
  const properties: Pick<
    Step<Kind, In, Out, E, R, Captures, Argument>,
    typeof StepTypeId | "kind" | "expression" | "run" | "pipe"
  > & {
    readonly argument?: StepArg<Argument>;
    readonly timeout?: Duration.Duration;
    readonly definition?: StepDefinition;
  } = {
    [StepTypeId]: StepTypeId,
    kind: options.kind,
    expression: options.expression,
    ...optionalStepFields(options, definition),
    run: options.run,
    pipe() {
      return PipeableRuntime.pipeArguments(this, arguments);
    },
  };
  // oxlint-disable-next-line effect-bdd/no-native-object-methods-in-src
  const step: Step<Kind, In, Out, E, R, Captures, Argument> = Object.assign(appendStep, properties);
  hideTypeId(step, StepTypeId);
  return Object.freeze(step);
};

const resolveStepDefinition = (
  definition: StepDefinition | undefined,
): StepDefinition | undefined => (definition === undefined ? captureStepDefinition() : definition);

const optionalStepFields = <Kind extends StepKind, In, Out, E, R, Captures, Argument>(
  options: StepOptions<Kind, In, Out, E, R, Captures, Argument>,
  definition: StepDefinition | undefined,
): {
  readonly argument?: StepArg<Argument>;
  readonly timeout?: Duration.Duration;
  readonly definition?: StepDefinition;
} => ({
  ...(options.argument === undefined ? {} : { argument: options.argument }),
  ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
  ...(definition === undefined ? {} : { definition }),
});

const definitionModulePath = filePathFromStackUrl(import.meta.url);

const captureStepDefinition = (): StepDefinition | undefined => {
  const stack = new Error().stack;
  if (stack === undefined) {
    return undefined;
  }
  return Fn.pipe(
    Str.split(stack, "\n"),
    Arr.drop(1),
    Arr.filterMap((line) => stepDefinitionFromLine(line)),
    Arr.head,
    Option.getOrUndefined,
  );
};

const stepDefinitionFromLine = (line: string): Result.Result<StepDefinition, undefined> => {
  const location = stackLocation(line);
  const frame = location === undefined ? undefined : parseStackLocation(location);
  if (frame === undefined || frame.path === definitionModulePath) {
    return Result.fail(undefined);
  }
  return Result.succeed({ path: frame.path, line: frame.line });
};

const stackLocation = (line: string): string | undefined => {
  const open = Str.lastIndexOf("(")(line);
  return Option.isSome(open)
    ? Str.slice(open.value + 1, -1)(line)
    : Fn.pipe(line, Str.trim, Str.replace(/^at /, ""));
};

function makeStepTag<Kind extends StepKind>(kind: Kind): StepTag<Kind> {
  function stepTag(strings: TemplateStringsArray): EmptyStepFactory<Kind>;
  function stepTag<
    const Captures extends readonly [Capture<string, any>, ...Array<Capture<string, any>>],
  >(
    strings: TemplateStringsArray,
    ...captures: Captures
  ): CapturedStepFactory<CapturesOf<Captures>, Kind>;
  function stepTag(
    strings: TemplateStringsArray,
    ...captures: ReadonlyArray<Capture<string, unknown>>
  ) {
    if (!isTemplateStringsArray(strings)) {
      // oxlint-disable-next-line effect-bdd/no-throw-statements
      throw new TypeError(
        `${stepTagName(kind)} is a tagged-template step factory, not a Promise thenable.`,
      );
    }
    return captures.length === 0
      ? makeStepFactory(kind, expression.makeMatcher(strings, captures), false)
      : makeStepFactory(kind, expression.makeMatcher(strings, captures), true);
  }
  return stepTag;
}

function makeStepFactory<Kind extends StepKind>(
  kind: Kind,
  matcher: Expression<unknown>,
  hasCaptures: false,
): EmptyStepFactory<Kind>;
function makeStepFactory<Kind extends StepKind, Captures>(
  kind: Kind,
  matcher: Expression<Captures>,
  hasCaptures: true,
): CapturedStepFactory<Captures, Kind>;
function makeStepFactory<Kind extends StepKind, Captures>(
  kind: Kind,
  matcher: Expression<Captures>,
  hasCaptures: boolean,
) {
  function factory<Out, E, R>(
    impl: () => Effect.Effect<Out, E, R>,
  ): Step<Kind, unknown, Out, E, R, Captures>;
  function factory<In, Out, E, R>(
    impl: (state: In) => Effect.Effect<Out, E, R>,
  ): Step<Kind, In, Out, E, R, Captures>;
  function factory<Arg, Out, E, R>(
    arg: StepArg<Arg>,
    impl: (arg: Arg) => Effect.Effect<Out, E, R>,
  ): Step<Kind, unknown, Out, E, R, Captures, Arg>;
  function factory<Arg, In, Out, E, R>(
    arg: StepArg<Arg>,
    impl: (arg: Arg, state: In) => Effect.Effect<Out, E, R>,
  ): Step<Kind, In, Out, E, R, Captures, Arg>;
  function factory(
    first: unknown,
    second?: unknown,
  ): Step<Kind, any, any, any, any, Captures, any> {
    const hasArgument = isStepArg(first);
    const argument = hasArgument ? first : undefined;
    const impl = stepImplementation(hasArgument ? second : first);
    return makeStep({
      kind,
      expression: matcher,
      ...(argument === undefined ? {} : { argument }),
      run: (captures: Captures, decodedArgument: unknown, state: unknown) =>
        impl(...handlerArgs(hasCaptures, argument !== undefined, captures, decodedArgument, state)),
    });
  }
  // oxlint-disable-next-line effect-bdd/no-native-object-methods-in-src
  return Object.assign(factory, {
    kind,
    expression: matcher,
  });
}

type StepImplementation = (...args: ReadonlyArray<unknown>) => Effect.Effect<unknown, unknown>;

const isStepImplementation = (u: unknown): u is StepImplementation => typeof u === "function";

const stepImplementation = (u: unknown): StepImplementation => {
  if (isStepImplementation(u)) {
    return u;
  }
  // oxlint-disable-next-line effect-bdd/no-throw-statements
  throw new TypeError("Expected a step implementation function.");
};

const handlerArgs = (
  hasCaptures: boolean,
  hasArgument: boolean,
  captures: unknown,
  argument: unknown,
  state: unknown,
): ReadonlyArray<unknown> => {
  const args: ReadonlyArray<unknown> = [
    ...(hasCaptures ? [captures] : []),
    ...(hasArgument ? [argument] : []),
  ];
  return [...args, state];
};

// oxlint-disable-next-line complexity
const isStepKind = (u: unknown): u is StepKind =>
  u === "Step" || u === "Given" || u === "When" || u === "Then";

// oxlint-disable-next-line complexity
const stepTagName = (kind: StepKind): string => {
  switch (kind) {
    case "Step": {
      return "Bdd.step";
    }
    case "Given": {
      return "Bdd.given";
    }
    case "When": {
      return "Bdd.when";
    }
    case "Then": {
      return "Bdd.then";
    }
  }
};

const isTemplateStringsArray = (u: unknown): u is TemplateStringsArray =>
  Arr.Array.isArray(u) && Predicate.hasProperty(u, "raw") && Arr.Array.isArray(u.raw);

// oxlint-disable-next-line complexity
const isStepArgTag = (tag: unknown): tag is StepArg<unknown>["_tag"] =>
  tag === "TableArg" || tag === "DocStringArg";

// oxlint-disable-next-line complexity
const isStepArg = (u: unknown): u is StepArg<unknown> =>
  hasTypeId(u, StepArgTypeId) &&
  Predicate.hasProperty(u, "_tag") &&
  isStepArgTag(u._tag) &&
  Predicate.hasProperty(u, "decode") &&
  typeof u.decode === "function";
