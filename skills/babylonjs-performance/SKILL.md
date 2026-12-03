---
name: babylonjs-performance
description: Profile and speed up Babylon.js (@babylonjs/core) scenes - FPS, draw-call and GPU-time measurement, thin instances, InstancedMesh and mesh merging, freezing world matrices, materials and active meshes, culling strategies, octrees and LOD, ScenePerformancePriority, SceneOptimizer, WebGPU snapshot rendering and render bundles, resolution scaling and tree-shakable bundle size. Use when a Babylon.js scene has low FPS, too many draw calls, many copies of one object, slow startup or a large bundle, or when tuning a Babylon.js WebGPU or WebGL app for production.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-03"
---

# Babylon.js performance

This skill is for projects that already use Babylon.js or need something Babylon Lite can't do. For a
Lite project, use `lite-performance`. Moving a WebGPU-only app to Lite is itself a performance option:
Lite is tree-shakable, much smaller, and records opaque draws into reusable render bundles
automatically. See `lite-port-from-babylonjs` before tuning a Babylon.js app that could run on Lite.

[assets/main.ts](assets/main.ts) renders 16,384 thin instances with one frozen material in a single
draw call, uses fast snapshot rendering on WebGPU, falls back to WebGL2 and shows an FPS readout.
Engine setup follows `babylonjs-getting-started`: `await WebGPUEngine.IsSupportedAsync`, then
`await engine.initAsync()` (there is no `init()`), else a WebGL2 `Engine`.

## 1. Measure first

Find out whether the CPU (JavaScript), the GPU or the bundle is the bottleneck before changing code.

```ts
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { EngineInstrumentation } from "@babylonjs/core/Instrumentation/engineInstrumentation";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import type { Scene } from "@babylonjs/core/scene";

export function startProfiling(engine: AbstractEngine, scene: Scene): () => void {
    const sceneStats = new SceneInstrumentation(scene);
    sceneStats.captureFrameTime = true; // CPU time inside scene.render()
    const engineStats = new EngineInstrumentation(engine);
    engineStats.captureGPUFrameTime = true; // no-op when the GPU timer is unavailable

    const timer = setInterval(() => {
        console.log(
            `${engine.getFps().toFixed(0)} fps`,
            `${sceneStats.drawCallsCounter.current} draws`,
            `cpu ${sceneStats.frameTimeCounter.lastSecAverage.toFixed(2)} ms`,
            `gpu ${(engineStats.gpuFrameTimeCounter.lastSecAverage * 1e-6).toFixed(2)} ms`, // nanoseconds
        );
    }, 1000);
    return () => {
        clearInterval(timer);
        sceneStats.dispose();
        engineStats.dispose();
    };
}
```

- `engine.getFps()` is capped by the display refresh rate. Compare CPU frame time with the frame
  budget (16.7 ms at 60 Hz) to see how much headroom is left.
- GPU timing on WebGPU needs the `timestamp-query` device feature: create the engine with
  `new WebGPUEngine(canvas, { deviceDescriptor: { requiredFeatures: ["timestamp-query"] } })`
  (unsupported features are dropped). `WebGPUEngine` registers the timing code itself.
- GPU timing on WebGL needs two side-effect imports, or setting `captureGPUFrameTime` throws
  "is not a function":
  `import "@babylonjs/core/Engines/Extensions/engine.query";` and
  `import "@babylonjs/core/Engines/AbstractEngine/abstractEngine.timeQuery";`. It also needs the
  `EXT_disjoint_timer_query_webgl2` extension, which is often unavailable; the counter then stays 0.
- `SceneInstrumentation` also has `activeMeshesEvaluationTimeCounter`, `renderTimeCounter`,
  `renderTargetsRenderTimeCounter`, `animationsTimeCounter` and `physicsTimeCounter`, each with a
  matching `capture...` flag.
- The Inspector's Statistics pane shows the same counters (Performance, Count, Frame Steps
  Duration) and can open a realtime performance viewer and export it to CSV. See
  `babylonjs-getting-started` for loading the Inspector only in development.

## 2. Cut draw calls

Each mesh and material pair costs at least one draw call and CPU work every frame.

| Technique | Use for | Trade-offs |
|---|---|---|
| Thin instances | Thousands of copies of one mesh and material | One bounding box for the whole set; no per-copy node, culling or picking by default |
| `InstancedMesh` (`mesh.createInstance`) | Tens to hundreds of copies that need their own node, picking, parenting or culling | CPU cost per instance per frame |
| `Mesh.MergeMeshes` | Different static meshes that share a material | The sources are disposed by default; merged parts can't move separately |

### Thin instances

```ts
import { Matrix } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh"; // required, see below

export function fillThinInstances(mesh: Mesh, count: number): void {
    const matrices = new Float32Array(count * 16);
    const colors = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
        Matrix.Translation((i % 100) * 2, 0, Math.floor(i / 100) * 2).copyToArray(matrices, i * 16);
        colors.set([Math.random(), Math.random(), Math.random(), 1], i * 4);
    }
    mesh.thinInstanceSetBuffer("matrix", matrices, 16);
    // Per-instance color for Standard and PBR materials; no material flag is needed (there is no `useVertexColor`).
    mesh.thinInstanceSetBuffer("color", colors, 4);
}
```

- **Import `@babylonjs/core/Meshes/thinInstanceMesh`.** Without it every `thinInstance*` method is a
  silent no-op stub, TypeScript still compiles, and only the original mesh renders.
- `thinInstanceSetBuffer(kind, data, stride, staticBuffer = true)`. A static buffer ignores later
  updates. Pass `false` for data you change, edit the array, then call
  `mesh.thinInstanceBufferUpdated("matrix")` once per frame.
- `thinInstanceAdd`, `thinInstanceSetMatrixAt` and `thinInstanceSetAttributeAt` default to
  `refresh = true`, which re-uploads the buffer and recomputes bounds on every call. In loops pass
  `false` and refresh once at the end.
- `thinInstanceCount` shows fewer instances without reallocating; it can't exceed the buffer size.
- All instances are culled together with one bounding box. After moving instances outside it,
  call `mesh.thinInstanceRefreshBoundingInfo()` or set `mesh.alwaysSelectAsActiveMesh = true`.
- Picking ignores thin instances until `mesh.thinInstanceEnablePicking = true`; the pick result's
  `thinInstanceIndex` then identifies the copy. Picking also needs `import "@babylonjs/core/Culling/ray";`.
- Custom per-instance data: `thinInstanceRegisterAttribute(kind, stride)` or
  `thinInstanceSetBuffer(kind, data, stride)`, read in your own shader.

### InstancedMesh and merging

```ts
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/instancedMesh"; // required, or createInstance throws

export function placeCopies(source: Mesh, count: number): void {
    source.registerInstancedBuffer("color", 4); // optional per-instance color
    source.instancedBuffers.color = new Color4(1, 1, 1, 1);
    for (let i = 0; i < count; i++) {
        const copy = source.createInstance(`copy${i}`);
        copy.position.x = i * 2;
        copy.instancedBuffers.color = new Color4(Math.random(), Math.random(), Math.random(), 1);
    }
}

export function mergeStatic(parts: Mesh[]): Mesh | null {
    // disposeSource = true, allow32BitsIndices = true (needed above 65,535 vertices)
    return Mesh.MergeMeshes(parts, true, true);
}
```

- Without `import "@babylonjs/core/Meshes/instancedMesh"`, `createInstance` throws "InstancedMesh
  needs to be imported before as it contains a side-effect required by your code".
- `Mesh.MergeMeshesAsync` merges without blocking the frame. Passing `multiMultiMaterials = true`
  (6th argument) keeps different materials as a `MultiMaterial`, which still costs one draw per
  material.

## 3. Freeze what doesn't change

```ts
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

export function freezeStaticScene(scene: Scene, staticMeshes: Mesh[]): void {
    scene.skipPointerMovePicking = true; // no hover picking; clicks still pick
    for (const mesh of staticMeshes) {
        mesh.freezeWorldMatrix();
        mesh.isPickable = false;
        mesh.material?.freeze();
    }
    scene.freezeActiveMeshes();
}
```

- `mesh.freezeWorldMatrix()` computes the world matrix once and keeps it. Call it after the final
  transform and parenting; to move the mesh, `unfreezeWorldMatrix()` first.
- `material.freeze()` stops readiness checks and most uniform updates. Property changes (colors,
  textures, new lights) are ignored until `unfreeze()`. Set thin-instance color buffers before
  freezing so the compiled shader includes them. Don't share one frozen material across meshes with
  different morph-target influences. `scene.freezeMaterials()` freezes all of them.
- `scene.freezeActiveMeshes()` stops re-evaluating which meshes are visible:
  - It runs once the scene is ready, using the current camera frustum. Meshes outside the view at
    that moment stay hidden when the camera turns. If the camera moves, set
    `mesh.alwaysSelectAsActiveMesh = true` on those meshes first, and pass `keepFrustumCulling = true`
    (5th argument) to keep per-frame frustum checks.
  - Meshes added, enabled or made visible later are not drawn, and instance counts stay fixed,
    until `scene.unfreezeActiveMeshes()`.
  - World matrices of active meshes are still updated each frame unless the first argument
    (`skipEvaluateActiveMeshes`) is `true`.
- `scene.blockMaterialDirtyMechanism = true` while adding or changing many meshes or materials in one
  batch, then set it back to `false`. Materials don't refresh while it's `true`.
- `scene.blockfreeActiveMeshesAndRenderingGroups = true` around disposing many meshes, then `false`.

## 4. Culling and LOD

- `mesh.cullingStrategy` picks the frustum test: `AbstractMesh.CULLINGSTRATEGY_STANDARD` (default,
  sphere then box), `CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY` (cheaper, less exact),
  `CULLINGSTRATEGY_OPTIMISTIC_INCLUSION` and `CULLINGSTRATEGY_OPTIMISTIC_INCLUSION_THEN_BSPHERE_ONLY`
  (faster for meshes that are almost always on screen). Import `AbstractMesh` from
  `@babylonjs/core/Meshes/abstractMesh`.
- `mesh.alwaysSelectAsActiveMesh = true` skips the test for meshes that are always visible.
- For thousands of static meshes, `import "@babylonjs/core/Culling/Octrees/octreeSceneComponent";`
  and call `scene.createOrUpdateSelectionOctree()`. Without the import it is a silent no-op. Call it
  again after adding meshes; it suits meshes that don't move.

```ts
import type { Mesh } from "@babylonjs/core/Meshes/mesh";

export function addLevelsOfDetail(full: Mesh, medium: Mesh, low: Mesh): void {
    for (const level of [medium, low]) {
        level.parent = full; // a level draws with its own transform; keep it on the full mesh
    }
    full.addLODLevel(30, medium); // used beyond 30 units from the camera
    full.addLODLevel(80, low);
    full.addLODLevel(150, null); // not drawn beyond 150 units
}
```

- A mesh used as a LOD level is no longer drawn on its own. A mesh can be a level of only one
  master.
- With `full.useLODScreenCoverage = true`, the first argument is a screen-coverage fraction (0 to 1)
  instead of a distance: a level is used when the mesh covers less than that share of the screen.

## 5. Scene performance priority

```ts
import { Scene, ScenePerformancePriority } from "@babylonjs/core/scene";

export function preferSpeed(scene: Scene): void {
    scene.performancePriority = ScenePerformancePriority.Intermediate; // set before creating meshes
    scene.autoClear = true; // Intermediate turns it off; keep it unless a skybox covers every pixel
}
```

| Mode | What it changes |
|---|---|
| `BackwardCompatible` (default) | Nothing |
| `Intermediate` | `skipPointerMovePicking = true` and `autoClear = false`; meshes created afterwards get `alwaysSelectAsActiveMesh = true` and `isPickable = false`; Standard and PBR materials check readiness only once |
| `Aggressive` | Intermediate plus `skipFrustumClipping = true`, rendering state kept between frames, new meshes get `doNotSyncBoundingInfo = true`, and each mesh freezes its instance lists after its first render |

Existing meshes keep their flags, so set the mode first. Re-enable picking on meshes that need it
(`mesh.isPickable = true`). In Aggressive mode, instance counts and bounding boxes stop updating.

## 6. SceneOptimizer

`SceneOptimizer` watches `engine.getFps()` and degrades the scene step by step until a target is met.

```ts
import {
    HardwareScalingOptimization,
    PostProcessesOptimization,
    SceneOptimizer,
    SceneOptimizerOptions,
    ShadowsOptimization,
} from "@babylonjs/core/Misc/sceneOptimizer";
import type { Scene } from "@babylonjs/core/scene";

export function startOptimizer(scene: Scene): SceneOptimizer {
    const options = new SceneOptimizerOptions(50, 2000) // target fps, check interval (ms)
        .addOptimization(new ShadowsOptimization())
        .addOptimization(new PostProcessesOptimization())
        .addOptimization(new HardwareScalingOptimization(0, 2, 0.25)); // up to half resolution
    const optimizer = new SceneOptimizer(scene, options);
    optimizer.onSuccessObservable.add(() => console.log("target reached"));
    optimizer.onFailureObservable.add(() => console.log("ran out of optimizations"));
    optimizer.start();
    return optimizer;
}
```

- The deep import `@babylonjs/core/Misc/sceneOptimizer` has no side-effect requirements.
- `new SceneOptimizer(scene, options)` renumbers priorities in insertion order (one step per
  optimization); pass `false` as the 3rd argument to keep your own `priority` values.
  `SceneOptimizer.OptimizeAsync(scene, options?, onSuccess?, onFailure?)` keeps them and defaults to
  `ModerateDegradationAllowed()`.
- The presets `LowDegradationAllowed()`, `ModerateDegradationAllowed()` and
  `HighDegradationAllowed()` all start with `MergeMeshesOptimization`, which merges and disposes
  meshes that share a material. Don't use the presets if code keeps references to meshes, moves
  them, or picks them by name; build your own list instead.
- It reports success as soon as `getFps()` reaches the target, so a target above the display
  refresh rate never succeeds and keeps degrading the scene.

## 7. WebGPU: snapshot rendering and render bundles

Both features cut JavaScript cost per frame, not GPU cost, and both are ignored on WebGL. Use only
one at a time. Details, caveats and counters are in
[references/webgpu-fast-paths.md](references/webgpu-fast-paths.md).

```ts
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { SnapshotRenderingHelper } from "@babylonjs/core/Misc/snapshotRenderingHelper";
import type { Scene } from "@babylonjs/core/scene";

export function enableSnapshot(scene: Scene): SnapshotRenderingHelper {
    for (const mesh of scene.meshes) {
        mesh.alwaysSelectAsActiveMesh = true; // a mesh culled while recording is never drawn
    }
    const snapshot = new SnapshotRenderingHelper(scene); // sets FAST mode on WebGPU, no-op on WebGL
    snapshot.enableSnapshotRendering(); // records once the scene is ready, then replays
    return snapshot;
}

export function moveInSnapshot(snapshot: SnapshotRenderingHelper, mesh: AbstractMesh): void {
    mesh.position.y += 1;
    snapshot.updateMesh(mesh); // push the new transform into the recorded frame
}
```

- Snapshot rendering records the draw calls of one frame and replays them. The camera can move.
  Adding, removing, hiding or enabling meshes needs `disableSnapshotRendering()`, the change, then
  `enableSnapshotRendering()` (the calls are ref-counted pairs).
- The helper forces `ScenePerformancePriority.BackwardCompatible` while snapshot rendering is on.
- Render bundles without snapshot rendering: `engine.compatibilityMode = false` on a
  `WebGPUEngine` caches one bundle per draw and reuses it while nothing changes.

## 8. Resolution and fill rate

- `engine.setHardwareScalingLevel(level)`: values above 1 render fewer pixels (2 = half width and
  height). `adaptToDeviceRatio: true` renders at the device pixel ratio, which is expensive on
  high-DPI phones; cap it with a scaling level.
- Turn off antialiasing (`new WebGPUEngine(canvas, { antialias: false })`) when a post-process
  already smooths edges.

## 9. Bundle size

- Import each class from its own module (`@babylonjs/core/Meshes/mesh`), never from the
  `@babylonjs/core` root or `Legacy/legacy`; the root pulls in the whole engine.
- Create meshes with one builder module each, such as `CreateBox` from
  `@babylonjs/core/Meshes/Builders/boxBuilder`. `MeshBuilder` imports every builder.
- Feature registrations are side-effect imports (`Meshes/thinInstanceMesh`,
  `Meshes/instancedMesh`, `Culling/ray`, `Culling/Octrees/octreeSceneComponent` and others). Each
  costs bytes, so import only what the app uses; the full table is in `babylonjs-getting-started`.
- `@babylonjs/core/pure` is a side-effect-free barrel where each feature is turned on by an explicit
  `RegisterXxx()` call. Pick one style per project.
- Load heavy optional modules (Inspector, loaders, physics) with dynamic `import()`, and measure the
  production build output, not the development server.

## Don't

- Don't call `thinInstanceSetBuffer` without `import "@babylonjs/core/Meshes/thinInstanceMesh"`. It
  compiles, does nothing, and renders one mesh.
- Don't update a thin-instance buffer created with the default `staticBuffer = true`, or call
  `thinInstanceSetMatrixAt` in a loop with `refresh = true`.
- Don't create thousands of `InstancedMesh` or cloned meshes when thin instances fit.
- Don't call `scene.freezeActiveMeshes()` with a moving camera unless the meshes are
  `alwaysSelectAsActiveMesh` or the 5th argument (`keepFrustumCulling`) is used, and don't forget to
  unfreeze before adding meshes.
- Don't change a frozen material's properties and expect an update; `unfreeze()` first.
- Don't use `SceneOptimizerOptions` presets when application code holds mesh references.
- Don't switch to `ScenePerformancePriority.Intermediate` or `Aggressive` without checking
  `autoClear`, picking and later-created meshes.
- Don't set `engine.snapshotRendering = true` before the scene is ready; use
  `SnapshotRenderingHelper.enableSnapshotRendering()`, which waits.
- Don't judge performance from `getFps()` alone; it is capped by the display.
- Don't import from `@babylonjs/core` (root) to "save time"; it defeats tree shaking.
