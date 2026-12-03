# Streamed clustered mesh LOD (MeshLoD) details

Reference for `loadMeshLoD` and related exports in `@babylonjs/lite` 1.43.

## Producing `.mlod` files

Convert glTF/GLB offline with `mesh-lod-tool` from
[MegameshCLI](https://github.com/CedricGuillemet/MegameshCLI) (Apache-2.0, prebuilt for macOS,
Linux and Windows):

```bash
mesh-lod-tool --input statue.glb --output statue.mlod --stats-json stats.json
```

- One output file holds one glTF primitive. A multi-primitive input produces
  `statue.mesh000.prim000.mlod`, `statue.mesh001.prim000.mlod`, and so on. Use `--mesh N` and
  `--primitive N` to convert one primitive.
- Files store geometry only. Materials and node transforms stay in your app: build a PBR material
  or reuse one from the source glTF, and place the instance yourself.
- `asset.metadata` reports `meshIndex`, `primitiveIndex`, `sourceTriangleCount`, `boundsMin`,
  `boundsMax`, page counts and the tool version.

## Serving

- Lite reads the first 64 KiB with an HTTP `Range` request, then the rest of the coarse bootstrap,
  then individual fine pages. Serve `.mlod` with byte-range support (`206 Partial Content`).
- Serve with identity encoding. A gzip or brotli `Content-Encoding` fails with
  `MLOD_HTTP_ENCODING`, because compression breaks the stored byte offsets.
- A server that ignores `Range` and returns `200` still works, but the whole file is downloaded
  and kept in memory.
- `loadMeshLoD` also accepts an `ArrayBuffer` or `Blob` of the whole file.
- Page decoding uses the meshoptimizer decoder script. It loads on the first decode from
  `setMeshoptBaseUrl(url)` + `meshopt_decoder.js`, which defaults to `https://cdn.babylonjs.com/`.
  Self-host it for offline or CSP-restricted apps; a load failure is `MLOD_DECODER_LOAD`.

## Load options (`loadMeshLoD(engine, source, options?)`)

| Option | Default | Meaning |
|---|---|---|
| `screenSpaceError` | `2` | Target error in pixels; lower is finer and streams more |
| `lodHysteresis` | `0.15` | Damps switching between levels |
| `cacheCapacityBytes` | 128 MiB | Fixed GPU arena size for this asset |
| `cacheBudgetBytes` | min(128 MiB, capacity) | Resident GPU budget; adjustable later up to the capacity |
| `cpuPageCacheBytes` | 64 MiB | Downloaded pages kept on the CPU |
| `maxConcurrentRequests` | `4` | Parallel page requests |
| `retryCount`, `retryDelaysMs` | `2` | Page request retries |
| `selectionMode` | `"gpu"` | `"cpu"` is a reference and diagnostic path |
| `request` | | `{ fetch?, headers?, credentials? }` for authenticated or instrumented fetches |
| `signal` | | `AbortSignal` that cancels loading |

Invalid values throw `MLOD_INVALID_OPTION` before any network request. A budget too small for the
pinned coarse pages fails with `MLOD_BUDGET_TOO_SMALL`.

## Runtime control

- `setMeshLoDScreenSpaceError(asset, pixels)`: quality and bandwidth trade-off. Per instance, set
  `instance.screenSpaceError` or pass it to `createMeshLoDInstance`.
- `setMeshLoDCacheBudget(asset, bytes)`: shrink or grow residency, at most `cacheCapacityBytes`.
- `setMeshLoDStreamingPaused(asset, paused)`: stop fetching finer pages. The resident cut keeps
  rendering.
- `setMeshLoDSelectionMode(asset, "gpu" | "cpu")`.
- `setMeshLoDDebugView(asset, view)` with `"meshlet-id"`, `"lod-depth"`, `"selected-group"`,
  `"page-residency"`, `"requested-pages"`, `"meshlet-cone"` or `"none"`.
- `getMeshLoDDiagnostics(asset)` returns a live object updated each frame: rendered and source
  triangles, selected meshlets, page counts (requested, in flight, resident, failed), downloaded
  bytes, cache use and the current selection mode.
- `instance.visible = false` hides one instance without removing it.

## Scene rules

- Add every new asset/material pair with `addMeshLoDToScene` before `registerScene`. After
  registration you can only add more instances of a pair that is already registered; anything else
  throws `MLOD_INVALID_OPTION`.
- The scene must use the engine that loaded the asset.
- Engines created with `useFloatingOrigin: true` aren't supported.
- An instance is a `SceneNode`. Position, rotate, scale or parent it like any node. Instances
  share one asset's GPU pages; use one asset with many instances for repeated objects.

## Supported materials

Opaque PBR metallic-roughness only: base color, normal, occlusion/ORM and emissive maps, unlit and
double-sided. These throw `MLOD_UNSUPPORTED_MATERIAL`: alpha blending (including `alpha < 1`),
alpha cutoff masking, transmission, clearcoat, sheen, UV2, per-texture UV transforms, per-material
or local environments, stencil state and material plugins. The scene environment still lights it.

## Errors and cleanup

- Every MeshLoD failure is an `Error` with a stable `code`; narrow it with `isMeshLoDError(error)`.
  Codes include `MLOD_HTTP_STATUS`, `MLOD_HTTP_RANGE`, `MLOD_HTTP_ENCODING`, `MLOD_BAD_MAGIC`,
  `MLOD_UNSUPPORTED_VERSION`, `MLOD_*_INTEGRITY`, `MLOD_ABORTED` and `MLOD_DISPOSED`.
- A failed fine page doesn't remove the coarse surface; it is counted in
  `diagnostics.terminalFailedPageCount`.
- `removeMeshLoDFromScene(scene, instance)` stops drawing an instance immediately.
- `disposeMeshLoDAsset(asset)` aborts streaming and releases GPU and CPU memory. It is idempotent,
  and a disposed asset can't render again. Remove its instances from every scene first.
