# WebGPU fast paths in Babylon.js

Both paths below reduce JavaScript work per frame on a `WebGPUEngine`. Neither changes GPU cost much,
and both are ignored by the WebGL `Engine`. Benchmark before and after: a scene that has to rebuild
its recording or bundles every frame gets slower, not faster.

## Snapshot rendering

The engine records the draw calls of one frame and replays them on later frames.

| Mode (`engine.snapshotRenderingMode`) | What still updates |
|---|---|
| `Constants.SNAPSHOTRENDERING_STANDARD` | Uniform buffers, so material parameters and light changes still apply |
| `Constants.SNAPSHOTRENDERING_FAST` | Only the scene uniform buffer (camera); mesh transforms through `SnapshotRenderingHelper.updateMesh` |

`Constants` comes from `@babylonjs/core/Engines/constants`.

### With the helper (recommended for FAST mode)

```ts
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { SnapshotRenderingHelper } from "@babylonjs/core/Misc/snapshotRenderingHelper";
import type { Scene } from "@babylonjs/core/scene";

export function setUpSnapshot(scene: Scene): SnapshotRenderingHelper {
    for (const mesh of scene.meshes) {
        mesh.alwaysSelectAsActiveMesh = true;
    }
    const snapshot = new SnapshotRenderingHelper(scene);
    snapshot.enableSnapshotRendering();
    return snapshot;
}

export function addMeshLater(scene: Scene, snapshot: SnapshotRenderingHelper, mesh: Mesh): void {
    snapshot.disableSnapshotRendering();
    mesh.alwaysSelectAsActiveMesh = true;
    snapshot.fixMeshes([mesh]);
    snapshot.enableSnapshotRendering();
}
```

- The constructor sets `snapshotRenderingMode` to FAST and calls `fixMeshes()`. It does not enable
  snapshot rendering.
- `enableSnapshotRendering()` waits until the scene is ready, renders a full frame, then turns on
  `engine.snapshotRendering`. `isReady` is `false` while that is in progress.
- Enable and disable calls are ref-counted. Call `enableSnapshotRendering()` once for every
  `disableSnapshotRendering()`.
- `updateMesh(meshOrMeshes)` pushes new position, rotation, scaling and `visibility` values. It can't
  add or remove a draw: changes to `isVisible`, `setEnabled`, mesh lists or instance counts need a
  disable/enable pair.
- `fixMeshes(meshes?)` prepares meshes added later: it turns off `ignoreCameraMaxZ` and fixes the
  number of morph-target influences (`morphTargetsNumMaxInfluences` option, default 20).
- Skeletons, `infiniteDistance` meshes and Gaussian splats are updated by the helper every frame.
- For a glow or highlight layer, call `updateMeshesForEffectLayer(layer)`.
- For a CPU particle system, call `fixParticleSystem(system)` before enabling. GPU particle systems
  are not supported.
- The helper re-records after an engine resize.
- While snapshot rendering is on, the helper forces `scene.performancePriority` to
  `BackwardCompatible` and restores the previous value when it is disabled.
- `dispose()` removes the helper's observers.

### Without the helper

```ts no-check
engine.snapshotRenderingMode = Constants.SNAPSHOTRENDERING_STANDARD;
scene.executeWhenReady(() => {
    engine.snapshotRendering = true; // the next frame is recorded
});
// after a change the current mode can't express:
engine.snapshotRenderingReset();
```

- Set `engine.snapshotRendering = true` only when the next frame renders everything: anything not
  ready (a texture, a compiling shader) at recording time is missing from every replayed frame.
- `engine.snapshotRenderingReset()` records a new snapshot on the next frame.
- `engine.snapshotRenderingReuseDraws = true` lets a new recording reuse the commands of draws whose
  mesh and material didn't change.

### What to expect

- In FAST mode most per-frame JavaScript is skipped, so the Inspector's active-mesh and vertex
  counters stay at 0, and draw-call counters don't reflect replayed draws.
- Culling and LOD selection are frozen to the recorded frame. Set `alwaysSelectAsActiveMesh = true`
  so nothing is culled while recording.

## Non-compatibility mode (render bundles)

```ts no-check
engine.compatibilityMode = false; // WebGPUEngine only; true by default
```

- Each submesh draw is recorded into a `GPURenderBundle` and reused on later frames while its mesh,
  material and render context stay the same.
- `engine.countersLastFrame.numBundleCreationNonCompatMode` should stay near 0;
  `numBundleReuseNonCompatMode` counts reused bundles. Both are 0 when the mode is off.
- Causes of rebuilding every frame: changing a material property twice in one frame, one material
  shared by meshes with different skeletons or morph targets, pickable meshes whose vertex data is
  updated, `material.needDepthPrePass`.
- After changing `sideOrientation`, `disableDepthWrite`, `forceDepthWrite`, `depthFunction`,
  `disableColorWrite`, `zOffset` or stencil state on a material, call `mesh.resetDrawCache()` or
  `scene.resetDrawCache()`. Do the same after changing the `samples` of a render target or
  post-process.
- Not supported in this mode: occlusion queries and `material.separateCullingPass = true`.
- While a snapshot is recording or replaying, the snapshot path is used instead of these per-draw
  bundles.
