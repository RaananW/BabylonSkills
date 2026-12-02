---
name: babylonjs-gui
description: Build 2D user interfaces in Babylon.js with @babylonjs/gui - fullscreen HUDs, buttons, sliders, text, stack panels, labels that follow meshes, GUI textured onto meshes, 3D buttons, scaling, and loading GUI Editor designs - and decide when plain HTML/CSS over the canvas is the better choice, including for Babylon Lite apps. Use when adding menus, HUDs, health bars, name tags, in-world screens or VR-friendly controls to a Babylon.js scene, when GUI clicks or mesh labels don't work, or when a Babylon Lite app needs UI.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-02"
---

# Babylon.js GUI

This skill is for cases Babylon Lite can't handle. Lite has no GUI system, and `@babylonjs/gui`
only works with Babylon.js scenes. Read "HTML/CSS or Babylon.js GUI?" first: for many apps,
especially Lite apps, HTML over the canvas is the better choice. Set up the Babylon.js engine and
imports with the `babylonjs-getting-started` skill (note that `WebGPUEngine.IsSupportedAsync` is a
getter you `await`, not a function, and a `WebGPUEngine` needs `await engine.initAsync()`).

## HTML/CSS or Babylon.js GUI?

Prefer HTML/CSS elements positioned over the canvas when:

- the app uses Babylon Lite (don't add Babylon.js just for UI);
- the UI is screen-space: menus, forms, settings, HUD text, dialogs;
- you need accessibility (screen readers, keyboard focus), text input with IME, rich text or CSS
  layout, or the smallest bundle.

In Lite, put an absolutely positioned element over the canvas. To make it follow a mesh, project the
mesh position every frame in `onBeforeRender` with `projectWorldToScreenToRef`, which returns `cssX`,
`cssY` and `behindCamera`. Look up its options in the `lite-api-reference` skill.

Use `@babylonjs/gui` (with Babylon.js) when:

- the UI lives in the 3D world: screens, panels or buttons on meshes, depth-tested like other
  geometry;
- the app runs in immersive WebXR, where page HTML isn't drawn;
- the UI must appear in rendered output (screenshots, video capture of the canvas);
- the project already uses Babylon.js and wants one rendering path.

## Install and imports

```bash
npm install --save-exact @babylonjs/gui   # same version as @babylonjs/core
```

Import each control from its own module so unused controls are tree-shaken:

```ts no-check
import { AdvancedDynamicTexture } from "@babylonjs/gui/2D/advancedDynamicTexture";
import { Button } from "@babylonjs/gui/2D/controls/button";
import { Control } from "@babylonjs/gui/2D/controls/control";
import { Slider } from "@babylonjs/gui/2D/controls/sliders/slider";
import { StackPanel } from "@babylonjs/gui/2D/controls/stackPanel";
import { TextBlock } from "@babylonjs/gui/2D/controls/textBlock";
```

Other 2D controls live next to these: `rectangle`, `ellipse`, `image`, `checkbox`, `radioButton`,
`inputText`, `grid`, `scrollViewers/scrollViewer`, `toggleButton`, `colorpicker`.

GUI depends on two Babylon.js side-effect imports:

- `import "@babylonjs/core/Culling/ray";` for clicks on GUI textured onto meshes, and for 3D GUI.
  Without it, picking misses and those controls never receive pointer events.
- `import "@babylonjs/core/Materials/standardMaterial";` for `AdvancedDynamicTexture.CreateForMesh`,
  which creates a `StandardMaterial` and throws "StandardMaterial needs to be imported" otherwise.

## Fullscreen UI (HUD)

[assets/main.ts](assets/main.ts) is a runnable scene with a HUD, a label that follows a mesh and a
clickable panel on a plane.

```ts
import type { Scene } from "@babylonjs/core/scene";
import { AdvancedDynamicTexture } from "@babylonjs/gui/2D/advancedDynamicTexture";
import { Button } from "@babylonjs/gui/2D/controls/button";
import { Control } from "@babylonjs/gui/2D/controls/control";
import { StackPanel } from "@babylonjs/gui/2D/controls/stackPanel";
import { TextBlock } from "@babylonjs/gui/2D/controls/textBlock";

export function createHud(scene: Scene, onPause: () => void): { setScore(score: number): void; dispose(): void } {
    const hud = AdvancedDynamicTexture.CreateFullscreenUI("hud", true, scene);
    hud.idealWidth = 1280; // design at 1280 px wide; the UI scales with the canvas

    const panel = new StackPanel("topLeft");
    panel.width = "220px";
    panel.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    panel.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    hud.addControl(panel);

    const score = new TextBlock("score", "Score: 0");
    score.height = "40px";
    score.color = "white";
    score.fontSize = 24;
    panel.addControl(score);

    const pause = Button.CreateSimpleButton("pause", "Pause");
    pause.height = "40px";
    pause.color = "white";
    pause.background = "#1565c0";
    pause.onPointerUpObservable.add(onPause);
    panel.addControl(pause);

    return {
        setScore: (value) => {
            score.text = `Score: ${value}`;
        },
        dispose: () => hud.dispose(),
    };
}
```

- `CreateFullscreenUI(name, foreground, scene)` covers the whole canvas. `foreground: false` draws
  it behind the scene.
- Sizes accept `"120px"`, `"50%"` or a bare number. A bare number keeps the property's default
  unit: a fraction of the parent for `width` and `height` (`0.5` is 50%), pixels for `fontSize`.
- Align with `horizontalAlignment` / `verticalAlignment` and the `Control.*_ALIGNMENT_*`
  constants, then offset with `left`, `top` and the `padding*` properties.
- Events are observables: `onPointerUpObservable`, `onPointerClickObservable`,
  `onPointerEnterObservable`, and `onValueChangedObservable` on sliders, checkboxes and inputs.
- Buttons and inputs block pointer events from reaching the scene (the camera doesn't move while
  you drag a slider). Set `isPointerBlocker = true` on other controls, such as a panel background,
  to do the same; set `isHitTestVisible = false` to let clicks pass through.
- Update text and values directly (`score.text = ...`). Don't recreate controls every frame.

## Labels that follow a mesh

```ts no-check
const tag = new Rectangle("tag");
tag.width = "90px";
tag.height = "30px";
tag.background = "rgba(0, 0, 0, 0.6)";
hud.addControl(tag);     // first: only root-level controls can be linked
tag.linkWithMesh(mesh);  // then link
tag.linkOffsetY = -70;   // pixels above the center of the mesh's bounding sphere
tag.addControl(new TextBlock("tagText", "Crate"));
```

- `linkWithMesh` on a control that isn't directly in the texture's root logs "Cannot link a control
  to a mesh if the control is not at root level" and does nothing.
- The GUI hides a linked control by itself while its mesh is behind the camera or past the far
  plane, and unlinks it when the mesh is disposed. Don't write your own frustum test for that.
- Linked controls stay in screen space on top of the scene, so walls don't hide them. Set
  `isVisible = false` yourself when the mesh is hidden, occluded or too far away to label.

## GUI on a mesh

```ts no-check
import "@babylonjs/core/Culling/ray";
import "@babylonjs/core/Materials/standardMaterial";

const screen = CreatePlane("screen", { width: 2, height: 1 }, scene);
const screenUi = AdvancedDynamicTexture.CreateForMesh(screen, 1024, 512); // texture size; match the plane's aspect
const button = Button.CreateSimpleButton("recolor", "Recolor");
button.fontSize = 72; // pixels of the 1024 x 512 texture, not of the screen
screenUi.addControl(button);
```

- `CreateForMesh` replaces the mesh's material with an emissive, double-sided `StandardMaterial`
  showing the GUI. To keep your own material, use `CreateForMeshTexture(mesh, width, height)` and
  assign the returned texture to your material yourself.
- Pointer events reach it through scene picking, so the Ray import above is required.

## 3D controls

For VR-style buttons and panels made of meshes, use `GUI3DManager` from `@babylonjs/gui/3D/gui3DManager`
with controls under `@babylonjs/gui/3D/controls/` (`Button3D`, `HolographicButton`, `StackPanel3D`,
...). Add a control to the manager before configuring it, because the manager creates its mesh:

```ts no-check
const manager = new GUI3DManager(scene);
const button = new Button3D("start");
manager.addControl(button);       // creates the button mesh in the manager's utility layer
button.linkToTransformNode(anchor);
const label = new TextBlock("label", "Start");
label.color = "white";
label.fontSize = 48;
button.content = label;
button.onPointerUpObservable.add(start);
```

## GUI Editor designs

`hud.parseFromURLAsync(url)` and `hud.parseFromSnippetAsync(id)` load JSON made with the Babylon.js
GUI Editor. Every control class in the design must be registered first: import each control's
module (as above), or `import "@babylonjs/gui/2D";` to register all 2D controls at a bundle-size
cost. Find controls afterwards with `hud.getControlByName(name)`. Snippets load from the Babylon.js
snippet server; host the JSON yourself for production.

## Don't

- Don't add Babylon.js to a Babylon Lite app only to get GUI. Use HTML/CSS overlays.
- Don't use `@babylonjs/gui` controls with Lite objects; GUI needs a Babylon.js `Scene`.
- Don't import from `@babylonjs/gui` (the root) in production code; it registers every 2D and 3D
  control. Import the modules you use.
- Don't call `linkWithMesh` before the control is added to the texture's root.
- Don't forget the `Culling/ray` import for mesh-attached or 3D GUI; clicks silently do nothing.
- Don't create one fullscreen texture per widget. Use one, and group controls in containers.
- Don't use the `BABYLON.GUI` global namespace.
