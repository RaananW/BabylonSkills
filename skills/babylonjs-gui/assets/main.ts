import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import "@babylonjs/core/Culling/ray"; // picking, needed for clicks on mesh-attached GUI
import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial"; // also used by CreateForMesh
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Scene } from "@babylonjs/core/scene";
import { AdvancedDynamicTexture } from "@babylonjs/gui/2D/advancedDynamicTexture";
import { Button } from "@babylonjs/gui/2D/controls/button";
import { Control } from "@babylonjs/gui/2D/controls/control";
import { Rectangle } from "@babylonjs/gui/2D/controls/rectangle";
import { Slider } from "@babylonjs/gui/2D/controls/sliders/slider";
import { StackPanel } from "@babylonjs/gui/2D/controls/stackPanel";
import { TextBlock } from "@babylonjs/gui/2D/controls/textBlock";

/** Builds a scene with a fullscreen HUD, a label that follows a mesh and a panel textured onto a plane. */
export function createGuiScene(engine: Engine, canvas: HTMLCanvasElement): Scene {
    const scene = new Scene(engine);
    const camera = new ArcRotateCamera("camera", -Math.PI / 2, Math.PI / 2.6, 7, new Vector3(0, 0.75, 0), scene);
    camera.attachControl(canvas, true);
    new HemisphericLight("light", new Vector3(0, 1, 0), scene);

    const crate = CreateBox("crate", { size: 1 }, scene);
    crate.position.x = -1.25;
    const crateMaterial = new StandardMaterial("crateMaterial", scene);
    crateMaterial.diffuseColor = new Color3(0.8, 0.45, 0.15);
    crate.material = crateMaterial;

    // 1. Fullscreen HUD: one texture over the whole canvas.
    const hud = AdvancedDynamicTexture.CreateFullscreenUI("hud", true, scene);

    const panel = new StackPanel("controls");
    panel.width = "240px";
    panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    panel.paddingLeft = "12px";
    panel.paddingTop = "12px";
    hud.addControl(panel);

    const speedLabel = new TextBlock("speedLabel", "Spin speed: 1.0");
    speedLabel.height = "30px";
    speedLabel.color = "white";
    speedLabel.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.addControl(speedLabel);

    let speed = 1;
    const slider = new Slider("speed");
    slider.minimum = 0;
    slider.maximum = 5;
    slider.value = speed;
    slider.height = "20px";
    slider.color = "#4fc3f7";
    slider.background = "#333";
    slider.onValueChangedObservable.add((value) => {
        speed = value;
        speedLabel.text = `Spin speed: ${value.toFixed(1)}`;
    });
    panel.addControl(slider);

    let paused = false;
    const pause = Button.CreateSimpleButton("pause", "Pause");
    pause.height = "40px";
    pause.paddingTop = "8px";
    pause.color = "white";
    pause.background = "#1565c0";
    pause.onPointerUpObservable.add(() => {
        paused = !paused;
        if (pause.textBlock) pause.textBlock.text = paused ? "Resume" : "Pause";
    });
    panel.addControl(pause);

    // 2. A label that tracks a mesh. Add it to the texture root before linking.
    const tag = new Rectangle("crateTag");
    tag.width = "90px";
    tag.height = "30px";
    tag.cornerRadius = 6;
    tag.thickness = 1;
    tag.background = "rgba(0, 0, 0, 0.6)";
    hud.addControl(tag);
    tag.linkWithMesh(crate);
    tag.linkOffsetY = -70;
    const tagText = new TextBlock("crateTagText", "Crate");
    tagText.color = "white";
    tag.addControl(tagText);

    // 3. GUI rendered into a texture on a plane; clicks are picked on the mesh.
    const screen = CreatePlane("screen", { width: 2, height: 1 }, scene);
    screen.position = new Vector3(1.25, 0.75, 0);
    const screenUi = AdvancedDynamicTexture.CreateForMesh(screen, 1024, 512);
    const screenButton = Button.CreateSimpleButton("recolor", "Recolor crate");
    screenButton.width = 0.8;
    screenButton.height = 0.4;
    screenButton.fontSize = 72;
    screenButton.color = "white";
    screenButton.background = "#2e7d32";
    screenButton.onPointerClickObservable.add(() => {
        crateMaterial.diffuseColor = Color3.Random();
    });
    screenUi.addControl(screenButton);

    scene.onBeforeRenderObservable.add(() => {
        if (!paused) crate.rotation.y += speed * engine.getDeltaTime() * 0.001;
    });
    return scene;
}

function main(): void {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const engine = new Engine(canvas, true, { adaptToDeviceRatio: true });
    const scene = createGuiScene(engine, canvas);
    engine.runRenderLoop(() => scene.render());
    new ResizeObserver(() => engine.resize()).observe(canvas);
}

main();
