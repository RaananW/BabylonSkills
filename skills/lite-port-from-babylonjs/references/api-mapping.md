# Babylon.js → Babylon Lite API mapping

Verified against `@babylonjs/lite` 1.43.0 and `@babylonjs/core` 9.38.0. Each Lite object must still be
passed to `addToScene` before `registerScene`. Confirm option names in the `lite-api-reference` skill
before writing them.

## Engine and scene

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `new Engine(canvas, true)` | `await createEngine(canvas)` | WebGPU only. MSAA: `{ msaaSamples: 1 \| 4 }`. |
| `new WebGPUEngine(canvas)` + `await engine.initAsync()` | `await createEngine(canvas)` | |
| `engine.setHardwareScalingLevel(n)` | `createEngine(canvas, { maxDevicePixelRatio })`, or set `engine.maxDevicePixelRatio` | Lite caps the device pixel ratio instead of dividing it. |
| `engine.resize()` on window resize | Delete | Optional: `enableSurfaceResizeObserver(engine)`. |
| `new Scene(engine)` | `createSceneContext(engine)` | |
| `scene.clearColor = new Color4(r, g, b, a)` | `scene.clearColor = { r, g, b, a }` | |
| `engine.runRenderLoop(() => scene.render())` | `await registerScene(scene); await startEngine(engine);` | `startEngine` resolves after the first frame. |
| `engine.stopRenderLoop()` | `stopEngine(engine)` | |
| `scene.dispose()`, `engine.dispose()` | `disposeScene(scene)`, `disposeEngine(engine)` | Stop the engine first. |
| `scene.onBeforeRenderObservable.add(fn)`, `scene.registerBeforeRender(fn)` | `onBeforeRender(scene, (deltaMs) => ...)` | No unsubscribe; use a flag. |
| `scene.onDisposeObservable.add(fn)` | `onSceneDispose(scene, fn)` | Returns a remover. |
| `scene.getEngine().getDeltaTime()` | `deltaMs` argument | Milliseconds, like Babylon.js. |
| `scene.meshes`, `scene.getMeshByName(name)` | `scene.meshes`, `scene.meshes.find((m) => m.name === name)` | |
| `scene.activeCamera = camera` | `scene.camera = camera` | Adding a camera also makes it active. |
| `scene.useRightHandedSystem = true` | Bundler resolve condition `babylon-lite-rh` | Build-time and bundle-wide. Keep coordinates unchanged. |
| `scene.fogMode`, `fogDensity`, `fogStart`, `fogEnd`, `fogColor` | `setFog(scene, { mode, density, start, end, color })` | Modes match `Scene.FOGMODE_*`: 1 exp, 2 exp2, 3 linear. Call before `registerScene`. |
| `scene.imageProcessingConfiguration.toneMappingEnabled`, `toneMappingType = ACES`, `exposure`, `contrast` | `scene.imageProcessing.toneMappingEnabled`, `.toneMapping = AcesToneMapping`, `.exposure`, `.contrast` | Set before registration; afterwards use `setSceneImageProcessing(scene, update)`. |
| `new NullEngine()` | `createNullEngine()` | See `lite-headless`. |

## Math

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `new Vector3(x, y, z)` for camera position or target | `{ x, y, z }` | `Vec3` object. `vec3(x, y, z)` also builds one. |
| `new Vector3(x, y, z)` for a light direction or position | `[x, y, z]` | Tuple. |
| `new Color3(r, g, b)`, `new Color4(r, g, b, a)` | `[r, g, b]`, `[r, g, b, a]` | `scene.clearColor` is `{ r, g, b, a }`. |
| `mesh.position = new Vector3(...)` | `mesh.position.set(x, y, z)` | `position`, `scaling`, `rotationQuaternion` are read-only properties. |
| `a.add(b)`, `a.subtract(b)`, `a.scale(s)` | `addVec3(a, b)`, `subtractVec3(a, b)`, `scaleVec3(a, s)` | `*InPlace` and `*ToRef` variants exist. |
| `Vector3.Dot`, `Vector3.Cross`, `v.length()`, `v.normalize()` | `dotVec3`, `crossVec3`, `lengthVec3`, `normalizeVec3` | |
| `Vector3.Distance(a, b)` | `lengthVec3(subtractVec3(a, b))` | |
| `Matrix.Identity()` | `createIdentityMat4()` | |
| `Matrix.Compose(scale, rotation, translation)` | `composeMat4(tx, ty, tz, qx, qy, qz, qw, sx, sy, sz)` | Same column-major element layout as Babylon.js `Matrix.m`. |
| `Matrix.Invert`, `a.multiply(b)` | `invertMat4`, `multiplyMat4` | Check argument order in `lite-api-reference`. |
| `Quaternion.RotationYawPitchRoll(y, x, z)`, `Quaternion.FromEulerAngles(x, y, z)`, `mesh.rotation` with 2+ axes | Yaw-pitch-roll helper in SKILL.md → `rotationQuaternion.set(...)` | Lite `rotation` and `eulerXYZToQuatTuple` use intrinsic XYZ order, not yaw-pitch-roll. |
| `Quaternion.FromLookDirectionRH(forward, up)` | `createQuatFromLookDirectionRH(forward, up)` | |

## Cameras

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `new ArcRotateCamera(name, alpha, beta, radius, target, scene)` | `createArcRotateCamera(alpha, beta, radius, { x, y, z })` | Same angle convention. |
| `new FreeCamera(name, position, scene)` + `setTarget(t)` | `createFreeCamera(position, target)` | Both are `Vec3`. |
| `new UniversalCamera(...)` | `createFreeCamera` + `attachFreeControl` | No Universal or Follow camera in the feature table. |
| `camera.attachControl(canvas, true)` | `attachControl(camera, canvas, scene)` (arc-rotate), `attachFreeControl(camera, canvas, scene)` (free) | Both return a detach function. Keyboard orbit: call `enableArcRotateKeyboardControls()` first. |
| `camera.fov`, `minZ`, `maxZ` | `fov`, `nearPlane`, `farPlane` | Vertical FOV in radians. |
| `camera.lowerRadiusLimit`, `upperRadiusLimit`, `lowerBetaLimit`, ... | `setCameraLimits(camera, { lowerRadiusLimit, ... })` | Clamps immediately; returns a disposer. |
| `camera.wheelPrecision`, `panningSensibility`, `inertia`, `panningInertia` | Same names | Arc-rotate. |
| `camera.angularSensibilityX` / `Y` (arc-rotate) | `angularSensibility` | One value for both axes. |
| `freeCamera.speed`, `angularSensibility`, `inertia` | `speed`, `angularSensitivity`, `inertia` | Note the spelling change. |
| `camera.mode = Camera.ORTHOGRAPHIC_CAMERA` + `orthoTop` ... | `enableOrthographicCamera(camera, { halfHeight })` | Returns live, mutable bounds. |
| `scene.createDefaultCamera(true, true, true)` | `attachControl(createDefaultCamera(scene), canvas, scene)` | Call after adding content so it frames it. |
| `Vector3.Project(...)` | `projectWorldToScreen(point, view, viewProjection, options)` | |

## Lights and shadows

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `new HemisphericLight(name, dir, scene)` | `createHemisphericLight([x, y, z], intensity)` | Colors: `diffuseColor`, `specularColor`, `groundColor`. |
| `new DirectionalLight(name, dir, scene)` | `createDirectionalLight([x, y, z], intensity)` | Colors: `diffuse`, `specular`. Set `position` for shadow fitting. |
| `new PointLight(name, pos, scene)` | `createPointLight([x, y, z], intensity)` | `range`. |
| `new SpotLight(name, pos, dir, angle, exponent, scene)` | `createSpotLight(pos, dir, angle, exponent, intensity)` | `angle` is the full cone angle in both engines. |
| `new RectAreaLight(...)` | `createRectAreaLight(position, width, height, intensity)` + `await enableRectAreaLights(scene)` | See `lite-lights-shadows`. |
| `light.intensity = v`, `light.diffuse = c` after registration | `setLightIntensity(light, v)`, `setLightDiffuseColor(light, c)` | Direct writes are fine before registration. |
| `light.includedOnlyMeshes.push(m)`, `excludedMeshes` | `light.includedOnlyMeshes = new Set([m])`, `excludedMeshes = new Set([...])` | Sets, not arrays. |
| `new ShadowGenerator(size, dirLight)` with PCF | `light.shadowGenerator = createPcfDirectionalShadowGenerator(engine, light, { mapSize })` | |
| `new ShadowGenerator(size, spotLight)` | `createPcfSpotlightShadowGenerator(engine, light, { mapSize })` | |
| `new CascadedShadowGenerator(size, light)` | `createCsmDirectionalShadowGenerator(engine, light, cfg)` | |
| `useBlurExponentialShadowMap = true` | `createEsmDirectionalShadowGenerator(engine, light, cfg)` | |
| `sg.addShadowCaster(m)`, `renderList.push(m)` | `setShadowTaskCasterMeshes(sg, [all casters])` | Pass the complete list each time. |
| `mesh.receiveShadows = true` | Same | |
| Rendering with shadows | `await registerSceneWithShadowSupport(scene)` | Instead of `registerScene`. |

## Meshes and hierarchy

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `MeshBuilder.CreateBox(name, { size, width, height, depth }, scene)` | `createBox(engine, { size, width, height, depth })` | No name argument. |
| `MeshBuilder.CreateSphere(name, { diameter, segments, diameterX/Y/Z }, scene)` | `createSphere(engine, { ... })` | |
| `MeshBuilder.CreateGround(name, { width, height, subdivisions }, scene)` | `createGround(engine, { ... })` | |
| `MeshBuilder.CreatePlane(name, { size, width, height }, scene)` | `createPlane(engine, { ... })` | Faces -Z, like Babylon.js. |
| `MeshBuilder.CreateCylinder(name, { height, diameter, diameterTop, diameterBottom, tessellation, subdivisions }, scene)` | `createCylinder(engine, { ... })` | |
| `MeshBuilder.CreateTorus(name, { diameter, thickness, tessellation }, scene)` | `createTorus(engine, { ... })` | |
| `CreateCapsule`, `CreateDisc`, `CreateTorusKnot`, `CreatePolyhedron`, `CreateLines`, `CreateLineSystem`, `CreateDashedLines`, `CreateTube`, `CreateRibbon`, `ExtrudeShape` | `createCapsule`, `createDisc`, `createTorusKnot`, `createPolyhedron`, `createLines`, `createLineSystem`, `createDashedLines`, `createTube`, `createRibbon`, `createExtrudeShape` | Check option names per shape. |
| `new Mesh(name, scene)` + `VertexData` + `applyToMesh(mesh)` | `createMeshFromData(engine, name, positions, normals, indices, uvs?)` | Normals are required; `indices` is a `Uint32Array`. Same winding convention as Babylon.js. |
| `VertexData.ComputeNormals(...)` | No Lite helper | Compute normals in your own code before `createMeshFromData`. |
| `mesh.updateVerticesData(kind, data)` | `updateMeshPositions`, `updateMeshNormals`, `updateMeshUvs`, `updateMeshColors`, `updateMeshGeometry` | |
| `new TransformNode(name, scene)` | `createTransformNode(name)` | Add the root; descendants come with it. |
| `child.parent = node` | Before adding: `node.children.push(child)` | Keeps the local transform. |
| `child.setParent(node)` | `setParent(child, node)` | Keeps the world transform. `null` detaches. |
| `mesh.rotation.set(x, y, z)` | Single axis: same. Several axes: yaw-pitch-roll helper. | |
| `mesh.rotationQuaternion = q` | `mesh.rotationQuaternion.set(x, y, z, w)` | Always present in Lite. |
| `mesh.isVisible = false`, `mesh.setEnabled(false)` | `setMeshVisible(mesh, false)` | Cascades to children. `visible` is read-only. |
| `mesh.isPickable = false` | `mesh.pickable = false` | |
| `mesh.alphaIndex` | `mesh.renderOrder` | Ordering within the opaque or transparent phase. |
| Negative scaling on procedural or Standard meshes | Also `await enableMirroredMeshes(scene)` before registration | glTF negative-scale nodes are handled at load. |
| `mesh.clone(name)` | `cloneTransformNode(mesh)` | Shares GPU geometry. |
| `mesh.createInstance(name)` | Thin instances | No `InstancedMesh` in Lite. |
| `mesh.thinInstanceSetBuffer("matrix", m, 16)` | `setThinInstances(mesh, m, m.length / 16)` | Same layout; pass the buffer unchanged. |
| `mesh.thinInstanceAdd(matrix)` | `addThinInstance(mesh, mat4)` | |
| `mesh.thinInstanceSetMatrixAt(i, m)` | `setThinInstanceMatrix(mesh, i, mat4)` | |
| `mesh.thinInstanceSetBuffer("color", c, 4)` | `setThinInstanceColors(mesh, c)` | |
| `mesh.dispose()` | `removeFromScene(scene, mesh)` | Permanent; re-adding throws. |
| `freezeWorldMatrix()`, `scene.freezeActiveMeshes()`, `material.freeze()` | Delete | Opaque draws are bundled automatically. |

## Materials and textures

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `new StandardMaterial(name, scene)` | `createStandardMaterial()` | |
| `diffuseColor`, `specularColor`, `emissiveColor`, `ambientColor` | Same names, tuples | |
| `specularPower`, `alpha`, `backFaceCulling`, `disableLighting` | Same names | |
| `diffuseTexture = new Texture(url, scene)` | `mat.diffuseTexture = await loadTexture2D(engine, url)` | |
| `bumpTexture`, `emissiveTexture`, `specularTexture`, `ambientTexture`, `lightmapTexture`, `opacityTexture` | `setStandardBumpTexture(mat, tex)`, `setStandardEmissiveTexture`, `setStandardSpecularTexture`, `setStandardAmbientTexture`, `setStandardLightmapTexture`, `setStandardOpacityTexture` | Direct assignment is a type error. |
| `reflectionTexture` (2D / cube) | `setStandardReflectionTexture` / `setStandardReflectionCubeTexture` with `loadCubeTexture` | |
| Vertex colors with Standard | `enableStandardVertexColors()` before registration | PBR uses vertex colors automatically. |
| `new PBRMaterial(name, scene)`, `PBRMetallicRoughnessMaterial` | `createPbrMaterial({ ... })` | |
| `albedoColor` / `baseColor` | `baseColorFactor: [r, g, b, a]` | |
| `albedoTexture` / `baseTexture` | `baseColorTexture` | Load with `{ srgb: true }`. |
| `metallic`, `roughness` | `metallicFactor`, `roughnessFactor` | |
| `metallicTexture` / `metallicRoughnessTexture` (glTF channel use) | `ormTexture` | R = occlusion, G = roughness, B = metallic. Linear. |
| `bumpTexture` / `normalTexture` | `normalTexture`, `normalTextureScale` | Linear. |
| `emissiveColor` | `setPbrEmissive(mat, [r, g, b])` | Not a constructor option. |
| `emissiveTexture` | `emissiveTexture` | |
| `alpha` + `transparencyMode = ALPHABLEND` | `alpha`, `alphaBlend: true` | |
| `transparencyMode = ALPHATEST`, `alphaCutOff` | `setPbrAlphaCutoff(mat, cutoff)` | |
| `backFaceCulling = false` | `doubleSided: true` | |
| `clearCoat`, `sheen`, `anisotropy`, `iridescence`, `subSurface` | `setPbrClearCoat`, `setPbrSheen`, `setPbrAnisotropy`, `setPbrIridescence`, `setPbrSubsurface`, `setPbrTransmission` | Before registration. See `lite-materials`. |
| `unlit = true` | `setPbrUnlit(mat)` | |
| `environmentIntensity`, `directIntensity` | Same names | |
| Changing material values each frame | Mutate, then `markMaterialUboDirty(mat)` | Texture or feature changes: `rebuildMaterial(scene, mat)`. |
| `GridMaterial` (`@babylonjs/materials`) | `createGridMaterial(options)` | |
| `ShaderMaterial` (GLSL) | `createShaderMaterial` (WGSL) | See `lite-wgsl-shaders`; GLSL→WGSL table in `lite-port-shadertoy`. |
| `MaterialPluginBase` | `MaterialPlugin` + `enableMaterialPlugins(scene)` | |
| `NodeMaterial.ParseFromSnippetAsync(id)` | `parseNodeMaterialFromSnippet(engine, id)` | |
| `new DynamicTexture(...)` | `createDynamicTexture(engine, w, h)` + `updateDynamicTexture` | |
| `RawTexture` | `createTexture2DFromPixels(engine, data, w, h)` | |
| `scene.environmentTexture = CubeTexture.CreateFromPrefilteredData(env)`, `createDefaultEnvironment()` | `await loadEnvironment(scene, envUrl, { brdfUrl, skyboxUrl?, skipGround? })` | `brdfUrl` (a BRDF LUT PNG you host) is required. |
| `new HDRCubeTexture(url, ...)` | `await loadHdrEnvironment(scene, url, options)` | |
| Six-face skybox (`CubeTexture` + skybox box) | `await loadSkybox(scene, baseUrl, ext, size)` | |

## Loading

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `import "@babylonjs/loaders/glTF"` | Delete | |
| `ImportMeshAsync(url, scene)`, `SceneLoader.ImportMeshAsync("", root, file, scene)`, `AppendAsync`, `LoadAssetContainerAsync` | `const c = await loadGltf(engine, url); addToScene(scene, c);` | Also accepts `ArrayBuffer`, `Blob`, `File`. |
| `result.meshes[0]` (`__root__`) | `c.entities[0]` | Don't overwrite its scaling; parent it under your own node. |
| `result.meshes` | `getContainerMeshes(c)` | |
| `result.animationGroups` | `c.animationGroups` | The first clip plays automatically. |
| `result.skeletons` | `enableBoneControl()` before loading, then `c.skeletons` | |
| `.babylon` files | `await loadBabylon(engine, url)` | |
| `DracoCompression.Configuration` | `setDracoBaseUrl(url)` | |

## Animation

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `group.play(loop)`, `group.start(loop)` | `group.loopAnimation = loop; playAnimation(group)` | |
| `group.pause()`, `stop()`, `goToFrame(f)` | `pauseAnimation(group)`, `stopAnimation(group)`, `goToFrame(group, f)` | |
| `speedRatio`, `isPlaying` | Same | |
| Blending weights, cross-fades | `createAnimationManager`, `addAnimationGroups`, `enableAnimationBlending`, `setAnimationWeight`, `crossFadeAnimationGroups` | Update the manager from `onBeforeRender`. See `lite-animation`. |
| `new Animation(...)` + `scene.beginAnimation` / `beginDirectAnimation` | `createPropertyAnimationClip` + `createPropertyAnimationGroup(manager, target, clip)` | |
| `morphTargetManager.getTarget(i).influence = w` | `setMorphTargetWeight(engine, mesh.morphTargets, i, w)` | |

## Interaction, effects and other systems

| Babylon.js | Babylon Lite | Notes |
|---|---|---|
| `scene.pick(x, y)`, `scene.onPointerObservable` | DOM pointer events + `createGpuPicker(scene)` + `await pickAsync(picker, x, y)` | CSS pixels relative to the canvas. |
| `scene.pickWithRay(ray)` | `pickWithRay(scene, ray)`, `pickWithRayPrecise` | |
| `scene.onKeyboardObservable` | DOM key events, or `createKeyboardInput(window)` + `isKeyboardKeyDown(input, code)` | |
| `GlowLayer` | `createGlowPostProcessTask` | See `lite-postprocess`. |
| `DefaultRenderingPipeline` (bloom, DOF, FXAA/TAA) | `createBloomPostProcessTask`, `createDepthOfFieldPostProcessTask`, `createTaaPostProcessTask`, `createSmaaPostProcessTask` | |
| `SSAO2RenderingPipeline` | `createSceneSsaoPipeline` + `attachSceneSsaoPipeline` | |
| `HavokPlugin`, `PhysicsAggregate` | `createHavokWorld(scene, havok)` and the Lite physics functions | See `lite-physics`. |
| `RecastJSPlugin` | `createNavigationPluginAsync` | See `lite-navigation`. |
| `ParticleSystem`, Node Particle Editor sets | Lite particle module (`startParticleSystem`, `buildNodeParticleSet`) | Check `lite-api-reference` (particle). |
| `@babylonjs/gui` | No Lite API in the 1.43.0 feature table | HTML/CSS overlay, or stay on Babylon.js. |
