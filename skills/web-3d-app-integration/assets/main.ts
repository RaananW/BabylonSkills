import {
    addToScene,
    attachControl,
    createArcRotateCamera,
    createEngine,
    createHemisphericLight,
    createPbrMaterial,
    createSceneContext,
    createTorusKnot,
    disposeEngine,
    disposeScene,
    enableDeviceLostSceneRecovery,
    onBeforeRender,
    registerScene,
    resizeEngine,
    startEngine,
    stopEngine,
} from "@babylonjs/lite";

export interface AppViewport {
    setColor(rgba: [number, number, number, number]): void;
    dispose(): void;
}

export function mountViewport(
    canvas: HTMLCanvasElement,
    callbacks: { onReady?: () => void; onError?: (msg: string) => void } = {},
): AppViewport {
    let disposed = false;
    let cleanup: (() => void) | null = null;
    let applyColor: ((rgba: [number, number, number, number]) => void) | null = null;

    if (!("gpu" in navigator)) {
        callbacks.onError?.("WebGPU is unavailable in this browser.");
        return { setColor() {}, dispose() {} };
    }

    void (async () => {
        const engine = await createEngine(canvas, {
            maxDevicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        });
        if (disposed) {
            disposeEngine(engine);
            return;
        }

        const recovery = enableDeviceLostSceneRecovery(engine);
        const scene = createSceneContext(engine);
        scene.clearColor = { r: 0.08, g: 0.09, b: 0.13, a: 1 };

        const camera = createArcRotateCamera(-Math.PI / 2, Math.PI / 2.6, 5.5, { x: 0, y: 0, z: 0 });
        addToScene(scene, camera);
        const detachControl = attachControl(camera, canvas, scene);

        addToScene(scene, createHemisphericLight([0.2, 1, 0.3], 1.2));

        const material = createPbrMaterial({
            baseColorFactor: [0.22, 0.62, 0.96, 1],
            metallicFactor: 0.25,
            roughnessFactor: 0.3,
        });
        const knot = createTorusKnot(engine, { radius: 1.1, tube: 0.34, radialSegments: 48, tubularSegments: 96 });
        knot.material = material;
        addToScene(scene, knot);

        onBeforeRender(scene, (deltaMs) => {
            knot.rotation.y += deltaMs * 0.0005;
        });

        await registerScene(scene);
        if (disposed) {
            detachControl();
            recovery.disable();
            disposeScene(scene);
            disposeEngine(engine);
            return;
        }

        const observer = new ResizeObserver(() => resizeEngine(engine));
        observer.observe(canvas);

        const onVisibility = (): void => {
            if (document.hidden) stopEngine(engine);
            else void startEngine(engine);
        };
        document.addEventListener("visibilitychange", onVisibility);

        applyColor = (rgba) => {
            material.baseColorFactor = rgba;
        };
        cleanup = () => {
            document.removeEventListener("visibilitychange", onVisibility);
            observer.disconnect();
            detachControl();
            recovery.disable();
            stopEngine(engine);
            disposeScene(scene);
            disposeEngine(engine);
        };

        if (!document.hidden) await startEngine(engine);
        callbacks.onReady?.();
    })().catch(async (error) => {
        if (disposed) return;
        const { decodeError } = await import("@babylonjs/lite");
        callbacks.onError?.(decodeError(error));
    });

    return {
        setColor(rgba) {
            applyColor?.(rgba);
        },
        dispose() {
            disposed = true;
            cleanup?.();
            cleanup = null;
        },
    };
}

function main(): void {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const loading = document.getElementById("loading") as HTMLDivElement;

    const mount = (): AppViewport => {
        loading.classList.remove("hidden");
        loading.textContent = "Loading 3D scene…";
        return mountViewport(canvas, {
            onReady: () => loading.classList.add("hidden"),
            onError: (message) => {
                loading.classList.remove("hidden");
                loading.textContent = message;
            },
        });
    };

    let viewport = mount();
    document.getElementById("swatchBlue")?.addEventListener("click", () => viewport.setColor([0.22, 0.62, 0.96, 1]));
    document.getElementById("swatchAmber")?.addEventListener("click", () => viewport.setColor([0.96, 0.62, 0.18, 1]));
    document.getElementById("remount")?.addEventListener("click", () => {
        viewport.dispose();
        viewport = mount();
    });
}

main();
