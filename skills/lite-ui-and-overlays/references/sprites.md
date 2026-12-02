# Sprites and billboards (Babylon Lite 1.43)

Lite has two sprite families that share atlases:

- **`Sprite2DLayer`**: screen-space quads in pixels. Drawn by a `SpriteRenderer` (HUDs, pure 2D
  games) or, with `depth: "test" | "test-write"`, inside a scene with
  `addDepthHostedSpriteLayerToScene`.
- **Billboard systems**: world-space quads that face the camera (`createFacingBillboardSystem`) or
  rotate around one axis (`createAxisLockedBillboardSystem(atlas, [0, 1, 0])`, good for trees).
  Added to a scene with `addBillboardSystemToScene` and depth-tested against meshes.

## Atlases

| Source | Function |
|---|---|
| Image URL with a uniform grid | `await loadSpriteAtlas(engine, url, { gridSize: [cellW, cellH], sampling: "linear" })` |
| Existing `Texture2D` with a grid | `createGridSpriteAtlas(texture, { cellWidthPx, cellHeightPx })` |
| Generated RGBA pixels (procedural art, canvas-drawn text) | `createSpriteAtlasFromFrames(engine, [{ pixels, width, height }], options)` |

- Frame indices follow the grid (row-major) or the order of the `sources` array.
- `createSpriteAtlasFromFrames` samples with `"nearest"` by default; pass `sampling: "linear"` for
  smooth scaling, `srgb: true` for color art composited in linear space, and `capacityPx` to leave
  room for `appendSpriteAtlasFrames`.
- Pixels are straight-alpha RGBA8, top row first. A 2D canvas gives them with
  `new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer)`.
- `disposeSpriteAtlas(atlas)` frees the texture.

## Sprite2D layers

```ts no-check
const layer = createSprite2DLayer(atlas, { capacity: 256, pivot: [0.5, 0.5], blendMode: spriteBlendAlpha });
const player = addSprite2D(layer, { positionPx: [100, 200], sizePx: [64, 64], frame: 0 });
updateSprite2D(player, { positionPx: [120, 200], flipX: true });
setSprite2DFrame(player, 3);
removeSprite2D(player);
```

- `Sprite2DProps`: `positionPx`, `sizePx`, `frame`, `rotation` (radians), `color` (RGBA tint),
  `flipX`, `flipY`, `visible`, and `z` for depth-hosted layers.
- Handles (`addSprite2D`) stay valid across removals. The index API (`addSprite2DIndex`,
  `updateSprite2DIndex`, `removeSprite2DIndex`) is faster but swap-removes, so indices change.
- The layer `pivot` (default center) is where `positionPx` lands and what `rotation` turns around.
  Use `[0, 0]` for top-left anchoring.
- Positions are canvas backing-store pixels, `y` down. `layer.view` (`positionPx`, `zoom`,
  `rotation`) is a 2D camera for scrolling worlds; `centerSprite2DView`,
  `sprite2DScreenToWorldToRef` and `sprite2DWorldToScreenToRef` convert coordinates.
- Layers draw by `order`, then registration. `opacity` and `visible` apply to the whole layer.
- Top-down games can sort by Y with `enableSprite2DYSort(layer)`.
- Layer blend descriptors: `spriteBlendAlpha` (default), `spriteBlendPremultiplied`,
  `spriteBlendAdditive`, `spriteBlendOneOne`, `spriteBlendMultiply`, `spriteBlendOpaque`.

### Sprite renderer

```ts no-check
const renderer = createSpriteRenderer(engine, { layers: [background, actors, hud], clear: true, clearValue: { r: 0, g: 0, b: 0, a: 1 } });
registerSpriteRenderer(renderer);
await startEngine(engine);
```

- Over a 3D scene, use `clear: false` and register after `registerScene`.
- `addSpriteRendererLayer` / `removeSpriteRendererLayer` change membership at runtime.
- `setSpriteRendererTarget(renderer, renderTexture)` renders into a texture instead of the canvas.
- `disposeSpriteRenderer` unregisters it and frees its GPU resources; tie it to the scene with
  `onSceneDispose(scene, () => disposeSpriteRenderer(renderer))`.

## Billboards

```ts no-check
const system = createFacingBillboardSystem(atlas, { capacity: 500, blendMode: billboardBlendAlpha });
const handle = addBillboardSprite(system, { position: [0, 1, 0], sizeWorld: [1, 1], frame: 2, color: [1, 1, 1, 1] });
addBillboardSystemToScene(scene, system);
updateBillboardSprite(handle, { position: [0, 2, 0] });
removeBillboardSprite(handle);
```

- `BillboardSpriteInit`: `position`, `sizeWorld`, `frame`, `rotation`, `pivot`, `color`, `flipX`,
  `flipY`, `visible`.
- Blend descriptors: `billboardBlendAlpha` (default), `billboardBlendPremultiplied`,
  `billboardBlendAdditive`, and `billboardBlendCutout` with `alphaCutoff`, which writes depth so
  foliage occludes like geometry.
- For many short-lived sprites, rebuild the system each frame with `clearBillboardSprites` plus
  `addBillboardSpriteIndex` instead of tracking handles; Lite's particle renderer does exactly this.
- `removeBillboardSystemFromScene(scene, system)` stops drawing it.

## Frame animation

```ts no-check
const animations = createSpriteAnimationManager();
const binding = attachSpriteAnimationsToScene(scene, animations); // or attachSpriteAnimationsToRenderer(renderer, animations)
playSprite2DAnimation(animations, player, 0, 7, true, 80); // frames 0..7, loop, 80 ms per frame
playBillboardSpriteAnimation(animations, handle, 0, 3, false, 100, { onEnd: () => console.log("done") });
disposeSpriteAnimationBinding(binding);
```

`stopSpriteAnimation` pauses one animation; `playSpriteFrameAnimation` resumes or replays it.

## Picking

- `pickSprite2D(layers, xPx, yPx)` hit-tests 2D layers synchronously in layer-local pixels and
  returns `{ layer, spriteIndex, u, v }` or `null`.
- `await pickBillboardSprite(scene, cssX, cssY)` returns the closest billboard under a canvas CSS
  point, respecting mesh occlusion, as `{ system, spriteIndex, pickedPoint, distance }` or `null`.

## Custom shaders

`createSprite2DCustomShader` and `createBillboardCustomShader` add a WGSL fragment stage per layer or
system, with a built-in time value and four user parameters (`setSprite2DShaderParams`,
`setBillboardShaderParams`). Check their option types in `lite-api-reference` before using them.
