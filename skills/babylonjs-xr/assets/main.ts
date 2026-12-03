import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { Scene } from "@babylonjs/core/scene";
import { WebXRDefaultExperience } from "@babylonjs/core/XR/webXRDefaultExperience";
import { WebXRSessionManager } from "@babylonjs/core/XR/webXRSessionManager";
import { WebXRState } from "@babylonjs/core/XR/webXRTypes";

/** Starts a normal WebGL2 scene with optional VR and returns its cleanup function. */
export async function startApp(canvas: HTMLCanvasElement, button: HTMLButtonElement): Promise<() => void> {
    const engine = new Engine(canvas, true, { adaptToDeviceRatio: true });
    const scene = new Scene(engine);

    const camera = new ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 3, 7, new Vector3(0, 1, 0), scene);
    camera.attachControl(canvas, true);
    new HemisphericLight("light", new Vector3(0, 1, 0), scene).intensity = 1.1;

    const ground = CreateGround("floor", { width: 8, height: 8 }, scene);
    const floorMaterial = new StandardMaterial("floorMaterial", scene);
    floorMaterial.diffuseColor = new Color3(0.18, 0.22, 0.28);
    ground.material = floorMaterial;

    for (let index = 0; index < 5; index++) {
        const box = CreateBox(`box-${index}`, { size: 0.7 }, scene);
        box.position.set((index - 2) * 1.2, 0.35, 1.5 + (index % 2));
        const material = new StandardMaterial(`boxMaterial-${index}`, scene);
        material.diffuseColor = Color3.FromHSV(index * 72, 0.65, 0.9);
        box.material = material;
    }

    engine.runRenderLoop(() => scene.render());
    const resizeObserver = new ResizeObserver(() => engine.resize());
    resizeObserver.observe(canvas);

    let xr: WebXRDefaultExperience | undefined;
    const vrSupported = await WebXRSessionManager.IsSessionSupportedAsync("immersive-vr");
    if (!vrSupported) {
        button.textContent = "VR unavailable";
    } else {
        xr = await WebXRDefaultExperience.CreateAsync(scene, {
            disableDefaultUI: true,
            disableHandTracking: true,
            floorMeshes: [ground],
            inputOptions: { doNotLoadControllerMeshes: true },
        });
        if (!xr.baseExperience) {
            button.textContent = "VR initialization failed";
        } else {
            button.disabled = false;
            button.textContent = "Enter VR";
            xr.teleportation.rotationAngle = Math.PI / 4;
            xr.baseExperience.onStateChangedObservable.add((state) => {
                button.disabled = state === WebXRState.ENTERING_XR || state === WebXRState.EXITING_XR;
                button.textContent = state === WebXRState.IN_XR ? "Exit VR" : "Enter VR";
            });
        }
    }

    const onButtonClick = (): void => {
        if (!xr?.baseExperience) return;
        if (xr.baseExperience.state === WebXRState.IN_XR) {
            void xr.baseExperience.exitXRAsync();
        } else if (xr.baseExperience.state === WebXRState.NOT_IN_XR) {
            void xr.baseExperience.enterXRAsync("immersive-vr", "local-floor", xr.renderTarget).catch((error: unknown) => {
                console.error(error);
                button.disabled = false;
                button.textContent = "Enter VR";
            });
        }
    };
    button.addEventListener("click", onButtonClick);

    return () => {
        button.removeEventListener("click", onButtonClick);
        resizeObserver.disconnect();
        xr?.dispose();
        engine.dispose();
    };
}

async function main(): Promise<void> {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const button = document.getElementById("enterVr") as HTMLButtonElement;
    await startApp(canvas, button);
}

main().catch((error: unknown) => {
    console.error(error);
});

