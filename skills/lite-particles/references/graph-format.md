# Node Particle graph format (Babylon Lite 1.43)

`parseNodeParticleSource` accepts the `nodeParticle` payload the Node Particle Editor saves:

```json
{
    "blocks": [
        { "customType": "BABYLON.SystemBlock", "id": 1, "name": "fire", "capacity": 1000, "inputs": [] }
    ]
}
```

- Every block needs a numeric `id`. A leading `BABYLON.` in `customType` is optional.
- The graph needs at least one `SystemBlock`; each one becomes one `ParticleSystem`.
- An input either links to another block's output or carries a literal:
  - link: `{ "name": "particle", "targetBlockId": 3, "targetConnectionName": "output" }`
  - literal: `{ "name": "emitRate", "value": 50, "valueType": "number" }`, with `valueType`
    `"number"`, `"BABYLON.Vector2"`, `"BABYLON.Vector3"` or `"BABYLON.Color4"` and an array value.
- The `particle` input chains the flow: `SystemBlock` ← update blocks ← shape block ←
  `CreateParticleBlock`. Shape and update blocks publish `output`; `CreateParticleBlock` publishes
  `particle`. Update blocks run in chain order, starting nearest `CreateParticleBlock`.
- Connections are resolved during the build. An unsupported block throws
  `NodeParticle: unsupported block "<Class>"` before any system is created.

`assets/fountain-graph.ts` in this skill is a complete working graph.

## SystemBlock fields

| Field | Default | Meaning |
|---|---|---|
| `capacity` | `1000` | Maximum live particles (fixed after build). |
| `blendMode` | `2` | `0` OneOne, `1` Standard, `2` Add, `3` Multiply, `4` MultiplyAdd. |
| `updateSpeed` | `0.0167` | Simulation time units per 60 Hz frame. |
| `isLocal` | `false` | Use emitter-local shape modules (pair with the `LocalPositionUpdated` input). |
| input `emitRate` | `10` | Particles per time unit; link it for a dynamic rate. |
| input `targetStopDuration` | `0` | Stop emitting after this much simulated time (`0` = never). |
| input `texture` | none | Link to a `ParticleTextureSourceBlock` (`url` or `textureDataUrl`, `invertY`). |

`billBoardMode` and `isBillboardBased` are ignored; Lite always draws camera-facing billboards.

## CreateParticleBlock inputs

| Input | Default |
|---|---|
| `lifeTime` | `1` |
| `emitPower` | `1` (multiplies the shape's direction) |
| `color` | `[1, 1, 1, 1]` |
| `colorDead` | `[0, 0, 0, 0]` (the color step fades from `color` to this over the lifetime) |
| `size` | `1` |
| `scale` | `[1, 1]` |
| `angle` | `0` |

## Supported blocks

Without normalization: `SystemBlock`, `CreateParticleBlock`, `BoxShapeBlock`, `PointShapeBlock`,
`SphereShapeBlock`, `ConeShapeBlock`, `CylinderShapeBlock`, `MeshShapeBlock`, `ParticleInputBlock`,
`ParticleRandomBlock`, `ParticleMathBlock`, `ParticleNumberMathBlock`, `ParticleVectorMathBlock`,
`ParticleTrigonometryBlock`, `ParticleLerpBlock`, `ParticleNLerpBlock`, `ParticleClampBlock`,
`ParticleStepBlock`, `ParticleSmoothStepBlock`, `ParticleConverterBlock`, `ParticleGradientBlock`,
`ParticleGradientValueBlock`, `ParticleConditionBlock`, `ParticleFloatToIntBlock`,
`ParticleVectorLengthBlock`, `ParticleTextureSourceBlock`, `SetupSpriteSheetBlock`,
`BasicSpriteUpdateBlock`, `UpdateSpriteCellIndexBlock`, `UpdatePositionBlock`, `UpdateColorBlock`,
`UpdateDirectionBlock`, `UpdateAngleBlock`, `UpdateSizeBlock`, `UpdateAttractorBlock`,
`UpdateFlowMapBlock`, `UpdateNoiseBlock`.

Only after `normalizeNodeParticleGraph` (automatic in `parseNodeParticleSetFromSnippet`):
`ParticleTeleportInBlock`, `ParticleTeleportOutBlock`, `ParticleLocalVariableBlock`,
`ParticleElbowBlock`, `ParticleDebugBlock`.

Update blocks evaluate one input and write it back every step: `UpdatePositionBlock.position`,
`UpdateColorBlock.color`, `UpdateDirectionBlock.direction`, `UpdateSizeBlock.size`,
`UpdateAngleBlock.angle`. Without an `UpdatePositionBlock` that adds `ScaledDirection` to
`Position`, particles never move.

## ParticleInputBlock sources

A `ParticleInputBlock` is a contextual value (`contextualValue`), a system value (`systemSource`) or
a constant (`type` + `value`). Contextual wins over system, which wins over a constant.

| `contextualValue` | Value |
|---|---|
| `1` | Position |
| `2` | Direction |
| `3` | Age |
| `4` | Lifetime |
| `5` | Color |
| `6` | ScaledDirection (direction × this step) |
| `7` | Scale |
| `8` | AgeGradient (age / lifetime) |
| `9` | Angle |
| `16`, `17`, `18` | SpriteCellIndex, SpriteCellStart, SpriteCellEnd |
| `19` | InitialColor |
| `20` | ColorDead |
| `21` | InitialDirection |
| `22` | ColorStep |
| `23` | ScaledColorStep |
| `24` | LocalPositionUpdated (requires `SystemBlock.isLocal`) |
| `25` | Size |
| `32` | DirectionScale |

| `systemSource` | Value |
|---|---|
| `1` | Time (simulated time since start) |
| `2` | Delta (time advanced this step) |
| `3` | Emitter position |

Constant `type`: `1` Int, `2` Float (default), `4` Vector2, `8` Vector3, `128` Color4.

## Math and random blocks

- `ParticleMathBlock.operation`: `0` Add, `1` Subtract, `2` Multiply, `3` Divide, `4` Max, `5` Min.
  A scalar on either side is applied to every component of the other.
- `ParticleRandomBlock` inputs `min` and `max`; `lockMode`: `0` new value on every read, `1` per
  particle (default), `2` once per system, `3` once per particle id with a per-particle cache.
