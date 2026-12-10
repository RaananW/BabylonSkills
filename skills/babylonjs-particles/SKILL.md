---
name: babylonjs-particles
description: Build particle effects in Babylon.js (@babylonjs/core) with CPU ParticleSystem, WebGPU/WebGL2 GPUParticleSystem, emitter shapes, color and size gradients, blend modes, and NodeParticleSystemSet (Node Particle Editor JSON or snippets). Use when adding fire, smoke, sparks, trails, explosions, or large GPU particle clouds to a Babylon.js scene, when GPU particles fail to render with deep imports, or when loading a Node Particle Editor graph in Babylon.js.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-10"
---

# Particles in Babylon.js

Use Babylon.js only when Babylon Lite can't do the job (`choose-babylon-engine`). For WebGPU-only
apps without Babylon.js-only requirements, use `lite-particles` instead.

Choose the system that matches the effect:

| Need | Use |
|---|---|
| Up to ~5,000 particles, custom `updateFunction`, sub-emitters, or broad compatibility | `ParticleSystem` |
| Tens or hundreds of thousands of particles updated entirely on the GPU | `GPUParticleSystem` (check `GPUParticleSystem.IsSupported`) |
| Artist-authored multi-system graphs from the Node Particle Editor (NPE) | `NodeParticleSystemSet` |

## 1. CPU `ParticleSystem` with gradients and emitter shapes

Always import `@babylonjs/core/Particles/particleSystem` (and a texture). Configure lifetime,
gradients, gravity, and blend mode, then call `start()`. Passing a `Mesh` or `AbstractMesh` as
`emitter` makes the system follow the mesh automatically.

```ts
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

export function createTorchFire(scene: Scene, emitter: AbstractMesh | Vector3): ParticleSystem {
    const ps = new ParticleSystem("torchFire", 1200, scene);
    ps.particleTexture = new Texture("/textures/flare.png", scene);
    ps.emitter = emitter;

    // Cone emitter shapes flame upward
    ps.createConeEmitter(0.25, Math.PI / 5);

    ps.minLifeTime = 0.4;
    ps.maxLifeTime = 1.0;
    ps.emitRate = 250;
    ps.minEmitPower = 1.2;
    ps.maxEmitPower = 2.6;
    ps.gravity = new Vector3(0, 1.5, 0);

    ps.addSizeGradient(0.0, 0.15);
    ps.addSizeGradient(0.4, 0.45);
    ps.addSizeGradient(1.0, 0.05);

    ps.addColorGradient(0.0, new Color4(1.0, 0.95, 0.5, 1.0));
    ps.addColorGradient(0.5, new Color4(1.0, 0.35, 0.05, 0.8));
    ps.addColorGradient(1.0, new Color4(0.15, 0.05, 0.05, 0.0));

    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
    return ps;
}
```

Other built-in emitter helpers on `ParticleSystem` and `GPUParticleSystem`:
`createPointEmitter`, `createBoxEmitter`, `createSphereEmitter`, `createHemisphericEmitter`,
`createCylinderEmitter`, and `createDirectedSphereEmitter`.

For one-shot bursts (explosions, impacts), set `ps.emitRate = 0`, `ps.manualEmitCount = 300`, and
`ps.disposeOnStop = true` with `ps.targetStopDuration = 1.5` so the system cleans itself up after
the last particle fades.

## 2. `GPUParticleSystem` and required backend side-effect imports

With tree-shakable deep imports, `GPUParticleSystem` needs its backend update shader side effect:

- **WebGPU:** `import "@babylonjs/core/Particles/computeShaderParticleSystem";`
- **WebGL2:** `import "@babylonjs/core/Particles/webgl2ParticleSystem";`

Import both if your app uses `WebGPUEngine` with `Engine` (WebGL2) fallback, and guard creation
with `GPUParticleSystem.IsSupported`:

```ts
import "@babylonjs/core/Particles/computeShaderParticleSystem";
import "@babylonjs/core/Particles/webgl2ParticleSystem";
import { GPUParticleSystem } from "@babylonjs/core/Particles/gpuParticleSystem";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { IParticleSystem } from "@babylonjs/core/Particles/IParticleSystem";
import type { Scene } from "@babylonjs/core/scene";

export function createSparkCloud(scene: Scene, origin: Vector3): IParticleSystem {
    const ps: IParticleSystem = GPUParticleSystem.IsSupported
        ? new GPUParticleSystem("sparks", { capacity: 50_000 }, scene)
        : new ParticleSystem("sparks", 4_000, scene);

    ps.particleTexture = new Texture("/textures/spark.png", scene);
    ps.emitter = origin;
    ps.emitRate = GPUParticleSystem.IsSupported ? 12_000 : 1_000;
    ps.minLifeTime = 0.5;
    ps.maxLifeTime = 2.0;
    ps.minSize = 0.04;
    ps.maxSize = 0.12;
    ps.color1 = new Color4(0.3, 0.8, 1.0, 1.0);
    ps.color2 = new Color4(0.9, 0.4, 1.0, 1.0);
    ps.colorDead = new Color4(0, 0, 0, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
    return ps;
}
```

Set `activeParticleCount` on `GPUParticleSystem` to dynamically scale down particle count on mobile
devices without reallocating the GPU buffer (`capacity`).

## 3. Node Particle Editor (`NodeParticleSystemSet`)

Load artist-built Node Particle Editor graphs from local JSON (`NodeParticleSystemSet.Parse`) or a
snippet ID (`ParseFromSnippetAsync`), then `buildAsync(scene)` and `start()`:

```ts
import "@babylonjs/core/Particles/particleSystemComponent";
import { NodeParticleSystemSet } from "@babylonjs/core/Particles/Node/nodeParticleSystemSet";
import type { ParticleSystemSet } from "@babylonjs/core/Particles/particleSystemSet";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

export async function startNodeParticles(
    scene: Scene,
    graphJson: unknown,
    emitter?: AbstractMesh
): Promise<{ nodeSet: NodeParticleSystemSet; built: ParticleSystemSet }> {
    const nodeSet = NodeParticleSystemSet.Parse(graphJson);
    const built = await nodeSet.buildAsync(scene);
    built.start(emitter);
    return { nodeSet, built };
}
```

Prefer bundling the exported JSON locally and using `NodeParticleSystemSet.Parse(json)` in
production rather than fetching from the public snippet server on startup.

## 4. Stopping, draining, and disposal

- `ps.stop()` halts new emissions while letting existing particles finish their lifetime naturally.
- `ps.stop(); ps.reset();` clears all live particles immediately.
- `ps.dispose()` releases buffers and removes the system from the scene (pass `false` to keep a
  shared `particleTexture` alive for other systems). For `NodeParticleSystemSet`, dispose both
  `built.dispose()` and `nodeSet.dispose()`.

## Don't

- Don't construct `GPUParticleSystem` with deep imports without also importing
  `computeShaderParticleSystem` (WebGPU) and/or `webgl2ParticleSystem` (WebGL2)—otherwise GPU
  update shaders fail to register.
- Don't skip checking `GPUParticleSystem.IsSupported` when targeting older WebGL environments.
- Don't call `ps.dispose(true)` (the default) when multiple particle systems share the same
  `particleTexture` instance—pass `ps.dispose(false)` and dispose the shared texture once.
- Don't leave looping particle systems emitting off-screen when hidden; call `ps.stop()` when paused
  or culled.
