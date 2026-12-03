# Compute reference (Babylon.js 9.38, WebGPU only)

Verified against `@babylonjs/core` 9.38: `Compute/computeShader.pure.js`,
`Engines/WebGPU/Extensions/engine.computeShader.pure.js`, `Engines/WebGPU/webgpuComputeContext.js`
and `Buffers/storageBuffer.js`.

## Setup checklist

- Import `@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader` once. It adds
  `createComputeContext`, `createComputeEffect` and `computeDispatch` to `WebGPUEngine`.
- Check `engine.getCaps().supportComputeShaders`. It is `true` only on `WebGPUEngine`.
- Write plain WGSL with explicit `@group(g) @binding(b)`. Babylon still runs `#define`/`#ifdef`
  preprocessing on it, and numeric entries in the `defines` option become `const`s.
- Pass `bindingsMapping`: `{ name: { group, binding } }` for every resource you set by name.

## Constructor and options

```ts no-check
new ComputeShader(name, engine, shaderPath, {
    bindingsMapping,                      // required
    defines: ["#define TILE 8"],          // optional
    entryPoint: "main",                   // default "main"
    useExplicitComputePipelineLayout: false,
});
```

`shaderPath` is `{ computeSource: "..." }` for inline code, `{ compute: "name" }` or `"name"` for
code registered in `ShaderStore.ShadersStoreWGSL["nameComputeShader"]`, or
`{ computeElement: "domId" }`.

Bind resources by name:

| WGSL declaration | Babylon.js call |
|---|---|
| `var<uniform> p : Params;` | `setUniformBuffer("p", uniformBuffer)` |
| `var<storage, read> a : array<f32>;` / `read_write` | `setStorageBuffer("a", storageBuffer)` |
| `var t : texture_2d<f32>;` with its sampler at binding − 1 | `setTexture("t", texture)` |
| `var t : texture_2d<f32>;` without a sampler | `setTexture("t", texture, false)` |
| `var s : texture_storage_2d<rgba8unorm, write>;` | `setStorageTexture("s", texture)` |
| `var s : sampler;` (independent sampler) | `setTextureSampler("s", textureSampler)` |

`setTexture` with the default `bindSampler = true` binds the texture's sampler at the binding index
just below the texture's, so declare the sampler there and map only the texture name.

## Pipeline layout

By default the pipeline layout is derived from the WGSL ("auto" layout), and only bindings that the
entry point actually uses are part of it. Setting a resource for an unused binding raises a
validation error ("binding index N not present in the bind group layout"). Either use every
declared binding or pass `useExplicitComputePipelineLayout: true` so Babylon builds the layout
from your bindings.

## Dispatch and readback

- `dispatch(x, y, z)` takes workgroup counts. For N items and `@workgroup_size(64)`, dispatch
  `Math.ceil(N / 64)` and guard `if (i >= count) { return; }` in the shader.
- `dispatch` returns `false` and does nothing until the effect compiles and every bound resource is
  ready. Call it every frame from `scene.onBeforeRenderObservable`, or `await dispatchWhenReady`.
- `fastMode = true` skips the readiness and rebinding checks once everything is ready; set
  `triggerContextRebuild = true` after replacing a bound resource.
- `dispatchIndirect(buffer, offset)` reads the three workgroup counts from a buffer. Create that
  buffer with `Constants.BUFFER_CREATIONFLAG_INDIRECT | Constants.BUFFER_CREATIONFLAG_READWRITE`
  (from `@babylonjs/core/Engines/constants`); `StorageBuffer` always adds the storage flag.
- `storageBuffer.read(offset?, size?, buffer?, noDelay?)` copies on the GPU and maps the copy. With
  `noDelay` false (the default) it resolves after the next frame ends, so it never resolves if no
  render loop is running. Pass `noDelay = true` for one-off work. Pass a typed array as `buffer` to
  get that type back; otherwise the result is a `Uint8Array`.
- Reading back stalls the GPU pipeline. Keep data on the GPU when a shader consumes it next.

## Write a texture

```ts
import "@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader";
import { ComputeShader } from "@babylonjs/core/Compute/computeShader";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import type { Scene } from "@babylonjs/core/scene";

const gradientSource = `
@group(0) @binding(0) var dest : texture_storage_2d<rgba8unorm, write>;

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) id : vec3<u32>) {
    let size = textureDimensions(dest);
    if (id.x >= size.x || id.y >= size.y) {
        return;
    }
    let uv = vec2<f32>(id.xy) / vec2<f32>(size);
    textureStore(dest, vec2<i32>(id.xy), vec4<f32>(uv, 0.5, 1.0));
}`;

export async function createGradientTexture(engine: WebGPUEngine, scene: Scene, size = 256): Promise<RawTexture> {
    const texture = new RawTexture(null, size, size, Constants.TEXTUREFORMAT_RGBA, scene, false, false,
        Constants.TEXTURE_BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE, Constants.TEXTURE_CREATIONFLAG_STORAGE);
    const shader = new ComputeShader("gradient", engine, { computeSource: gradientSource }, {
        bindingsMapping: { dest: { group: 0, binding: 0 } },
    });
    shader.setStorageTexture("dest", texture);
    await shader.dispatchWhenReady(Math.ceil(size / 8), Math.ceil(size / 8), 1);
    return texture; // use it in any material, for example as a ShaderMaterial or PBR texture
}
```

A storage texture needs `TEXTURE_CREATIONFLAG_STORAGE` and a format the WGSL declares
(`rgba8unorm` for `TEXTUREFORMAT_RGBA` with `TEXTURETYPE_UNSIGNED_BYTE`).

## Feed compute output to a ShaderMaterial

```ts
import "@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader";
import { StorageBuffer } from "@babylonjs/core/Buffers/storageBuffer";
import { ComputeShader } from "@babylonjs/core/Compute/computeShader";
import type { WebGPUEngine } from "@babylonjs/core/Engines/webgpuEngine";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

const paintSource = `
@group(0) @binding(0) var<storage, read_write> colors : array<vec4<f32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id : vec3<u32>) {
    let count = arrayLength(&colors);
    if (id.x >= count) {
        return;
    }
    let t = f32(id.x) / f32(count);
    colors[id.x] = vec4<f32>(t, 1.0 - t, 0.5, 1.0);
}`;

export async function paintVerticesOnGpu(engine: WebGPUEngine, scene: Scene, mesh: Mesh): Promise<void> {
    const vertexCount = mesh.getTotalVertices();
    const colors = new StorageBuffer(engine, vertexCount * 16); // one vec4<f32> per vertex

    const paint = new ComputeShader("paint", engine, { computeSource: paintSource }, {
        bindingsMapping: { colors: { group: 0, binding: 0 } },
    });
    paint.setStorageBuffer("colors", colors);
    await paint.dispatchWhenReady(Math.ceil(vertexCount / 64));

    const material = new ShaderMaterial("computeColors", scene, {
        vertexSource: `attribute position : vec3<f32>;
uniform worldViewProjection : mat4x4<f32>;
var<storage, read> colors : array<vec4<f32>>;
varying vColor : vec4<f32>;
@vertex
fn main(input : VertexInputs) -> FragmentInputs {
    vertexOutputs.position = uniforms.worldViewProjection * vec4<f32>(vertexInputs.position, 1.0);
    vertexOutputs.vColor = colors[vertexInputs.vertexIndex];
}`,
        fragmentSource: `varying vColor : vec4<f32>;
@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
    fragmentOutputs.color = fragmentInputs.vColor;
}`,
    }, {
        attributes: ["position"],
        uniforms: ["worldViewProjection"],
        storageBuffers: ["colors"],
        shaderLanguage: ShaderLanguage.WGSL,
    });
    material.setStorageBuffer("colors", colors);
    material.onDisposeObservable.add(() => colors.dispose());
    mesh.material = material;
}
```

The compute shader writes the buffer as `read_write`; the vertex shader reads it as `read`, because
vertex shaders can't use writable storage. For indexed meshes, `vertexIndex` is the index-buffer
value, so it addresses per-vertex data.

## Cleanup

`ComputeShader` has no `dispose()`. Dispose the `StorageBuffer`s, `UniformBuffer`s and textures it
used. Compute pipelines are released with the engine.
