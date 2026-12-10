---
name: babylonjs-physics
description: Add Havok Physics V2 to Babylon.js (@babylonjs/core) scenes with HavokPlugin, PhysicsAggregate, PhysicsBody, shapes, motion types, impulses, collision and trigger observables, raycasts, constraints, PhysicsCharacterController, and cleanup. Use when adding gravity, rigid bodies, collisions, trigger volumes, joints, raycasts, or physical characters to a Babylon.js scene, when scene.enablePhysics is missing with deep imports, or when animated or teleported bodies stop moving in Physics V2.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-10"
---

# Physics V2 with Havok in Babylon.js

Use Babylon.js only when Babylon Lite can't do the job (`choose-babylon-engine`). For WebGPU-only
apps without Babylon.js-only requirements, use `lite-physics` instead.

Always use **Physics V2** (`@babylonjs/core/Physics/v2/...`) with `@babylonjs/havok`. Do not use
legacy Physics V1 (`PhysicsImpostor`, CannonJS, AmmoJS, or OimoJS) in new code.

## 1. Required side-effect imports and Havok setup

With tree-shakable deep imports, `scene.enablePhysics` and `mesh.physicsBody` are added by two
side-effect modules. Import both before calling `enablePhysics`:

- `@babylonjs/core/Physics/joinedPhysicsEngineComponent` — attaches `scene.enablePhysics`,
  `scene.getPhysicsEngine`, `scene.disablePhysicsEngine`, and `scene.onBeforePhysicsObservable`.
- `@babylonjs/core/Physics/v2/physicsEngineComponent` — attaches `node.physicsBody`,
  `node.applyImpulse`, `node.applyAngularImpulse`, and `node.applyTorque`.

```ts
import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";
import "@babylonjs/core/Physics/v2/physicsEngineComponent";
import HavokPhysics from "@babylonjs/havok";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import type { Scene } from "@babylonjs/core/scene";

export async function setupPhysicsScene(scene: Scene): Promise<HavokPlugin> {
    const havokInstance = await HavokPhysics();
    const plugin = new HavokPlugin(true, havokInstance);
    scene.enablePhysics(new Vector3(0, -9.81, 0), plugin);

    const ground = CreateGround("ground", { width: 20, height: 20 }, scene);
    // mass: 0 creates a STATIC body
    new PhysicsAggregate(ground, PhysicsShapeType.BOX, { mass: 0, friction: 0.6 }, scene);

    const crate = CreateBox("crate", { size: 1 }, scene);
    crate.position.set(0, 4, 0);
    // mass > 0 creates a DYNAMIC body
    const crateAgg = new PhysicsAggregate(
        crate,
        PhysicsShapeType.BOX,
        { mass: 2, restitution: 0.2, friction: 0.5 },
        scene
    );
    crateAgg.body.applyImpulse(new Vector3(0, 3, 0), crate.getAbsolutePosition());

    return plugin;
}
```

Pass `true` as the first argument to `new HavokPlugin(true, havokInstance)` to use real frame delta
time (`_useDeltaForWorldStep`), or `false` with `plugin.setTimeStep(1 / 60)` for fixed stepping.

## 2. Shapes, motion types, and moving bodies manually

`PhysicsAggregate` wraps a `PhysicsBody` and a `PhysicsShape` in one call. Choose the simplest
shape that fits: `SPHERE`, `BOX`, `CAPSULE`, `CYLINDER`, `CONVEX_HULL`, `MESH` (static scenery
only), `HEIGHTFIELD`, or `CONTAINER` (compound shapes).

For fine control—like triggers, animated kinematic platforms, or compound colliders—create a
`PhysicsBody` and shape directly:

```ts
import "@babylonjs/core/Physics/v2/physicsEngineComponent";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeBox } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

export function makeKinematicPlatform(mesh: Mesh, scene: Scene): PhysicsBody {
    const body = new PhysicsBody(mesh, PhysicsMotionType.ANIMATED, false, scene);
    body.shape = new PhysicsShapeBox(
        Vector3.Zero(),
        Quaternion.Identity(),
        new Vector3(4, 0.4, 4),
        scene
    );
    // Required if you move mesh.position directly; otherwise use body.setTargetTransform()
    body.disablePreStep = false;
    return body;
}
```

**Common Physics V2 trap (`disablePreStep`):** `PhysicsBody.disablePreStep` defaults to `true` for
performance. Moving `mesh.position` or `mesh.rotationQuaternion` directly will NOT move the
physics body unless you either:

- set `body.disablePreStep = false` (or `body.setPrestepType(PhysicsPrestepType.TELEPORT)` for
  instant warps), or
- drive `ANIMATED` bodies with `body.setTargetTransform(position, rotationQuaternion)` so Havok
  computes velocity automatically and pushes resting dynamic bodies cleanly.

## 3. Collisions, triggers, and raycasts

Collision callbacks are opt-in per body. Enable them before subscribing, or the observable never
fires. For non-blocking trigger volumes (checkpoints, pickups, damage zones), mark the shape as a
trigger and subscribe on the `HavokPlugin`:

```ts
import { PhysicsShapeBox } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { PhysicsRaycastResult } from "@babylonjs/core/Physics/physicsRaycastResult";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

export function wireCollisionsAndRaycast(
    scene: Scene,
    plugin: HavokPlugin,
    playerBody: PhysicsBody,
    zoneMesh: Mesh
): void {
    // 1. Per-body solid collisions
    playerBody.setCollisionCallbackEnabled(true);
    playerBody.getCollisionObservable().add((event) => {
        if (event.type === "COLLISION_STARTED") {
            console.log("Impact impulse:", event.impulse);
        }
    });

    // 2. Non-solid trigger volume
    const triggerBody = new PhysicsBody(zoneMesh, PhysicsMotionType.STATIC, false, scene);
    const triggerShape = new PhysicsShapeBox(
        Vector3.Zero(),
        Quaternion.Identity(),
        new Vector3(3, 3, 3),
        scene
    );
    triggerShape.isTrigger = true;
    triggerBody.shape = triggerShape;

    plugin.onTriggerCollisionObservable.add((event) => {
        if (event.type === "TRIGGER_ENTERED" && event.collidedAgainst === triggerBody) {
            console.log("Entered trigger zone");
        }
    });

    // 3. Physics raycast (reusable result avoids per-frame allocations)
    const result = new PhysicsRaycastResult();
    plugin.raycast(new Vector3(0, 5, 0), new Vector3(0, -5, 0), result);
    if (result.hasHit) {
        console.log("Hit at:", result.hitPointWorld, "distance:", result.hitDistance);
    }
}
```

Use `shape.filterMembershipMask` and `shape.filterCollideMask` (32-bit bitmasks) to filter
collision layers and pass `{ collideWith: layerMask }` in the optional `IRaycastQuery` argument to
`plugin.raycast`.

## 4. Constraints (joints) and character controller

Attach joints with `bodyA.addConstraint(bodyB, constraint)`. Use `HingeConstraint`,
`SliderConstraint`, `LockConstraint`, `BallAndSocketConstraint`, `DistanceConstraint`, or
`Physics6DoFConstraint` from `@babylonjs/core/Physics/v2/physicsConstraint`.

For player avatars that walk up slopes, step over curbs, and push against walls without tipping
over, use `PhysicsCharacterController` instead of a dynamic rigid body:

```ts
import {
    CharacterSupportedState,
    PhysicsCharacterController,
} from "@babylonjs/core/Physics/v2/characterController";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

export function createPlayerController(scene: Scene): PhysicsCharacterController {
    const controller = new PhysicsCharacterController(
        new Vector3(0, 2, 0),
        { capsuleHeight: 1.8, capsuleRadius: 0.4 },
        scene
    );
    const gravity = new Vector3(0, -18, 0);
    const up = Vector3.Up();

    scene.onBeforeRenderObservable.add(() => {
        const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.05);
        const support = controller.checkSupport(dt, Vector3.Down());
        const desiredVelocity = new Vector3(0, 0, 4);

        const nextVelocity = controller.calculateMovement(
            dt,
            Vector3.Forward(),
            support.averageSurfaceNormal,
            controller.getVelocity(),
            support.averageSurfaceVelocity,
            desiredVelocity,
            up
        );
        if (support.supportedState !== CharacterSupportedState.SUPPORTED) {
            nextVelocity.y = controller.getVelocity().y;
        }
        controller.setVelocity(nextVelocity);
        controller.integrate(dt, support, gravity);
    });

    return controller;
}
```

## 5. Disposal and Vite / bundler notes

- Disposing a mesh automatically disposes its attached `physicsBody` when
  `v2/physicsEngineComponent` is imported. Disposing a `PhysicsAggregate` disposes both its body
  and shape without disposing the mesh.
- Call `scene.disablePhysicsEngine()` or `scene.dispose()` on teardown.
- **Vite dev server:** `@babylonjs/havok` loads a `.wasm` file via `new URL(..., import.meta.url)`.
  Exclude `@babylonjs/havok` from Vite's pre-bundler (`optimizeDeps: { exclude: ["@babylonjs/havok"] }`)
  so the WASM URL resolves cleanly in development.

## Don't

- Don't use `PhysicsImpostor` or Physics V1 plugins (`CannonJSPlugin`, `AmmoJSPlugin`, `OimoJSPlugin`)
  in new projects—use Physics V2 with `HavokPlugin`.
- Don't import `@babylonjs/core/Physics/physicsEngineComponent` when tree-shaking; it pulls in both
  V1 and V2. Import `joinedPhysicsEngineComponent` and `v2/physicsEngineComponent` instead.
- Don't forget `body.setCollisionCallbackEnabled(true)` before listening to
  `getCollisionObservable()`.
- Don't move a physics mesh's `.position` expecting the collider to follow while
  `body.disablePreStep` is still `true`.
- Don't use `PhysicsShapeType.MESH` on dynamic moving bodies—use `CONVEX_HULL` or compound
  primitives instead.
