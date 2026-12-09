# Underglass Rules, Budgets, and Troubleshooting

Violating an Underglass enrollment or layout rule never breaks user functionality—the runtime
returns to plain DOM and explains why in `controller.state().reason` and `onStatusChange`. Use
this checklist to keep GPU presentation admitted and stable.

## 1. Enrollment and DOM structure rules

- **Direct children only:** Every enrolled layer (`<Surface>`, `useSurfaceRef`, or `enroll`) must
  be a direct child of the adapter-owned root container. Nested layers are refused with an
  `EnrollmentError` or trigger fallback.
- **`drawable` attribute for plain DOM:** `<Surface>` and `useSurfaceRef` set `drawable=""` on
  the layer root automatically, but `mountApplicationModule`'s `enroll()` calls `register()`
  directly—so plain-DOM layers must set `el.setAttribute("drawable", "")` before enrollment (and
  `aria-hidden="true"` plus `inert` for `decorative: true` layers).
- **Sized external stage:** Pass `createCanvasHosts(stage)` a connected element with non-zero CSS
  width and height located **outside** every React or Vue root.
- **No `z-index` on layers:** Paint order and pointer hit order follow DOM tree order. Reorder
  siblings instead of setting `z-index`.
- **Runtime-owned presentation properties:** Never write `transform`, `opacity`, or
  `transform-origin` inline on a layer root while GPU presentation is active. Pass them through
  `Surface` props, `setTransform`, `setOrigin`, `transition`, or animation ownership
  (`ownAnimation` / `ownCSSAnimation`).
- **Keep shadows inside the layer box:** Box shadows or child elements that paint outside the
  layer's border box clip against the captured layer texture. Add padding on the layer or keep
  shadows inside the bounds.
- **No clipping ancestors on tilted or rotated layers:** A layer with `rotation`, `tiltX`, or
  `tiltY` must not sit inside an `overflow: hidden` or scrolling ancestor, and must not clip its
  own overflow while tilted.

## 2. Native overlays and third-party UI libraries

Elements that paint in the browser's top layer or rely on OS text/IME popups must live outside
the captured canvas tree:

- `<dialog>` and `popover` attributes
- `contenteditable` editors
- Portal-based dropdowns, tooltips, command palettes, and modals (Radix UI, Fluent UI, MUI,
  Headless UI)

Render them inside `<NativeOverlay>` (React/Vue) or pass `useNativeOverlayHost()` /
`hosts.overlayHost` as the library's portal container prop.

## 3. Budgets

| Budget | Default | Notes |
|---|---|---|
| Enrolled layers | `32` (configurable up to `64` via `budgets.layers`) | Group related controls into one panel layer instead of enrolling every button. |
| Captured pixels | `2,000,000` | High-DPR full-screen layers add up quickly; keep decorative layers sized tightly to their visual area. |
| Effect chain length | `1..3` operations per layer | Each kind at most once; sampling/displacement (`ripple`, `chromatic`, custom displacement) must precede color (`dissolve`, custom color). |
| Custom material interior delta | `interior.max <= 0.1` | Recommended `0.04` to keep text contrast WCAG-safe. |
| 3D tilt | `tiltX` / `tiltY` within `±60°`, `perspective >= 100` | Default `perspective` is `1600` CSS px. |

## 4. Common fallback reasons and fixes

| Symptom / reason | Cause | Fix |
|---|---|---|
| `offscreen` | `enable()` was called while the stage had zero size or was scrolled outside the viewport. | Call `controller.enable({ whenVisible: true })` and give the stage explicit CSS dimensions. |
| `unsupported` / missing HTML-in-Canvas | Browser does not expose native `content="drawable"` / `drawElementImageToTexture` and no polyfill is installed. | Leave in plain DOM (recommended for Safari) or lazily install `@underglass/html-in-canvas-polyfill` on Chromium before `enable()`. |
| WGSL compile error fallback | Custom `defineEffect` WGSL failed WebGPU shader compilation. | Inspect `controller.state().reason` for the WGSL compiler message; verify parameter slots (`parameters.x..w`) and return type (`vec4f` for `color`, `vec2f` for `displacement`). |
| Controls feel unresponsive during an effect | `setEffects` with `interaction: "inert"` intentionally makes the layer inert while pixels are displaced. | Use `setEffects` only on `decorative` layers or short transitions; use `setMaterial` for permanent shading on interactive layers. |
| `EnrollmentError` on mount | Layer is nested inside another layer, has a duplicate `id`, or is not connected inside the Underglass container. | Ensure unique `id`s and attach layers as direct children of the root. |
