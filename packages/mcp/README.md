# babylon-skills-mcp

An MCP server for writing GPU and 3D web code with **Babylon Lite** (`@babylonjs/lite`, preferred) or
**Babylon.js** (`@babylonjs/core`). It answers from the `@babylonjs/lite` version installed in your
project, so it stays correct even when that differs from the version the skills were written for.

> **Not published yet.** The package name is provisional (see `config/project.json` in the repository),
> and `package.json` stays `"private": true` until it is published.

## Tools

| Tool | What it does |
|---|---|
| `search_babylon_lite_api` | Finds Lite exports by name or topic, with signatures and one-line docs. |
| `get_babylon_lite_api` | Returns full declarations (doc comments, every option field). Unknown names get the closest real exports. |
| `validate_babylon_code` | Type-checks a TypeScript module against the installed packages, flags forbidden patterns (three.js, the `BABYLON` global, raw WebGL/WebGPU setup, Babylon.js idioms in Lite code), and compiles WGSL written inline in Lite shader calls (see below). |
| `validate_wgsl` | Compiles WGSL with a real WebGPU compiler and reports errors with line, column and the offending source line. |
| `recommend_babylon_engine` | Decides between Lite and Babylon.js for a feature list, from the installed Lite exports. |

### WGSL validation

`validate_wgsl` compiles WGSL without a browser or GPU:

- **Dawn** (the optional `webgpu` dependency) runs Tint, Chrome's WGSL compiler, on Dawn's `null`
  backend. Prebuilt binaries cover macOS, Linux and Windows on x64 and arm64.
- **naga** (`naga-wasm`, Firefox's and wgpu's compiler as WebAssembly) is the fallback wherever Dawn
  can't load. It compiles modules but can't create pipelines.
- Both are optional dependencies, so an install never fails because of them. `naga-wasm` declares
  Node.js 24.12+ but works on Node.js 20 and 22; engine-strict installs on older Node skip it.
- If neither loads, the tool says so and explains why instead of guessing.

Set `BABYLON_SKILLS_WGSL_VALIDATOR=dawn` or `naga` to force one.

Targets:

| `target` | Fields | What is compiled |
|---|---|---|
| `module` | `code` | The WGSL as given. |
| `shader-material` | `vertexSource`, `fragmentSource`, `attributes`, optional `uniforms`, `samplers`, `storageBuffers`, `defines`, `attributeFormats` | What `createShaderMaterial` compiles: Lite's generated prelude (`shaderSystem`, `shaderUniforms`, `VertexInput`, samplers, storage buffers, defines) plus your source. |
| `compute` | `computeSource`, optional `entryPoint`, `bindings`, `automaticLayout` | What `createComputeShader` compiles. `bindings` lists the binding helper calls as `{ helper, name, options }`, e.g. `{ "helper": "computeStorageBufferBinding", "name": "data", "options": { "group": 0, "binding": 0 } }`. |
| `effect` | `fragmentWGSL`, optional `vertexWGSL`, `bindings` | What `createEffectWrapper` compiles: Lite's fullscreen vertex shader plus your fragment shader. `bindings` are the `EffectBindingLayout` objects. |

The Lite targets don't copy Lite's prelude logic. They run Lite's own material, compute and effect
code against the compiler, so the result matches what the installed Lite version does. With Dawn this
also creates the pipelines, which checks entry points (`mainVertex`/`mainFragment`, `main`,
`effectFragment`), stage interfaces, and that the shader's bindings match the layout Lite builds from
your declarations (a shader binding Lite doesn't declare fails, as it would at runtime). Lite option errors (such as an
unsupported attribute) are decoded and reported. `enable f16;` and similar directives get a note on
the device feature they need and how to request it from Lite.

`validate_babylon_code` runs the same checks on every `createShaderMaterial`, `createComputeShader`
and `createEffectWrapper` call whose WGSL it can read without running the code: string or template
literals without `${}` interpolation (optionally tagged `wgsl`), inline or through a `const` in the
same file, including imports under another name. Static `bindings` (compute binding helper calls,
effect binding objects) and `setShaderAttributeFormats(material, { ... })` on the same material are
applied. Errors are
reported at their line in your TypeScript. Calls it can't read are listed with the reason, so you can
check those strings with `validate_wgsl`.

## Resources and prompts

Every skill is a `babylon-skill://<name>` resource (its `SKILL.md`).

Prompts load the matching skills for common workflows:

| Prompt | Argument | Inlined skills |
|---|---|---|
| `start-lite-scene` | `goal` | `babylon-core-rules`, `lite-getting-started`, `lite-scene-composition` |
| `port-babylonjs-to-lite` | `code` | `babylon-core-rules`, `choose-babylon-engine`, `lite-port-from-babylonjs`, `lite-getting-started` |
| `port-threejs-to-babylon` | `code` | `babylon-core-rules`, `lite-port-from-threejs`, `choose-babylon-engine`, `lite-getting-started` |
| `port-shadertoy-to-lite` | `code` | `babylon-core-rules`, `lite-port-shadertoy` |
| `write-lite-wgsl-material` | `effect` | `babylon-core-rules`, `lite-wgsl-shaders` |

Each prompt also lists related skills to read as resources when needed.

## Which project it reads

1. `--project <dir>`, when given.
2. Otherwise the first workspace root the client reports through MCP roots (preferring one with
   `@babylonjs/lite` installed). Plugin hosts often start servers in the plugin directory, so this
   matters there.
3. Otherwise the working directory.

If the project has no `@babylonjs/lite`, the server uses the copy it ships with and says so in every
answer.

## Run it

Once published:

```json
{ "mcpServers": { "babylon-skills": { "command": "npx", "args": ["-y", "babylon-skills-mcp"] } } }
```

From a clone of the repository (no build needed):

```json
{ "mcpServers": { "babylon-skills": { "command": "<clone>/node_modules/.bin/tsx", "args": ["<clone>/packages/mcp/src/main.ts", "--project", "<your project>"] } } }
```

Or build it and run the output with plain Node.js 20+:

```bash
pnpm --filter babylon-skills-mcp build   # bundles src/ to dist/ and copies skills/ and config/ into it
node packages/mcp/dist/main.js --project <your project>
```

## Publishing checklist

1. Settle the name in `config/project.json` (`packages.mcp`) and match it in this `package.json`, with
   the same `version`. A unit test enforces both.
2. Remove `"private": true`, then `npm publish` from `packages/mcp` (`prepack` runs the build). The
   build bundles `@babylon-skills/shared`; its dependencies are listed here so they install alongside.
3. Set `"mcpPublished": true` in `config/project.json` and run `pnpm build:adapters`. The plugin
   manifests then register the server as `npx -y <name>@<version>`.

`@babylonjs/lite` is pinned to the same version as the repository's engines; `pnpm update:engines`
bumps both.
