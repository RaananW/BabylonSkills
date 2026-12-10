---
name: babylonjs-navigation
description: Build AI pathfinding and crowd navigation in Babylon.js (@babylonjs/core) using RecastJSPlugin - generating navmeshes from scene meshes, baking and reloading binary navmesh data, querying shortest paths and snapped points, moving crowd agents with local obstacle avoidance, adding dynamic box/cylinder obstacles, debug mesh visualization, and disposal. Use when adding NPC pathfinding, click-to-move navigation, crowd steering, dynamic obstacles, or baked navmeshes to a Babylon.js scene.
license: Apache-2.0
metadata:
  engine: babylonjs
  babylonjs: ">=9.38.0 <10.0.0"
  last-verified: "2026-12-10"
---

# Navigation and crowds in Babylon.js

Use Babylon.js only when Babylon Lite can't do the job (`choose-babylon-engine`). For WebGPU-only
apps without Babylon.js-only requirements, use `lite-navigation` instead.

`@babylonjs/core` provides `RecastJSPlugin` backed by the `recast-detour` WASM package (install
`recast-detour` as a dependency alongside `@babylonjs/core`). Pass the initialized Recast module
into `new RecastJSPlugin(recast)` so it works cleanly with ES module bundlers without globals.

## 1. Initialize `RecastJSPlugin` and build a navmesh

Pass only static walkable floor and obstacle meshes to `createNavMesh`. Match `cs` (cell size),
`ch` (cell height), `walkableRadius`, and `walkableHeight` to your world scale (in meters):

```ts no-check
import Recast from "recast-detour";
import { RecastJSPlugin } from "@babylonjs/core/Navigation/Plugins/recastJSPlugin";

const recast = await Recast();
const navigationPlugin = new RecastJSPlugin(recast);
```

```ts
import { RecastJSPlugin } from "@babylonjs/core/Navigation/Plugins/recastJSPlugin";
import type { INavMeshParameters } from "@babylonjs/core/Navigation/INavigationEngine";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

export function buildLevelNavMesh(
    recastModule: unknown,
    walkableMeshes: Mesh[],
    scene: Scene,
    showDebug = false
): { plugin: RecastJSPlugin; debugMesh: Mesh | null } {
    const plugin = new RecastJSPlugin(recastModule);

    const params: INavMeshParameters = {
        cs: 0.2,
        ch: 0.2,
        walkableSlopeAngle: 35,
        walkableHeight: 10, // in voxels (10 * ch = 2.0 m)
        walkableClimb: 2, // in voxels (2 * ch = 0.4 m)
        walkableRadius: 2, // in voxels (2 * cs = 0.4 m)
        maxEdgeLen: 12,
        maxSimplificationError: 1.3,
        minRegionArea: 8,
        mergeRegionArea: 20,
        maxVertsPerPoly: 6,
        detailSampleDist: 6,
        detailSampleMaxError: 1,
        // Enable tiled navmesh (tileSize > 0) when using dynamic obstacles
        tileSize: 16,
    };

    plugin.createNavMesh(walkableMeshes, params);

    const debugMesh = showDebug ? plugin.createDebugNavMesh(scene) : null;
    if (debugMesh) {
        debugMesh.position.y = 0.05;
        debugMesh.isPickable = false;
    }

    return { plugin, debugMesh };
}
```

Set `tileSize > 0` (such as `16` or `32`) in `INavMeshParameters` whenever you plan to add or
remove dynamic obstacles at runtime. Without tiled navmesh generation, `addBoxObstacle` and
`addCylinderObstacle` are no-ops.

### Bake and reload binary navmesh data

Building a large navmesh on the main thread can stall startup. Either move generation to a worker
with `plugin.setWorkerURL(url)` and pass a completion callback to `createNavMesh`, or bake once
with `plugin.getNavmeshData()` (returns `Uint8Array`) and load the binary asset at runtime with
`plugin.buildFromNavmeshData(bytes)`.

## 2. Point queries and pathfinding

Snap clicked or spawned positions onto the navmesh before computing paths:

```ts
import type { RecastJSPlugin } from "@babylonjs/core/Navigation/Plugins/recastJSPlugin";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";

export function findWalkablePath(
    plugin: RecastJSPlugin,
    rawStart: Vector3,
    rawGoal: Vector3
): Vector3[] {
    const start = plugin.getClosestPoint(rawStart);
    const goal = plugin.getClosestPoint(rawGoal);
    // computePath returns corner waypoints; use computePathSmooth for dense curve samples
    return plugin.computePath(start, goal);
}
```

Other useful queries:

- `plugin.getRandomPointAround(center, maxRadius)` — sample a valid patrol or spawn point.
- `plugin.moveAlong(position, destination)` — slide a character along navmesh edges without
  crossing boundaries.

## 3. Crowds and dynamic obstacles

Use `plugin.createCrowd(maxAgents, maxAgentRadius, scene)` to steer multiple agents with automatic
local collision avoidance. Bind each agent to a `TransformNode` and issue `agentGoto`:

```ts
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { IAgentParameters } from "@babylonjs/core/Navigation/INavigationEngine";
import type { RecastJSCrowd, RecastJSPlugin } from "@babylonjs/core/Navigation/Plugins/recastJSPlugin";
import type { Scene } from "@babylonjs/core/scene";

export function spawnCrowdAndObstacle(
    plugin: RecastJSPlugin,
    scene: Scene,
    destination: Vector3
): { crowd: RecastJSCrowd; agentIndex: number; removeCrate: () => void } {
    const crowd = plugin.createCrowd(32, 0.5, scene) as RecastJSCrowd;

    const agentNode = new TransformNode("npc-0", scene);
    const agentParams: IAgentParameters = {
        radius: 0.4,
        height: 1.8,
        maxAcceleration: 6.0,
        maxSpeed: 3.5,
        collisionQueryRange: 2.0,
        pathOptimizationRange: 10.0,
        separationWeight: 1.5,
    };

    const startPos = plugin.getClosestPoint(new Vector3(0, 0, 0));
    const agentIndex = crowd.addAgent(startPos, agentParams, agentNode);

    crowd.onReachTargetObservable.add((event) => {
        if (event.agentIndex === agentIndex) {
            console.log("Agent reached", event.destination);
        }
    });

    crowd.agentGoto(agentIndex, plugin.getClosestPoint(destination));

    // Dynamic obstacle (returns null unless tileSize > 0 in createNavMesh)
    const obstacle = plugin.addBoxObstacle(
        new Vector3(3, 0.5, 0),
        new Vector3(2, 1, 2),
        Math.PI / 6
    );

    return {
        crowd,
        agentIndex,
        removeCrate() {
            if (obstacle) {
                plugin.removeObstacle(obstacle);
            }
        },
    };
}
```

Rotate each agent's visual mesh toward `crowd.getAgentVelocity(agentIndex)` inside
`scene.onBeforeRenderObservable` when velocity length exceeds a small threshold (`0.1`).

## 4. Disposal

Always dispose crowds before disposing the plugin (`crowd.dispose()`, then `plugin.dispose()`) and
dispose any debug navmesh (`debugMesh?.dispose()`). Failing to dispose `RecastJSPlugin` leaks the
underlying WASM navmesh allocation.

## Don't

- Don't pass dynamic moving props, particles, or skyboxes into `createNavMesh`—include only static
  walkable floors and static barriers.
- Don't call `addBoxObstacle` or `addCylinderObstacle` without setting `tileSize > 0` in
  `INavMeshParameters`.
- Don't forget that `walkableHeight`, `walkableClimb`, and `walkableRadius` are specified in **voxel
  units** (`ch` / `cs`), not raw meters.
- Don't leave `RecastJSPlugin` or `ICrowd` undisposed on scene teardown—WASM memory is not garbage
  collected automatically.
- Don't construct `new RecastJSPlugin()` without passing the initialized `recast-detour` module in
  ES module apps; relying on a global `window.Recast` breaks with bundlers.
