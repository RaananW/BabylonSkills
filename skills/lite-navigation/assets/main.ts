import {
    computePath,
    createNavigationPluginAsync,
    createNavMeshFromSources,
    disposeNavigationPlugin,
    type Vec3,
} from "@babylonjs/lite";

/** Builds a procedural Recast navmesh, computes one path, then releases native resources. */
export async function computeProceduralPath(start: Vec3, end: Vec3): Promise<Vec3[]> {
    const nav = await createNavigationPluginAsync();
    try {
        createNavMeshFromSources(
            nav,
            [{
                positions: [-5, 0, -5, 5, 0, -5, 5, 0, 5, -5, 0, 5],
                indices: [0, 1, 2, 0, 2, 3],
            }],
            {
                cs: 0.2,
                ch: 0.1,
                walkableSlopeAngle: 45,
                walkableHeight: 1.8,
                walkableClimb: 0.4,
                walkableRadius: 0.3,
            },
        );
        return computePath(nav, start, end);
    } finally {
        disposeNavigationPlugin(nav);
    }
}

async function main(): Promise<void> {
    const path = await computeProceduralPath(
        { x: -4, y: 0, z: -4 },
        { x: 4, y: 0, z: 4 },
    );
    console.log(path);
}

main().catch(console.error);
