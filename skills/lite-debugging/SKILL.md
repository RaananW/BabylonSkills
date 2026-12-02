---
name: lite-debugging
description: Diagnose Babylon Lite startup and rendering failures - numeric error decoding, uncaptured WebGPU validation errors, device loss and recovery, blank-canvas checks, scene-state inspection, draw-call diagnostics and subsystem debug geometry. Use when a Lite scene renders nothing, throws a #code, loses the GPU device, fails pipeline validation, or needs development diagnostics.
license: Apache-2.0
metadata:
  engine: lite
  babylon-lite: ">=1.43.0 <1.44.0"
  last-verified: "2026-12-02"
---

# Debugging Babylon Lite

Debug in layers: startup, scene ownership, registration, GPU validation, then device loss. Babylon
Lite exposes plain state and focused diagnostic functions rather than the Babylon.js Inspector.

## 1. Decode Lite errors

Lite normally throws compact numeric messages such as `#70`. In production, decode only the caught
error so the message table stays out of the initial bundle:

```ts
import { createEngine } from "@babylonjs/lite";

async function main(): Promise<void> {
    try {
        const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
        await createEngine(canvas);
    } catch (error) {
        const { decodeError } = await import("@babylonjs/lite");
        console.error(decodeError(error));
    }
}

main().catch(console.error);
```

In development, call `enableErrorDecoding()` once before operations that may throw. It installs a
global decoder, so later Lite errors already contain full messages. Statically importing either
`enableErrorDecoding` or `decodeError` pulls the message table into that bundle; prefer the dynamic
pattern for lean production entry points.

## 2. Capture WebGPU errors

WebGPU may report a bad pipeline or resource use as an uncaptured validation error instead of
throwing from the call that caused it. Subscribe immediately after engine creation:

```ts
import { onEngineDeviceLost, onEngineGpuError, type EngineContext } from "@babylonjs/lite";

export function installGpuDiagnostics(engine: EngineContext): () => void {
    const stopErrors = onEngineGpuError(engine, (error) => {
        console.error("WebGPU error:", error.message, error);
    });
    const stopLoss = onEngineDeviceLost(engine, (info) => {
        console.error("WebGPU device lost:", info.reason, info.message);
    });
    return () => {
        stopErrors();
        stopLoss();
    };
}
```

`onEngineGpuError` listens for validation, out-of-memory and internal errors that no error scope
caught. It follows replacement devices installed by device-loss recovery.

## 3. Recover from device loss

Enable scene recovery early and retain the returned handle:

```ts
import {
    enableDeviceLostSceneRecovery,
    type DeviceLostRecoveryHandle,
    type EngineContext,
} from "@babylonjs/lite";

export function enableRecovery(engine: EngineContext): DeviceLostRecoveryHandle {
    return enableDeviceLostSceneRecovery(engine, {
        onLost: (info) => console.warn("Device lost", info.reason),
        onRecovered: () => console.info("Rendering recovered"),
        onRecoveryFailed: (error) => console.error("Recovery failed", error),
    });
}
```

Recovery is best-effort. Every rendering-context kind registered at loss time needs its matching
strategy: use `enableDeviceLostSceneRecovery` for scenes,
`enableDeviceLostSpriteRecovery` for sprite renderers and
`enableDeviceLostTextRecovery` for text renderers. Call `handle.disable()` during teardown.

`onEngineDeviceLost` observes losses whether or not recovery is enabled. A normal
`disposeEngine` destroys the device; unsubscribe diagnostics before teardown if that event is not
useful to your application.

## 4. Diagnose a blank canvas

Check these in order:

1. Confirm `"gpu" in navigator`, then catch and decode `createEngine` failures.
2. Give the canvas nonzero CSS width and height. Lite sizes its backing store from the CSS size.
3. Create a camera and pass it to `addToScene`; this makes it `scene.camera`.
4. Assign a material to every procedural mesh, then pass each mesh to `addToScene`.
5. Add lights for lit PBR or Standard materials.
6. Add everything possible before `registerScene`, await it, then await `startEngine`.
7. Subscribe with `onEngineGpuError`; pipeline validation failures can otherwise look like a
   silent blank frame.
8. Inspect plain state: `scene.camera`, `scene.meshes`, `scene.lights`, object `name` fields, and
   `engine.drawCallCount` after frames begin.

Start from one camera, one hemispheric light and one opaque PBR box. Add loading, shadows,
post-processing and custom WGSL back one feature at a time.

The complete browser setup in [assets/main.ts](assets/main.ts) installs error, loss and recovery
diagnostics around a visible procedural scene.

## 5. Use subsystem diagnostics

- Physics: `createPhysicsViewer` plus `showPhysicsBody` / `showPhysicsConstraint`.
- Recast navigation: `createDebugNavMeshGeometry`.
- Navcat: `createNavcatDebugGeometry`.
- Picking: enable `enableDetailedPicking` only when primitive and interpolated surface details are
  needed.
- GPU timing: check `isGpuTimingSupported`, then use `setGpuTimingEnabled` and read
  `engine.gpuFrameTimeMs`.

Render returned debug geometry yourself and dispose the owning viewer or backend.

## 6. Inspector status

Babylon Lite 1.43.0 exports no Inspector or debug-layer API. Do not import
`@babylonjs/inspector`, call `scene.debugLayer.show()`, or mix a Babylon.js Inspector scene with
Lite objects. Use the plain public state and focused diagnostics above. If an interactive Babylon.js
Inspector is a hard requirement, choose Babylon.js for that project; see `choose-babylon-engine`.

## Don't

- Don't search only for thrown JavaScript exceptions; subscribe to `onEngineGpuError`.
- Don't ship static error-message imports unintentionally; dynamically import `decodeError` in
  production error paths.
- Don't assume device recovery covers sprites or text when only scene recovery was enabled.
- Don't call `forceWebGpuDeviceLossForTesting` outside controlled recovery tests.
- Don't use Babylon.js `scene.debugLayer`, `Inspector.Show`, `Engine.LastCreatedScene`, or the
  `BABYLON` global.
- Don't debug a complex blank scene all at once. Reduce it to one procedural lit mesh first.
