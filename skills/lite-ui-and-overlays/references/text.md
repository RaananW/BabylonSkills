# Vector text (Babylon Lite 1.43)

Lite draws text by evaluating glyph outlines (quadratic curves) on the GPU, so it stays sharp at any
scale. The pieces:

- `Font`: `await loadFont(url)` or `createFontFromBuffer(arrayBuffer)` for TTF/OTF data.
- `DefaultTextData`: `createDefaultTextData(font, fontSizePx, text, color?, layout?)` shapes the text
  (left-to-right, word wrap), extracts the glyph outlines it needs into its own `GlyphStorage`, and
  exposes the laid-out `width` and `height` in pixels.
- A renderer for that data: `createTextRenderable` (3D, in a scene) or `createTextLayer` +
  `createTextRenderer` (2D, on the canvas).

## Layout options

`createDefaultTextData(font, 48, text, [r, g, b, a], options)`:

| Option | Default | Meaning |
|---|---|---|
| `maxWidth` | `Infinity` | Wrap width in pixels |
| `lineHeight` | `1.2` | Line-height multiplier |
| `align` | `"left"` | `"left"`, `"center"` or `"right"` |
| `letterSpacing` | `0` | Extra spacing in font units |
| `tabSize` | `4` | Tab width in spaces |

The color defaults to opaque white. Layout is in pixels with Y up: the first line sits at `y = 0` and
later lines go to negative `y`.

## 3D text

```ts no-check
const data = createDefaultTextData(font, 64, "Exit", [1, 1, 1, 1]);
const text = createTextRenderable(data, {
    position: { x: 0, y: 2, z: 0 },
    scaling: { x: 0.01, y: 0.01, z: 0.01 }, // layout pixels -> world units
    opacity: 1,
    ignoreDepth: false, // true draws over geometry
});
addTextRenderableToScene(scene, text);
```

- The renderable has mesh-like `position`, `rotation`, `rotationQuaternion` and `scaling`, plus
  `opacity`, `ignoreDepth` and `order`.
- Text lies in its local XY plane and is not camera-facing. With Lite's default left-handed world and
  an arc-rotate camera at `alpha = -Math.PI / 2`, it reads left to right.
- Center a block with `position.x = -data.width * scale / 2`.
- One `TextData` can back several renderables.
- `removeTextRenderableFromScene(scene, text)` stops drawing it; `disposeTextRenderable(text)` frees
  its GPU buffers.

## 2D text layers

```ts no-check
const layer = createTextLayer(data, { positionPx: { x: 24, y: 64 }, scale: 1, rotationRad: 0, opacity: 1 });
const textRenderer = createTextRenderer(engine, { layers: [layer], clear: false });
await registerScene(scene);
registerTextRenderer(textRenderer); // after the scene so it draws on top
```

- `positionPx` is in canvas backing-store pixels. Move a layer with `setTextLayerPosition(layer, x,
  y)` or by mutating `layer.positionPx`, `scale`, `rotationRad`, `opacity` and `visible` directly.
- Use `clear: false` over a scene; the default clears the canvas first (useful for text-only apps).
- `addTextRendererLayer` and `removeTextRendererLayer` change membership.
  `disposeTextRenderer` unregisters it and frees per-layer GPU resources; layer data stays yours.
- 2D layers have no depth buffer. For text that must hide behind meshes, use a `TextRenderable`.

## Updating and styling

- `updateDefaultTextData(data, newText, color?)` re-shapes and adds any new glyphs. It is cheap when
  the glyph count doesn't change, so a score counter can update every frame.
- To change only the color, replace the run:
  `updateTextData(data, { update: "replaceRun", previous: data.runs[0], run: { ...data.runs[0], defaultColor: [r, g, b, a] } })`.
- Synthetic bold: `const setWeight = await loadFontWeightOffset(); setWeight(data, 0, 40);` (offset in
  font design units). It loads lazily so apps that don't use it don't pay for it.
- `disposeDefaultTextData(data)` frees both the block's GPU data and its glyph storage.

For custom layout engines, build `GlyphStorage` with `createGlyphStorage`, `extractGlyphCurves` and
`updateGlyphStorage`, then `createTextData(storage, runs)`.
