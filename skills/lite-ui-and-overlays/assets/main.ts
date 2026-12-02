import {
    addBillboardSprite,
    addBillboardSystemToScene,
    addSprite2D,
    addToScene,
    attachControl,
    attachPositionGizmoToNode,
    createArcRotateCamera,
    createBox,
    createEngine,
    createFacingBillboardSystem,
    createGpuPicker,
    createHemisphericLight,
    createPositionGizmo,
    createSceneContext,
    createSceneHtmlTwin,
    createSprite2DLayer,
    createSpriteAtlasFromFrames,
    createSpriteRenderer,
    createStandardMaterial,
    createUtilityLayer,
    disposePositionGizmo,
    disposeSpriteRenderer,
    isGizmoDragging,
    isGizmoInteracting,
    isGizmoPickPending,
    onBeforeRender,
    onSceneDispose,
    pickAsync,
    registerScene,
    registerSpriteRenderer,
    registerUtilityLayer,
    setAccessibilityTag,
    startEngine,
    updateBillboardSprite,
    updateSprite2D,
    type Mesh,
    type PositionGizmo,
    type SpriteAtlasFrameSource,
} from "@babylonjs/lite";

/** Rasterize a text label with the 2D canvas API so it can be packed into a sprite atlas. */
function labelFrame(text: string): SpriteAtlasFrameSource {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.font = "bold 32px system-ui, sans-serif";
    const width = Math.ceil(ctx.measureText(text).width) + 24;
    const height = 48;
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = "rgba(20, 24, 32, 0.85)";
    ctx.fillRect(0, 0, width, height);
    ctx.font = "bold 32px system-ui, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 12, height / 2);
    const pixels = new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer);
    return { pixels, width, height, name: text };
}

/** A solid white square; HUD sprites tint it with their color. */
function whiteFrame(size: number): SpriteAtlasFrameSource {
    return { pixels: new Uint8Array(size * size * 4).fill(255), width: size, height: size };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = await createEngine(canvas);
    const scene = createSceneContext(engine);
    scene.clearColor = { r: 0.08, g: 0.09, b: 0.12, a: 1 };

    const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 3, 9, { x: 0, y: 0.5, z: 0 });
    addToScene(scene, camera);
    // Let gizmo drags win over camera orbiting.
    attachControl(camera, canvas, scene, {
        shouldHandlePointerDown: () => !isGizmoInteracting(canvas),
        isExternalDragActive: () => isGizmoDragging(canvas),
        isExternalPickPending: () => isGizmoPickPending(canvas),
    });
    addToScene(scene, createHemisphericLight([0, 1, 0], 1));

    const names = ["Red crate", "Green crate", "Blue crate"];
    const colors: [number, number, number][] = [
        [0.85, 0.25, 0.2],
        [0.25, 0.75, 0.35],
        [0.25, 0.45, 0.9],
    ];
    const boxes: Mesh[] = names.map((name, i) => {
        const box = createBox(engine, { size: 1 });
        box.name = name;
        box.position.set((i - 1) * 2.2, 0.5, 0);
        const material = createStandardMaterial();
        material.diffuseColor = colors[i]!;
        box.material = material;
        // Screen readers get these through the HTML twin.
        setAccessibilityTag(box, { name, description: "A movable crate", role: "img" });
        addToScene(scene, box);
        return box;
    });

    // World-space labels: camera-facing billboards whose atlas frames are canvas-rendered text.
    const labelFrames = names.map(labelFrame);
    const labelAtlas = createSpriteAtlasFromFrames(engine, labelFrames, { sampling: "linear" });
    const labels = createFacingBillboardSystem(labelAtlas, { capacity: names.length });
    const labelHandles = boxes.map((box, i) => {
        const aspect = labelFrames[i]!.width / labelFrames[i]!.height;
        return addBillboardSprite(labels, { position: [box.position.x, 1.5, box.position.z], sizeWorld: [0.5 * aspect, 0.5], frame: i });
    });
    addBillboardSystemToScene(scene, labels);

    // Hidden HTML mirror of the scene for assistive technology.
    createSceneHtmlTwin(scene, { label: "Crate workshop" });

    await registerScene(scene);

    // Gizmos render in a utility layer: an overlay scene that shares the camera and draws on top.
    const { rt, rst } = scene.defaultRenderTask!.config;
    const utility = createUtilityLayer(scene, { rt, rst });
    await registerUtilityLayer(utility);
    let gizmo: PositionGizmo | null = null; // created on the first selection

    // HUD: a pure-2D sprite layer drawn after the scene. Positions are canvas backing-store pixels.
    const hudAtlas = createSpriteAtlasFromFrames(engine, [whiteFrame(8)]);
    const hud = createSprite2DLayer(hudAtlas, { capacity: 4, pivot: [0, 0] });
    const barBack = addSprite2D(hud, { positionPx: [16, 16], sizePx: [200, 14], color: [0, 0, 0, 0.6] });
    const bar = addSprite2D(hud, { positionPx: [18, 18], sizePx: [196, 10], color: [0.3, 0.9, 0.5, 1] });
    const hudRenderer = createSpriteRenderer(engine, { layers: [hud], clear: false });
    registerSpriteRenderer(hudRenderer); // registered after the scene, so it draws on top
    onSceneDispose(scene, () => disposeSpriteRenderer(hudRenderer));

    // App UI belongs in HTML: an accessible status panel over the canvas.
    const panel = document.createElement("div");
    panel.setAttribute("role", "status");
    panel.setAttribute("aria-live", "polite");
    panel.style.cssText = "position:absolute;right:16px;top:16px;padding:8px 12px;border-radius:6px;background:rgba(0,0,0,.6);color:#fff;font:14px system-ui";
    panel.textContent = "Click a crate to move it";
    document.body.append(panel);

    let t = 0;
    onBeforeRender(scene, (deltaMs) => {
        t += deltaMs / 1000;
        const scale = canvas.width / Math.max(1, canvas.clientWidth);
        updateSprite2D(barBack, { positionPx: [16 * scale, 16 * scale], sizePx: [200 * scale, 14 * scale] });
        updateSprite2D(bar, { positionPx: [18 * scale, 18 * scale], sizePx: [196 * scale * (0.5 + 0.5 * Math.sin(t)), 10 * scale] });
        // Keep each label above its crate, including after gizmo drags.
        boxes.forEach((box, i) => {
            updateBillboardSprite(labelHandles[i]!, { position: [box.position.x, box.position.y + 1, box.position.z] });
        });
    });

    const picker = createGpuPicker(scene);
    canvas.addEventListener("pointerdown", async (event) => {
        if (isGizmoInteracting(canvas)) return;
        const info = await pickAsync(picker, event.offsetX, event.offsetY);
        if (isGizmoInteracting(canvas) || isGizmoDragging(canvas)) return; // the press landed on a handle
        const picked = info.hit ? boxes.find((b) => b === info.pickedMesh) : undefined;
        if (!picked) {
            // A detached gizmo would stay visible, so dispose it on deselection.
            if (gizmo) disposePositionGizmo(gizmo, utility);
            gizmo = null;
            panel.textContent = "Click a crate to move it";
            return;
        }
        gizmo ??= createPositionGizmo(engine, utility);
        attachPositionGizmoToNode(gizmo, picked);
        panel.textContent = `Selected: ${picked.name}`;
    });

    await startEngine(engine);
}

main().catch(console.error);
