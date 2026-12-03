# Flow graph blocks for code-built graphs

Socket names for `buildFgGraph` specs in `@babylonjs/lite` 1.43. Use the `FgBlockType` key in code
(`FgBlockType.SceneTick`); the string value in parentheses is what editor JSON and errors show.
Untyped data sockets accept any `FgValue` and are type-generic (number, `fgInt(...)` integers,
`{ x, y, z }` vectors and so on).

Wire `signalTargets: { <signal out>: [{ blockId, socket: <signal in> }] }` and
`dataSources: { <data in>: { blockId, socket: <data out> } }`.

## Events

| Key (type) | Signals in → out | Data in → out | Config |
|---|---|---|---|
| `SceneStart` (`SceneReadyEvent`) | → `out`, `done` | → `event` | |
| `SceneTick` (`SceneTickEvent`) | → `out`, `done` | → `timeSinceStart`, `deltaTime` (seconds), `event` | |
| `ReceiveCustomEvent` | → `out`, `done` | → `event`, one output per value name | `eventId`, `valueNames`, `valueTypes` |
| `SendCustomEvent` | `in` → `out` | one input per value name | `eventId`, `valueNames`, `valueTypes`, `valueDefaults` |
| `OnSelect` | → `out`, `done` | → `selectedNodeIndex`, `controllerIndex`, `event` | `nodeIndex` (glTF node) |
| `StopEventPropagation` | `in` → `out` | `event`, `stopImmediate` | |

Event blocks fire both `out` and `done`; wire only one.

## Control flow

| Key | Signals in → out | Data in → out | Config |
|---|---|---|---|
| `Branch` | `in` → `onTrue`, `onFalse` | `condition` | |
| `Sequence` | `in` → `out_0` … `out_N-1` | | `outputSignalCount` |
| `Switch` | `in` → `default`, `out_<case>` per case | `case` | `cases` (integers) |
| `ForLoop` | `in` → `executionFlow`, `completed` | `startIndex`, `endIndex`, `step` → `index` | `incrementIndexWhenLoopDone` |
| `WhileLoop` | `in` → `executionFlow`, `completed` | `condition` | |
| `DoN` | `in`, `reset` → `out` | `maxExecutions` → `executionCount` | |
| `MultiGate` | `in`, `reset` → `out_0` … | → `lastIndex` | `outputSignalCount`, `isRandom`, `isLoop` |
| `WaitAll` | `reset`, `in_0` … → `out`, `completed` | → `remainingInputs` | `inputSignalCount` |
| `Throttle` | `in`, `reset` → `out`, `error` | `duration` (s) → `lastRemainingTime` | |
| `SetDelay` | `in`, `cancel` → `out` (now), `done` (later), `error` | `duration` (s) → `lastDelayIndex` | |
| `CancelDelay` | `in` → `out` | `delayIndex` | |

## Data, variables, properties and animation

| Key | Signals in → out | Data in → out | Config |
|---|---|---|---|
| `Constant` | | → `value` | `value` |
| `GetVariable` | | → `value` | `variable` |
| `SetVariable` | `in` → `out` | `value` | `variable` |
| `GetProperty` | | → `value`, `isValid` | `accessor`, `type` |
| `SetProperty` | `in` → `out`, `error` | `value` | `accessor`, `type` |
| `ValueInterpolation` | `in` → `out`, `done`, `error` | `startValue`, `endValue`, `duration` (s), `p1`, `p2` (Bezier easing) → `value` | `accessor` or `variable`, `type`, `useSlerp` |
| `PlayAnimation` | `in` → `out`, `done`, `error` | `animation`, `speed`, `loop`, `from`, `to` | |
| `StopAnimation` | `in` → `out`, `error` | `animation`, `stopAtFrame` | |
| `ConsoleLog` | `in` → `out` | `message`, plus one input per `{name}` | `messageTemplate` |

`config.accessor` names a key in `wiring.accessors` (`{ type, get, set? }`). The `animation` input
of animation blocks is an index into the wiring's `animations` array, which glTF assets fill with
their animation groups in file order.

## Math

All math blocks are pull-only data blocks with no signals and one `value` output unless noted.

- Inputs `a`, `b`: `Add`, `Subtract`, `Multiply`, `Divide`, `Modulo`, `Min`, `Max`, `Power`,
  `Atan2`, `Equality`, `LessThan`, `LessThanOrEqual`, `GreaterThan`, `GreaterThanOrEqual`
  (boolean output), `Dot`, `Cross`, `MatrixMultiplication`, `QuaternionMultiplication`,
  `TransformVector`, `AngleBetween`, `QuaternionFromAxisAngle`, `QuaternionFromDirections`,
  `QuaternionFromUpForward`, bitwise `And`/`Or`/`Xor`/`LeftShift`/`RightShift`, `Rotate2D`,
  `Rotate3D`.
- Input `a`: `Negation`, `Abs`, `Sign`, `Floor`, `Ceil`, `Round`, `Trunc`, `Fraction`, `Saturate`,
  `Exponential`, `Log`, `Log2`, `Log10`, `SquareRoot`, `CubeRoot`, `DegToRad`, `RadToDeg`, trig and
  hyperbolic functions, `IsNaN`, `IsInfinity`, `Length`, `Normalize`, `Transpose`, `Determinant`,
  `InvertMatrix`, `Conjugate`, `BitwiseNot`, `LeadingZeros`, `TrailingZeros`, `OneBitsCounter`,
  and the conversions `BooleanToFloat`, `BooleanToInt`, `FloatToBoolean`, `IntToBoolean`,
  `IntToFloat`, `FloatToInt`.
- Inputs `a`, `b`, `c`: `Clamp`, `MathInterpolation` (mix), `SmoothStep`, `VectorSlerp`,
  `MathSlerp`, `QuaternionFromAngles`.
- No inputs: `E`, `PI`, `Tau`, `Inf`, `NaN`. `Random` takes `min`, `max`.
- `Conditional`: `condition`, `onTrue`, `onFalse`. `DataSwitch`: `case`, `default`.
- `CombineVector2/3/4` take `a`…`d`. `ExtractVector2/3/4` take `a` and output `x`, `y`, `z`, `w`.
- `CombineMatrix2D/3D` and `CombineMatrix` take `input_0`…; `ExtractMatrix*` take `input` and
  output `output_0`….
- `MatrixCompose`: `position`, `rotationQuaternion`, `scaling`. `MatrixDecompose`: `input` →
  `position`, `rotationQuaternion`, `scaling`, `isValid`. `AxisAngleFromQuaternion`: `a` → `axis`,
  `angle`, `isValid`.
- `RGBToOkLCh`: `r`, `g`, `b` → `l`, `c`, `h`. `RGBFromOkLCh` is the reverse.

`NoOp` has a single `in` signal and does nothing.
