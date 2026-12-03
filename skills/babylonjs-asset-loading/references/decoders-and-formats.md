# Decoders and formats (Babylon.js 9.38)

Details behind sections 7, 9 and 10 of the skill. Paths were checked against the installed
`@babylonjs/core`, `@babylonjs/loaders` and `@babylonjs/serializers` 9.38.0 and the Babylon CDN.

## Self-hosting decoder files

With `Tools.ScriptBaseUrl = "/babylon"`, every decoder URL that starts with
`https://cdn.babylonjs.com` is rewritten to start with `/babylon` instead. The KTX2 decoder passes the
same base to its worker, so its transcoders move too. Download the files for your exact engine
version from `https://cdn.babylonjs.com/v<version>/` (for example `https://cdn.babylonjs.com/v9.38.0/`)
and keep the relative paths:

| Decoder | Files under the base URL |
|---|---|
| Draco (`KHR_draco_mesh_compression`) | `draco_wasm_wrapper_gltf.js`, `draco_decoder_gltf.wasm`, `draco_decoder_gltf.js` (fallback without WebAssembly) |
| meshopt (`EXT_meshopt_compression`) | `meshopt_decoder.js` |
| KTX2 / Basis (`KHR_texture_basisu`, `.ktx2` textures) | `babylon.ktx2Decoder.js`, `zstddec.wasm`, and in `ktx2Transcoders/1/`: `uastc_astc.wasm`, `uastc_bc7.wasm`, `uastc_rgba8_unorm_v2.wasm`, `uastc_rgba8_srgb_v2.wasm`, `uastc_r8_unorm.wasm`, `uastc_rg8_unorm.wasm`, `msc_basis_transcoder.js`, `msc_basis_transcoder.wasm` |

- Only the files a model needs are requested. The KTX2 transcoder chosen depends on the GPU's
  compressed formats, so ship all of them.
- `Tools.ScriptBaseUrl` affects only URLs that still point at the default CDN. If you also set a
  decoder's own configuration, that URL is used as given.
- The Draco and KTX2 workers start from `blob:` URLs, so a Content Security Policy must allow
  `worker-src blob:`. Compiling WebAssembly under a CSP needs `'wasm-unsafe-eval'` in `script-src`.

## Per-decoder configuration

```ts no-check
import { DracoDecoder } from "@babylonjs/core/Meshes/Compression/dracoDecoder";
import { MeshoptCompression } from "@babylonjs/core/Meshes/Compression/meshoptCompression";
import { KhronosTextureContainer2 } from "@babylonjs/core/Misc/khronosTextureContainer2";

DracoDecoder.DefaultConfiguration = {
    wasmUrl: "/decoders/draco_wasm_wrapper_gltf.js",
    wasmBinaryUrl: "/decoders/draco_decoder_gltf.wasm",
    fallbackUrl: "/decoders/draco_decoder_gltf.js",
    numWorkers: 2, // 0 decodes on the main thread
};
MeshoptCompression.Configuration = { decoder: { url: "/decoders/meshopt_decoder.js" } };
KhronosTextureContainer2.URLConfig.jsDecoderModule = "/decoders/babylon.ktx2Decoder.js";
```

- `IDracoCodecConfiguration` also accepts `wasmBinary` (an `ArrayBuffer` you already fetched),
  `jsModule` and a ready `workerPool`.
- `DracoDecoder.Default` is created on first use. If you change `DefaultConfiguration` later, call
  `DracoDecoder.ResetDefault()` so the next load uses it.
- `KhronosTextureContainer2.URLConfig` also has `wasmUASTCToASTC`, `wasmUASTCToBC7`,
  `wasmUASTCToRGBA_UNORM`, `wasmUASTCToRGBA_SRGB`, `wasmUASTCToR8_UNORM`, `wasmUASTCToRG8_UNORM`,
  `jsMSCTranscoder`, `wasmMSCTranscoder` and `wasmZSTDDecoder`. `null` means "the decoder's default".
- `Tools.AssetBaseUrl` does the same rewrite for `https://assets.babylonjs.com/core` (the environment
  helper's default textures). `Tools.CDNBaseUrl = url` sets both bases.

## Static glTF extension modules

Every built-in extension has a side-effect module at
`@babylonjs/loaders/glTF/2.0/Extensions/<NAME>`, for example `KHR_draco_mesh_compression`,
`EXT_meshopt_compression`, `KHR_texture_basisu`, `KHR_texture_transform`, `KHR_mesh_quantization`,
`KHR_materials_variants`, `KHR_materials_transmission`, `KHR_materials_clearcoat`,
`KHR_lights_punctual`, `KHR_animation_pointer`, `EXT_mesh_gpu_instancing`, `MSFT_lod` and
`KHR_gaussian_splatting`. A `<NAME>.pure` module beside each exports the class without registering it.

`registerBuiltInGLTFExtensions()` from `@babylonjs/loaders/glTF/2.0/Extensions/dynamic` registers
all of them as on-demand factories. `registerBuiltInLoaders()` already calls it.

## Formats registered by `registerBuiltInLoaders`

| Loader name (`pluginOptions` key) | Extensions | Notes |
|---|---|---|
| `gltf` | `.gltf`, `.glb` | glTF 2.0 only through the dynamic registry |
| `obj` | `.obj` | See `babylonjs-features-not-in-lite` |
| `stl` | `.stl` | See `babylonjs-features-not-in-lite` |
| `fbx` | `.fbx` | See `babylonjs-features-not-in-lite` |
| `bvh` | `.bvh` | Motion-capture animation |
| `splat` | `.splat`, `.ply`, `.spz`, `.sog`, `.json` (SOG metadata) | Produces `GaussianSplattingMesh` |
| `usd` | `.usd`, `.usda`, `.usdc`, `.usdz` | OpenUSD importer in WebAssembly and a worker |

## Gaussian splats offline

```ts no-check
await LoadAssetContainerAsync("/scans/room.spz", scene, {
    pluginOptions: {
        splat: {
            spzLibraryUrl: undefined, // use the built-in SPZ parser instead of fetching @adobe/spz from unpkg.com
            deflateURL: "/vendor/fflate.umd.js", // zipped .sog: self-hosted fflate UMD build
        },
    },
});
```

- Instead of `deflateURL`, pass an imported fflate module as `fflate`.
- Other options: `keepInRam` (keep CPU buffers for editing), `flipY`, `disableAutoCameraLimits`,
  `useSogTextures` (dequantize SOG on the GPU) and `gaussianSplattingMesh` (load into an existing mesh).
- Add `import type {} from "@babylonjs/loaders/SPLAT/splatFileLoader";` for typed options.

## USD

The USD loader downloads its importer (`glueUrl`, `wasmUrl`, `dataUrl`, `workerUrl`) from
`https://cdn.babylonjs.com/babylonUsdImporter/<protocol version>/`. `Tools.ScriptBaseUrl` does not
move these. Set `USDFileLoader.DefaultConfiguration` (import it from
`@babylonjs/loaders/USD/usdFileLoader.pure`; the non-pure module also registers the loader statically)
or pass the four URLs in `pluginOptions.usd`. Those options also take `onProgress`, `onLog` and
`onComplete` callbacks.

## Exporters

| Format | Function | Returns |
|---|---|---|
| GLB | `GLTF2Export.GLBAsync(scene, "name.glb", options)` | `GLTFData`; `files["name.glb"]` is a `Blob` |
| glTF | `GLTF2Export.GLTFAsync(scene, "name.gltf", options)` | `GLTFData`; `files["name.gltf"]` is a string, plus `name.bin` and textures as `Blob`s |
| OBJ | `OBJExport.OBJ(meshes, materials?, matlibname?, globalposition?)` | OBJ text; `OBJExport.MTL(mesh)` returns the material file |
| STL | `STLExport.CreateSTL(meshes, download, fileName, binary)` | ASCII string, or binary data when `binary` is `true` |
| USDZ | `USDZExportAsync(scene, options, meshPredicate?)` | `Promise<Uint8Array>` |

- Import paths: `@babylonjs/serializers/glTF/2.0/glTFSerializer`,
  `@babylonjs/serializers/OBJ/objSerializer`, `@babylonjs/serializers/stl/stlSerializer` and
  `@babylonjs/serializers/USDZ/usdzExporter`.
- `GLTFData.downloadFiles()` saves every file through the browser.
- glTF export options include `shouldExportNode`, `shouldExportAnimation`, `animationSampleRate`,
  `exportUnusedUVs`, `removeNoopRootNodes` and `meshCompressionMethod: "Draco"` (which also needs the
  `KHR_draco_mesh_compression` serializer extension and the Draco encoder files).
- USDZ export loads fflate from unpkg.com unless a global `fflate` exists; pass `fflateUrl` to
  self-host it.
