# three.js → Babylon Lite API mapping

Verified against `@babylonjs/lite` 1.43.0. "RH build" means the bundle uses the `babylon-lite-rh`
resolve condition (see SKILL.md section 2). Add every Lite object with `addToScene` before
`registerScene`. Check exact option names in `lite-api-reference`.

## Renderer, scene and loop

| three.js | Babylon Lite | Notes |
|---|---|---|
| `new WebGLRenderer({ canvas, antialias })` / `WebGPURenderer` | `await createEngine(canvas, { msaaSamples: 4 })` | 4x MSAA is the default; `msaaSamples: 1` disables it. |
| `document.body.appendChild(renderer.domElement)` | A `<canvas>` sized with CSS, passed to `createEngine` | A 0×0 canvas renders nothing. |
| `renderer.setSize`, `setPixelRatio`, resize listener + `camera.aspect` / `updateProjectionMatrix()` | Delete | Lite matches the canvas to CSS size × DPR every frame and derives the aspect ratio. Cap DPR with `maxDevicePixelRatio`. |
| `new WebGLRenderer({ alpha: true })` + transparent clear | `createEngine(canvas, { alphaMode: "premultiplied" })` + `scene.clearColor.a = 0` | |
| `new Scene()` | `createSceneContext(engine)` | |
| `scene.background = new Color(hex)` | `scene.clearColor = { r, g, b, a: 1 }` with `hex / 255` channels | Display values, not linear. |
| `scene.environment` / `RGBELoader` + PMREM | `await loadHdrEnvironment(scene, url)` or `await loadEnvironment(scene, envUrl, { brdfUrl })` | See `lite-asset-loading`. |
| `scene.fog = new Fog(color, near, far)` | `setFog(scene, { mode: 3, start: near, end: far, density: 0, color })` | Before registration. Color in display values. |
| `scene.fog = new FogExp2(color, density)` | `setFog(scene, { mode: 2, density, start: 0, end: 0, color })` | Same `exp(-(density·d)²)` curve. |
| `renderer.toneMapping = ACESFilmicToneMapping`, `toneMappingExposure` | `scene.imageProcessing.toneMappingEnabled = true`, `.toneMapping = AcesToneMapping`, `.exposure` | Before registration; afterwards `setSceneImageProcessing`. Applies to PBR materials. |
| `renderer.setAnimationLoop(fn)`, `requestAnimationFrame` + `renderer.render(scene, camera)` | `onBeforeRender(scene, (deltaMs) => ...)` + `await startEngine(engine)` | |
| `clock.getDelta()`, `clock.getElapsedTime()` | `deltaMs / 1000`; accumulate it for elapsed time | |
| `renderer.setAnimationLoop(null)`, `renderer.dispose()` | `stopEngine(engine)`, `disposeScene(scene)`, `disposeEngine(engine)` | |
| `renderer.info.render.calls` | `engine.drawCallCount` | |

## Objects and transforms

| three.js | Babylon Lite | Notes |
|---|---|---|
| `scene.add(object)` | `addToScene(scene, object)` | Adding a root adds its children. |
| `scene.remove(object)` + `geometry.dispose()` | `removeFromScene(scene, mesh)` | Releases GPU resources; the mesh can't be re-added. |
| `new Group()`, `new Object3D()` | `createTransformNode(name)` | |
| `parent.add(child)` | Before adding: `parent.children.push(child)`. After: `setParent(child, parent)` | `setParent` keeps the world transform (like `attach`). |
| `object.position.set(x, y, z)`, `scale.set(...)` | Same calls on `position`, `scaling` | Assigning a new vector is not allowed. |
| `object.rotation.set(x, y, z)` (order `"XYZ"`) | `node.rotation.set(x, y, z)` | Same order. Other Euler orders: build a quaternion. LH build: `(-x, -y, z)`. |
| `object.quaternion.set(x, y, z, w)` | `node.rotationQuaternion.set(x, y, z, w)` | LH build: `(-x, -y, z, w)`. |
| `object.visible = false` | `setMeshVisible(node, false)` | Cascades to children. |
| `object.lookAt(v)` | Cameras: pass the target to the factory, or write `camera.target.x`, `.y` and `.z`. Other nodes: compute the quaternion and call `rotationQuaternion.set(...)` | three.js turns a non-camera object's +Z toward the target. |
| `object.clone()` | `cloneTransformNode(node)` | Shares geometry. |
| `object.traverse(fn)` | Walk `node.children` recursively | |
| `scene.getObjectByName(name)` | `scene.meshes.find((m) => m.name === name)` | Or search a container: `getContainerMeshes(container)`. |
| `object.renderOrder` | `mesh.renderOrder` | Within the opaque or transparent phase. |
| `object.layers`, `raycaster.layers` | `mesh.pickable = false` for picking; `setMeshVisible` for rendering | |

## Cameras and controls

| three.js | Babylon Lite | Notes |
|---|---|---|
| `new PerspectiveCamera(fovDeg, aspect, near, far)` | `createFreeCamera(position, target)` or `createArcRotateCamera(...)`; set `fov = fovDeg * Math.PI / 180`, `nearPlane`, `farPlane` | Vertical FOV in both. Aspect is automatic. Lite uses `nearPlane`/`farPlane`, not Babylon.js `minZ`/`maxZ`. |
| `camera.position.set` + `camera.lookAt(t)` | `createFreeCamera({ x, y, z }, { x, y, z })` | `Vec3` objects. |
| `new OrthographicCamera(l, r, t, b, near, far)` | `enableOrthographicCamera(camera, { halfHeight: (t - b) / 2 })` | Left/right follow the aspect when omitted. |
| `new OrbitControls(camera, canvas)` + `controls.target` | `createArcRotateCamera(alpha, beta, radius, target)` + `attachControl(camera, canvas, scene)` | Convert position with `alpha = atan2(dz, dx)`, `beta = acos(dy / radius)`. |
| `controls.minDistance`, `maxDistance`, `minPolarAngle`, `maxPolarAngle` | `setCameraLimits(camera, { lowerRadiusLimit, upperRadiusLimit, lowerBetaLimit, upperBetaLimit })` | Beta is the polar angle from +Y. |
| `controls.enableDamping`, `dampingFactor` | `camera.inertia` (0.9 default) | |
| `controls.update()` | Delete | |
| `PointerLockControls`, `FlyControls`, `FirstPersonControls` | `createFreeCamera` + `attachFreeControl` or `attachConfigurableFreeControl` | |
| `vector.project(camera)` for HTML labels | `projectWorldToScreen(...)` | Returns CSS pixels and clip flags. |

## Lights and shadows

| three.js | Babylon Lite | Notes |
|---|---|---|
| `new AmbientLight(color, i)` | `createHemisphericLight([0, 1, 0], i)` with `diffuseColor` and `groundColor` both set to the color and `specularColor = [0, 0, 0]` | |
| `new HemisphereLight(sky, ground, i)` | `createHemisphericLight([0, 1, 0], i)`, `diffuseColor = sky`, `groundColor = ground` | Linear colors. |
| `new DirectionalLight(color, i)` + `position` (+ `target`) | `createDirectionalLight([tx - px, ty - py, tz - pz], i)`, `light.diffuse = color`, `light.position.set(px, py, pz)` | Direction is where light travels. |
| `new PointLight(color, i, distance)` | `createPointLight([x, y, z], i)`, `light.range = distance` | `distance: 0` (infinite) → leave `range` at its default. |
| `new SpotLight(color, i, distance, angle, penumbra)` | `createSpotLight(position, direction, 2 * angle, exponent, i)` | Lite angle is the full cone; tune `exponent` for penumbra. |
| `new RectAreaLight(color, i, w, h)` | `createRectAreaLight(position, w, h, i)` + `await enableRectAreaLights(scene)` | Emits along local -Z. |
| Light intensity values | Retune | Units differ; start near 1. |
| `renderer.shadowMap.enabled`, `light.castShadow` | `light.shadowGenerator = createPcfDirectionalShadowGenerator(engine, light)` (or `createPcfSpotlightShadowGenerator`, `createCsmDirectionalShadowGenerator`) | Register with `registerSceneWithShadowSupport`. |
| `mesh.castShadow = true` | `setShadowTaskCasterMeshes(generator, [all casters])` | |
| `mesh.receiveShadow = true` | `mesh.receiveShadows = true` | |
| `light.shadow.mapSize`, `bias` | `{ mapSize, bias }` generator options | |
| Point-light shadows | Check the `choose-babylon-engine` feature table | |

## Geometry

| three.js | Babylon Lite | Notes |
|---|---|---|
| `BoxGeometry(w, h, d)` | `createBox(engine, { width: w, height: h, depth: d })` | |
| `SphereGeometry(r, wSeg)` | `createSphere(engine, { diameter: 2 * r, segments })` | |
| `PlaneGeometry(w, h)` | `createPlane(engine, { width: w, height: h })` + `rotation.y = Math.PI` | Lite's plane faces -Z. For a floor rotated `-PI/2` on X, use `createGround(engine, { width, height })`. |
| `CylinderGeometry(rTop, rBottom, h, radial)` | `createCylinder(engine, { diameterTop: 2 * rTop, diameterBottom: 2 * rBottom, height: h, tessellation: radial })` | |
| `ConeGeometry(r, h, radial)` | `createCylinder(engine, { diameterTop: 0, diameterBottom: 2 * r, height: h, tessellation: radial })` | |
| `TorusGeometry(R, t, radial, tubular)` | `createTorus(engine, { diameter: 2 * R, thickness: 2 * t, tessellation })` + `rotation.x = Math.PI / 2` | Lite's torus lies in XZ. |
| `TorusKnotGeometry(r, t, tubular, radial, p, q)` | `createTorusKnot(engine, { radius: r, tube: t, tubularSegments, radialSegments, p, q })` | Same formula. |
| `CapsuleGeometry`, `CircleGeometry`, `TubeGeometry`, `ExtrudeGeometry` | `createCapsule`, `createDisc`, `createTube`, `createExtrudeShape` | Options differ; check `lite-api-reference`. |
| `BufferGeometry` with `position`, `normal`, `uv`, `index` | `createMeshFromData(engine, name, positions, normals, Uint32Array, uvs)` | RH build: reverse each triangle. LH build: negate z of positions and normals, keep order. |
| `geometry.computeVertexNormals()` | No Lite helper | Compute normals yourself. |
| `attribute.needsUpdate = true` after edits | `updateMeshPositions`, `updateMeshNormals`, `updateMeshUvs`, `updateMeshColors` | |
| `vertexColors: true` + `color` attribute (3 floats) | `colors` argument of `createMeshFromData` with 4 floats per vertex | PBR uses them automatically; Standard needs `enableStandardVertexColors()`. |
| `LineSegments`, `Line` | `createLineSystem`, `createLines` | |

## Materials and textures

| three.js | Babylon Lite | Notes |
|---|---|---|
| `MeshStandardMaterial` | `createPbrMaterial({ ... })` | |
| `color` | `baseColorFactor: [r, g, b, a]` (linear) | |
| `metalness`, `roughness` | `metallicFactor`, `roughnessFactor` | |
| `map` | `baseColorTexture` (`loadTexture2D(engine, url, { srgb: true })`) | |
| `normalMap`, `normalScale` | `normalTexture`, `normalTextureScale` | Linear texture. |
| `aoMap` + `roughnessMap` + `metalnessMap` (packed glTF ORM) | `ormTexture` | R = AO, G = roughness, B = metalness. |
| `emissive`, `emissiveIntensity`, `emissiveMap` | `setPbrEmissive(mat, [r * i, g * i, b * i])`, `emissiveTexture` | |
| `transparent: true`, `opacity` | `alphaBlend: true`, `alpha` | |
| `alphaTest` | `setPbrAlphaCutoff(mat, alphaTest)` | |
| `side: DoubleSide` | `doubleSided: true` | |
| `envMapIntensity` | `environmentIntensity` | |
| `MeshPhysicalMaterial` `clearcoat`, `sheen`, `iridescence`, `transmission`, `ior`, `thickness` | `setPbrClearCoat`, `setPbrSheen`, `setPbrIridescence`, `setPbrSubsurface` then `setPbrTransmission` | See `lite-materials`. |
| `MeshBasicMaterial` | `createPbrMaterial({ baseColorFactor })` + `setPbrUnlit(mat)` | |
| `MeshLambertMaterial`, `MeshPhongMaterial` | `createStandardMaterial()`: `diffuseColor`, `specularColor`, `specularPower`, `emissiveColor` | Display-value colors (`hex / 255`). |
| `material.needsUpdate` / changing values at runtime | `markMaterialUboDirty(mat)`; texture or feature changes: `await rebuildMaterial(scene, mat)` | |
| `TextureLoader.loadAsync(url)` | `await loadTexture2D(engine, url, { srgb })` | Flips Y by default, like `flipY`. |
| `texture.repeat`, `offset`, `rotation` | `enableMaterialUvTransform(mat)` + `setTextureTransform(tex, { uScale, vScale, uOffset, vOffset, uAng })` | |
| `texture.wrapS = RepeatWrapping`, `magFilter` | `loadTexture2D` options `addressModeU`, `addressModeV`, `magFilter`, `minFilter` | Repeat and linear are the defaults. |
| `DataTexture` | `createTexture2DFromPixels(engine, data, w, h)` | |
| `CanvasTexture` | `createDynamicTexture(engine, w, h)` + `updateDynamicTexture(engine, tex, canvas)` | |
| `ShaderMaterial`, `RawShaderMaterial` | `createShaderMaterial` (WGSL) | Example in SKILL.md section 6. |
| `material.onBeforeCompile` | `MaterialPlugin` + `enableMaterialPlugins(scene)` | See `lite-wgsl-shaders`. |

## Loading, instancing, animation, interaction

| three.js | Babylon Lite | Notes |
|---|---|---|
| `new GLTFLoader().loadAsync(url)` | `const c = await loadGltf(engine, url); addToScene(scene, c);` | Also `ArrayBuffer`, `Blob`, `File`. |
| `gltf.scene` | `c.entities[0]` | Wrap it in your own transform node to move or scale it. |
| `gltf.animations` | `c.animationGroups` | |
| `DRACOLoader.setDecoderPath(path)` | `setDracoBaseUrl(path)` | Before loading. |
| `MeshoptDecoder` | `setMeshoptBaseUrl(url)` | |
| `KTX2Loader.setTranscoderPath(path)` | `setKtx2DecoderUrl(url)` | |
| `OBJLoader`, `FBXLoader`, `STLLoader` | Check the `choose-babylon-engine` feature table | Convert assets to glTF if no loader exists. |
| `new InstancedMesh(geo, mat, n)` | One mesh + `setThinInstances(mesh, matrices, n)` | |
| `instancedMesh.setMatrixAt(i, m)` + `instanceMatrix.needsUpdate` | `setThinInstanceMatrix(mesh, i, mat4)` | `Matrix4.elements` has the same layout. |
| `instancedMesh.setColorAt(i, c)` | `setThinInstanceColors(mesh, rgba)` once, then `setThinInstanceColor(mesh, i, r, g, b, a)` | |
| `instancedMesh.count = k` | `setThinInstanceCount(mesh, k)` | See `lite-performance`. |
| `new AnimationMixer(root)` + `mixer.update(dt)` | Delete | Loaded groups advance with the scene. |
| `mixer.clipAction(clip).play()` | `playAnimation(group)` | The first clip already plays after `addToScene`. |
| `action.stop()`, `action.paused = true` | `stopAnimation(group)`, `pauseAnimation(group)` | |
| `action.setLoop(LoopOnce)`, `timeScale` | `group.loopAnimation = false`, `group.speedRatio` | |
| `action.crossFadeTo(other, seconds)` | `crossFadeAnimationGroups(manager, from, to, { durationMs })` | Requires a manager with `addAnimationGroups` and `enableAnimationBlending`, updated in `onBeforeRender`. |
| `mesh.morphTargetInfluences[i] = w` | `setMorphTargetWeight(engine, mesh.morphTargets, i, w)` | |
| `new Raycaster()` + `setFromCamera` + `intersectObjects` | `createGpuPicker(scene)` + `await pickAsync(picker, x, y)` | CSS pixels relative to the canvas. |
| `EffectComposer` + `UnrealBloomPass` | `createBloomPostProcessTask` | See `lite-postprocess`. |
| `CSS2DRenderer`, `CSS3DRenderer` | HTML elements positioned with `projectWorldToScreen` | |
| `TransformControls` | Lite gizmos (check `lite-api-reference`, gizmo) | |
