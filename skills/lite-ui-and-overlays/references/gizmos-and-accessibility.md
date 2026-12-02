# Gizmos and accessibility (Babylon Lite 1.43)

## Utility layer

A utility layer is an overlay scene for editor visuals. It shares the main scene's camera (and
follows camera swaps), clears its own depth so its contents draw over the main scene, and adds a
hemispheric light unless `addDefaultLight: false`.

```ts no-check
const { rt, rst } = scene.defaultRenderTask!.config; // the main scene's color targets
const utility = createUtilityLayer(scene, { rt, rst, lightIntensity: 2 });
await registerUtilityLayer(utility); // keeps it right after the main scene in render order
// ...
disposeUtilityLayer(utility);
```

`utility.scene` is a normal `SceneContext`; you can `addToScene` your own helper meshes to it.
`registerUtilityLayer` may run before or after `registerScene(scene)`; the layer renders only while
its main scene is registered.

## Transform gizmos

| Gizmo | Create | Attach |
|---|---|---|
| Move arrows (+ optional planes) | `createPositionGizmo(engine, utility, { planarEnabled: true })` | `attachPositionGizmoToNode` |
| Rotation rings | `createRotationGizmo(engine, utility)` | `attachRotationGizmoToNode` |
| Scale handles (+ uniform) | `createScaleGizmo(engine, utility)` | `attachScaleGizmoToNode` |
| Bounding box (move, rotate, scale) | `createBoundingBoxGizmo(engine, utility)` | `attachBoundingBoxGizmoToNode` |
| Light visualizer (display only) | `createLightGizmo(engine, utility)` | `attachLightGizmoToLight` |
| Camera visualizer (display only) | `createCameraGizmo(engine, utility)` | `attachCameraGizmoToCamera` |
| Single axis or plane | `createAxisDragGizmo`, `createPlaneDragGizmo`, `createPlaneRotationGizmo`, `createAxisScaleGizmo` | matching `attach*ToNode` |

- A gizmo is visible from creation (at the origin until attached). Passing `null` to the attach
  function stops dragging and following but leaves the handles where they were. Create the gizmo
  on the first selection, and dispose it when nothing is selected.
- Gizmos write the attached node's `position`, `rotationQuaternion` or `scaling` directly.
- `setPositionGizmoLocalCoordinates(gizmo, true)` (and the rotation/scale equivalents) align the
  handles with the node's rotation instead of the world axes.
- Change events: `gizmo.xGizmo.onPositionChanged.add(cb)` on axis drag gizmos,
  `onScaleChanged` on axis scale gizmos, `onChanged` on the bounding-box gizmo. `add` returns an
  unsubscribe function.
- Dispose with the matching `dispose*Gizmo(gizmo, utility)`.

Gizmos install a pointer dispatcher on the engine's canvas and GPU-pick their own handles. Make the
camera defer to them:

```ts no-check
attachControl(camera, canvas, scene, {
    shouldHandlePointerDown: () => !isGizmoInteracting(canvas),
    isExternalDragActive: () => isGizmoDragging(canvas),
    isExternalPickPending: () => isGizmoPickPending(canvas),
});
```

In your own selection handler, ignore clicks while `isGizmoInteracting(canvas)` is true so pressing a
handle doesn't change the selection.

## Accessibility tree and HTML twin

```ts no-check
setAccessibilityTag(mesh, {
    name: "Engine block",
    description: "Click to inspect",
    role: "img",
    disabled: false,
    aria: { "aria-roledescription": "3D part" },
});
const twin = createSceneHtmlTwin(scene, { label: "Engine viewer" });
// later
disposeSceneHtmlTwin(twin);
```

- Tags can be set before or after the twin exists and before or after `addToScene`.
  `setAccessibilityTag(source, null)` removes a tag; `getAccessibilityTag` reads it back.
- A tag without `name` or `description` uses the object's `name`. Objects without any tag still
  appear in the tree for structure but have no accessible name.
- `hidden: true` (or `aria-hidden`) hides the object and its descendants. A mesh with
  `visible === false` keeps its node for structure but loses its own name. Disposed objects are hidden.
- The tree follows scene parenting. `setAccessibilityParent(twin.accessibility, source, parent)`
  regroups semantically without moving anything.
- Updates are batched into one microtask. Call `updateSceneAccessibility(twin.accessibility)` when you
  need the DOM synchronized immediately (for example in tests).
- Transform nodes created before the twin that aren't reachable from a mesh, light or the camera need
  `roots: [node]` in the options.
- The twin is mounted in the canvas's parent element unless you pass `parent`; without either it
  throws `#1243`.
- `getAccessibilityNode(twin.accessibility, mesh)` and `getHtmlTwinElement(twin.view, node)` reach
  the generated element, for example to link it from other ARIA attributes.

Headless or custom renderers can use the logical tree directly: `createAccessibilityTree`,
`addAccessibilityNode`, `updateAccessibilityNode`, `removeAccessibilityNode`,
`onAccessibilityTreeChanged`, and `createHtmlTwin(tree, { parent, label })`.

The HTML twin describes the scene; it doesn't make 3D objects focusable or clickable. Provide real
HTML controls (buttons, lists) for anything a keyboard or switch user must operate, and announce
results through an `aria-live` region.
