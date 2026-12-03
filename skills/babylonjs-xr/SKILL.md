---
name: babylonjs-xr
description: Build headset-ready WebXR VR and AR experiences in Babylon.js with support checks, the default experience and enter/exit UI, teleportation, pointer selection, hand tracking, controller input, hit testing, anchors, session state and cleanup. Use when adding immersive-vr or immersive-ar to a Babylon.js scene, targeting current WebXR headsets, placing AR content, handling XR controllers or testing XR without hardware.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-03"
---

# WebXR in Babylon.js

Use Babylon.js rather than Babylon Lite when an experience must run on current WebXR headsets.
Lite 1.43 depends on the draft WebXR/WebGPU binding (`XRGPUBinding`), which shipping browsers do
not expose. Babylon.js works with the WebGL/WebGL2 WebXR path that browsers and headsets ship today.

Babylon.js 9.38 also implements an **experimental** WebGPU XR path. It requires all of the following:

- a `WebGPUEngine` created with `{ xrCompatible: true }`;
- `WebXRSessionManager.IsWebGPUXRSupported === true`;
- the `WebXRLayers` feature imported and enabled before entry;
- a runtime implementing `XRGPUBinding`, projection layers and the `"webgpu"` session feature.

That code path is real, but it does not make WebGPU XR available in current shipping browsers. Use
`Engine` (WebGL2) for production headset support. Babylon.js cannot switch an existing scene from
WebGPU to WebGL after creation.

The experimental setup also needs this registration before entry:

```ts no-check
import "@babylonjs/core/XR/features/WebXRLayers";
import { WebXRFeatureName } from "@babylonjs/core/XR/webXRFeaturesManager";

xr.baseExperience.featuresManager.enableFeature(WebXRFeatureName.LAYERS, "latest", {}, true, true);
```

[assets/main.ts](assets/main.ts) is a complete WebGL2 scene with a guarded custom Enter VR button.
It renders normally without a headset and does not create a partial XR experience when WebXR is
unavailable.

## Install

```bash
npm install --save-exact @babylonjs/core
# Needed only for Babylon's downloaded controller and default hand .glb models:
npm install --save-exact @babylonjs/loaders
```

Keep all installed `@babylonjs/*` packages on the same exact version.

## Imports and side effects

Use deep imports. There are two ways to create the default experience:

```ts
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { WebXRDefaultExperience } from "@babylonjs/core/XR/webXRDefaultExperience";

export async function createVr(scene: Scene, floorMeshes: AbstractMesh[]): Promise<WebXRDefaultExperience> {
    return await WebXRDefaultExperience.CreateAsync(scene, { floorMeshes });
}
```

`WebXRDefaultExperience.CreateAsync` is the focused choice. Its implementation registers pointer
selection, teleportation, near interaction and hand tracking itself.

The convenience method on `Scene` needs a side-effect import:

```ts
import "@babylonjs/core/Helpers/sceneHelpers";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { WebXRDefaultExperience } from "@babylonjs/core/XR/webXRDefaultExperience";

export async function createVrFromScene(scene: Scene, floorMeshes: AbstractMesh[]): Promise<WebXRDefaultExperience> {
    return await scene.createDefaultXRExperienceAsync({ floorMeshes });
}
```

Without `Helpers/sceneHelpers`, `scene.createDefaultXRExperienceAsync` is only a missing-side-effect
stub. Prefer the direct class when no other scene helpers are needed.

## Support, HTTPS and the enter/exit UI

Check the exact mode before creating the experience:

```ts
import { WebXRSessionManager } from "@babylonjs/core/XR/webXRSessionManager";

export async function supportedModes(): Promise<{ vr: boolean; ar: boolean }> {
    const [vr, ar] = await Promise.all([
        WebXRSessionManager.IsSessionSupportedAsync("immersive-vr"),
        WebXRSessionManager.IsSessionSupportedAsync("immersive-ar"),
    ]);
    return { vr, ar };
}
```

- WebXR requires a secure context: HTTPS, or `localhost` during development.
- A `true` support result is not permission. `requestSession` can still reject because of user
  denial, device policy, unavailable required features or WebGPU negotiation.
- Guard `WebXRDefaultExperience.CreateAsync`. In 9.38 its implementation catches initialization
  errors, logs them and returns a partially initialized object instead of rejecting.
- The default experience adds an HTML enter/exit button. Configure it with `uiOptions`:

```ts no-check
const xr = await WebXRDefaultExperience.CreateAsync(scene, {
    floorMeshes: [ground],
    uiOptions: {
        sessionMode: "immersive-vr",
        referenceSpaceType: "local-floor",
        onError: (error) => showMessage(String(error)),
    },
});
```

Set `disableDefaultUI: true` to supply your own button. Call `enterXRAsync` directly from its click
handler; immersive session requests require a transient user gesture. Do support checks before the
click, not after it:

```ts no-check
button.addEventListener("click", () => {
    if (xr.baseExperience.state === WebXRState.IN_XR) {
        void xr.baseExperience.exitXRAsync();
    } else {
        void xr.baseExperience
            .enterXRAsync("immersive-vr", "local-floor", xr.renderTarget)
            .catch(showError);
    }
});
```

Observe `xr.baseExperience.onStateChangedObservable`. Values are `ENTERING_XR`, `IN_XR`,
`EXITING_XR` and `NOT_IN_XR`. For lower-level lifecycle events, use
`sessionManager.onXRSessionInit`, `onXRReady`, `onXRFrameObservable` and `onXRSessionEnded`.
`WebXRState` is a numeric enum: compare with `WebXRState.IN_XR`, never the string `"IN_XR"`.

## Default VR features

`WebXRDefaultExperience` creates:

- `xr.input`: tracked input sources and motion controllers;
- `xr.pointerSelection`: controller laser selection translated into Babylon pointer events;
- `xr.teleportation`: teleport rays over `floorMeshes`, plus thumbstick/touchpad snap rotation;
- `xr.nearInteraction`: close-range hand/controller interaction;
- optional hand tracking, requested as the native `"hand-tracking"` feature when available.

Pass `disablePointerSelection`, `disableTeleportation`, `disableNearInteraction` or
`disableHandTracking` when a default is not wanted. Configure snap turn after creation:

Visual controller models and the default rigged hand meshes are `.glb` files loaded through
`SceneLoader`. Register the glTF loader once if those visuals are enabled:

```ts
import { registerBuiltInLoaders } from "@babylonjs/loaders/dynamic";

registerBuiltInLoaders();
```

The dynamic registry downloads the selected loader only when first used. For a network-free
experience, set `inputOptions: { doNotLoadControllerMeshes: true }` and either
`disableHandTracking: true` or `handSupportOptions: { handMeshes: { disableDefaultMeshes: true } }`
to use procedural joint meshes.

```ts
import type { WebXRDefaultExperience } from "@babylonjs/core/XR/webXRDefaultExperience";

export function configureLocomotion(xr: WebXRDefaultExperience): void {
    xr.teleportation.rotationAngle = Math.PI / 4; // 45-degree snap turn
    xr.teleportation.parabolicRayEnabled = true;
    xr.teleportation.straightRayEnabled = true;
}
```

`floorMeshes` are the surfaces teleportation may land on. Add or remove changing floors later with
`xr.teleportation.addFloorMesh` and `removeFloorMesh`. Use `pickBlockerMeshes` or
`blockAllPickableMeshes` for walls and props that must stop the ray.

## Controller buttons, triggers and thumbsticks

Wait for the motion-controller profile before reading components. Component IDs vary by profile, so
prefer component types:

```ts
import type { WebXRDefaultExperience } from "@babylonjs/core/XR/webXRDefaultExperience";

export function observeControllers(xr: WebXRDefaultExperience): void {
    xr.input.onControllerAddedObservable.add((controller) => {
        controller.onMotionControllerInitObservable.add((motionController) => {
            const trigger = motionController.getComponentOfType("trigger");
            trigger?.onButtonStateChangedObservable.add((component) => {
                if (component.changes.pressed?.current) {
                    console.log(controller.inputSource.handedness, "trigger pressed", component.value);
                }
            });

            const thumbstick = motionController.getComponentOfType("thumbstick");
            thumbstick?.onAxisValueChangedObservable.add(({ x, y }) => {
                console.log("thumbstick", x, y);
            });
        });
    });
}
```

Use `getMainComponent()` for the profile's select control, `getComponent(id)` for a known profile,
or `getAllComponentsOfType("button")`. The component exposes `pressed`, `touched`, `value`, `axes`
and per-frame `changes`.

## Feature manager and AR

Features used through `featuresManager` must be registered. Import each non-`.pure` feature module
for its registration side effect, then use `WebXRFeatureName` constants. Enabling a feature with
`required: false` adds its native feature name to `optionalFeatures`; `required: true` makes session
entry fail if the runtime cannot provide it.

```ts
import "@babylonjs/core/XR/features/WebXRAnchorSystem";
import "@babylonjs/core/XR/features/WebXRHitTest";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { WebXRDefaultExperience } from "@babylonjs/core/XR/webXRDefaultExperience";
import { WebXRFeatureName } from "@babylonjs/core/XR/webXRFeaturesManager";
import type { IWebXRHitResult } from "@babylonjs/core/XR/features/WebXRHitTest";
import { WebXRSessionManager } from "@babylonjs/core/XR/webXRSessionManager";

export async function createAr(scene: Scene): Promise<null | {
    xr: WebXRDefaultExperience;
    place(node: TransformNode): Promise<boolean>;
}> {
    if (!(await WebXRSessionManager.IsSessionSupportedAsync("immersive-ar"))) return null;

    const xr = await WebXRDefaultExperience.CreateAsync(scene, {
        disableTeleportation: true,
        optionalFeatures: ["hit-test", "anchors"],
        uiOptions: { sessionMode: "immersive-ar", referenceSpaceType: "unbounded" },
    });
    if (!xr.baseExperience) return null;

    const features = xr.baseExperience.featuresManager;
    const hitTest = features.enableFeature(WebXRFeatureName.HIT_TEST, "latest", {}, true, false);
    const anchors = features.enableFeature(WebXRFeatureName.ANCHOR_SYSTEM, "latest", {}, true, false);
    let latestHit: IWebXRHitResult | undefined;
    hitTest.onHitTestResultObservable.add((results) => {
        latestHit = results[0];
    });

    return {
        xr,
        place: async (node) => {
            if (!latestHit) return false;
            const anchor = await anchors.addAnchorPointUsingHitTestResultAsync(latestHit);
            anchor.attachedNode = node;
            return true;
        },
    };
}
```

`enableFeature` must run before session entry when the feature needs a native session capability.
Passing `optionalFeatures` to the default experience or its UI requests native capabilities, but
does not by itself instantiate Babylon's hit-test or anchor implementation. Disable a feature with
`features.disableFeature(WebXRFeatureName.HIT_TEST)`; enabling it again creates a new instance.

To delete one anchor, call `remove()` on the anchor itself (`anchor.remove()`); the anchor system has
no `removeAnchor` method. `anchors.onAnchorRemovedObservable` reports removals.

For a bare `WebXRExperienceHelper` rather than the default experience, also import the non-`.pure`
modules for every feature you enable: pointer selection, teleportation, hand tracking and so on.

## Testing and disposal

- Test the normal canvas path with no XR runtime; keep the rest of the app usable and disable or
  hide entry controls.
- The Immersive Web Emulator extension exists for Chromium browsers (Chrome Web Store and Microsoft
  Edge Add-ons). It can emulate a headset and controllers on desktop, but still test permissions,
  comfort, input mappings and performance on real hardware.
- Keep procedural or same-origin assets available over HTTPS. Controller and default hand models
  can require network access unless replaced or disabled.
- Call `xr.dispose()` to exit and dispose the base experience, input, UI and render target. Disposing
  the scene also triggers this cleanup. `engine.dispose()` stops rendering and disposes its scenes.

## Don't

- Don't use `WebGPUEngine` for current headset support merely because normal WebGPU rendering works.
- Don't call immersive entry after another `await` in the click handler; preserve the user gesture.
- Don't skip the support check and trust a partially initialized default experience.
- Don't compare `WebXRState` to strings; import and use the enum members.
- Don't import feature `.pure` modules unless you call their `RegisterWebXR...` function yourself.
- Don't enable hit test or anchors after the session has already started.
- Don't treat optional features as guaranteed; observers may never produce results.
- Don't render critical immersive UI as page HTML; use Babylon.js GUI on meshes for headset-visible UI.

