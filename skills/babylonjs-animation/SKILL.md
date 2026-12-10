---
name: babylonjs-animation
description: Animate Babylon.js (@babylonjs/core) scenes with AnimationGroup playback and cross-fading, AnimationGroupMask partial-body layering, keyframe Animation tracks with easing and AnimationEvent callbacks, skeleton bone control, and morph target weights. Use when playing or blending glTF animation clips, creating property animations, cross-fading character states, masking upper-body animations, posing bones, driving facial morph targets, or when scene.beginAnimation is missing with deep imports.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-10"
---

# Animation in Babylon.js

Use Babylon.js only when Babylon Lite can't do the job (`choose-babylon-engine`). For WebGPU-only
apps without Babylon.js-only requirements, use `lite-animation` instead.

## 1. Required side-effect import

When using tree-shakable deep imports, `scene.beginAnimation`, `scene.beginDirectAnimation`,
`scene.beginWeightedAnimation`, and `scene.stopAnimation` are registered by:

```ts no-check
import "@babylonjs/core/Animations/animatable";
```

Without it, `scene.beginAnimation` is `undefined` at runtime (and missing on `Scene` in
TypeScript). `AnimationGroup` works directly once `@babylonjs/core/Animations/animationGroup` is
imported, because it uses `Animatable` internally.

## 2. Play and cross-fade glTF `AnimationGroup` clips

glTF imports (`ImportMeshAsync` / `LoadAssetContainerAsync`) return `animationGroups`. By default
the glTF loader auto-starts the first group—stop it first if you control playback yourself.

For smooth character state transitions (idle → walk → run), run both groups and ramp their
`weight` properties over time, or set `enableBlending = true` and `blendingSpeed`:

```ts
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { Scene } from "@babylonjs/core/scene";

export function crossFadeGroups(
    scene: Scene,
    fromGroup: AnimationGroup,
    toGroup: AnimationGroup,
    durationSec = 0.35
): () => void {
    toGroup.reset();
    toGroup.weight = 0;
    toGroup.start(true);

    let elapsed = 0;
    const obs = scene.onBeforeRenderObservable.add(() => {
        elapsed += scene.getEngine().getDeltaTime() / 1000;
        const t = Math.min(elapsed / durationSec, 1);
        fromGroup.weight = 1 - t;
        toGroup.weight = t;
        if (t >= 1) {
            fromGroup.stop();
            fromGroup.weight = 1;
            scene.onBeforeRenderObservable.remove(obs);
        }
    });

    return () => scene.onBeforeRenderObservable.remove(obs);
}
```

Useful `AnimationGroup` controls:

- `group.start(loop, speedRatio, from, to, isAdditive)` — starts playback; negative `speedRatio`
  plays backward.
- `group.pause()` / `group.restart()` / `group.stop()` — pause, resume, or stop cleanly.
- `group.goToFrame(frame)` — seek to an exact frame (the group must be playing or paused first).
- `group.onAnimationGroupEndObservable` / `group.onAnimationGroupLoopObservable` — react to
  one-shot completion or loop boundaries.
- `AnimationGroup.MakeAnimationAdditive(group, referenceFrame)` — convert a clip into an additive
  layer (breathing, recoil, lean) played on top of base locomotion.

### Partial-body layering with `AnimationGroupMask`

To play an upper-body wave or aim clip while the legs keep walking, attach an `AnimationGroupMask`
that includes only the upper-body target names:

```ts
import {
    AnimationGroupMask,
    AnimationGroupMaskMode,
} from "@babylonjs/core/Animations/animationGroupMask";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";

export function restrictToUpperBody(waveGroup: AnimationGroup, boneNames: string[]): void {
    waveGroup.mask = new AnimationGroupMask(boneNames, AnimationGroupMaskMode.Include);
}
```

## 3. Property keyframe animations, easing, and events

Create procedural `Animation` tracks for numeric, `Vector3`, `Quaternion`, `Color3`, or `Matrix`
properties, attach an easing curve, and trigger frame-accurate callbacks with `AnimationEvent`:

```ts
import "@babylonjs/core/Animations/animatable";
import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationEvent } from "@babylonjs/core/Animations/animationEvent";
import { CubicEase, EasingFunction } from "@babylonjs/core/Animations/easing";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

export function animateDoorLift(scene: Scene, door: AbstractMesh, onMidpoint: () => void): void {
    const fps = 60;
    const lift = new Animation(
        "doorLift",
        "position",
        fps,
        Animation.ANIMATIONTYPE_VECTOR3,
        Animation.ANIMATIONLOOPMODE_CONSTANT
    );

    lift.setKeys([
        { frame: 0, value: door.position.clone() },
        { frame: 90, value: door.position.add(new Vector3(0, 3, 0)) },
    ]);

    const easing = new CubicEase();
    easing.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);
    lift.setEasingFunction(easing);

    lift.addEvent(new AnimationEvent(45, onMidpoint, true));

    const animatable = scene.beginDirectAnimation(door, [lift], 0, 90, false, 1.0);
    animatable.onAnimationEndObservable.addOnce(() => {
        console.log("Door opened");
    });
}
```

Prefer `scene.beginDirectAnimation(target, [anim], from, to, loop)` over mutating
`mesh.animations.push(...)`—it keeps animations local and avoids stacking stale tracks on a mesh.

## 4. Skeletons and morph targets

For glTF rigs, bones are linked to `TransformNode` instances (`bone.getTransformNode()`). Rotate the
linked transform node when available—directly rotating a glTF `Bone` is overwritten by its linked
node on the next frame:

```ts
import { Space } from "@babylonjs/core/Maths/math.axis";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Skeleton } from "@babylonjs/core/Bones/skeleton";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";

export function poseHeadAndSmile(skeleton: Skeleton, headMesh: Mesh, yawRad: number): void {
    const headIndex = skeleton.getBoneIndexByName("Head");
    if (headIndex >= 0) {
        const headBone = skeleton.bones[headIndex];
        const linkedNode = headBone.getTransformNode();
        if (linkedNode) {
            linkedNode.rotation.y = yawRad;
        } else {
            headBone.setYawPitchRoll(yawRad, 0, 0, Space.LOCAL);
        }
    }

    const morphs = headMesh.morphTargetManager;
    if (morphs) {
        const smile = morphs.getTargetByName("Smile");
        if (smile) {
            smile.influence = 0.85;
        }
    }
}
```

When driving many morph targets dynamically, set `morphs.numMaxInfluencers` to the maximum number of
simultaneously active targets so Babylon.js compiles the morph shader once instead of recompiling
whenever a target crosses zero.

## 5. Disposal

Stop and dispose procedural `AnimationGroup` instances (`group.stop(); group.dispose()`) when
unloading a character or switching scenes. Disposing an `AssetContainer` disposes its animation
groups, skeletons, and morph target managers together.

## Don't

- Don't call `scene.beginAnimation` or `scene.beginDirectAnimation` without importing
  `@babylonjs/core/Animations/animatable`.
- Don't call `group.goToFrame(f)` on a stopped `AnimationGroup`—start or pause it first, or the
  seek is ignored.
- Don't animate a glTF `Bone` directly without checking `bone.getTransformNode()`; glTF links bones
  to scene transform nodes whose transforms overwrite manual bone edits.
- Don't leak `onBeforeRenderObservable` callbacks used for cross-fades; always remove the observer
  once the blend completes or on component unmount.
- Don't leave unused glTF animation groups running in the background; stop every group you don't
  actively blend.
