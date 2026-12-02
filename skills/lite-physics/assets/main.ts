import {
    addToScene,
    createBox,
    createHavokWorld,
    createPbrMaterial,
    createPhysicsAggregate,
    createSphere,
    disposePhysics,
    PhysicsShapeType,
    type EngineContext,
    type PhysicsBody,
    type PhysicsWorld,
    type SceneContext,
} from "@babylonjs/lite";

export interface PhysicsDemo {
    world: PhysicsWorld;
    ballBody: PhysicsBody;
    dispose(): void;
}

/** Adds a procedural floor and bouncing ball to a scene using an initialized Havok module. */
export function addPhysicsDemo(engine: EngineContext, scene: SceneContext, hknp: unknown): PhysicsDemo {
    const world = createHavokWorld(scene, hknp);

    const floor = createBox(engine, { width: 8, height: 0.5, depth: 8 });
    floor.position.y = -0.25;
    floor.material = createPbrMaterial({
        baseColorFactor: [0.25, 0.3, 0.35, 1],
        metallicFactor: 0,
        roughnessFactor: 0.9,
    });
    addToScene(scene, floor);
    createPhysicsAggregate(world, floor, PhysicsShapeType.BOX, {
        mass: 0,
        friction: 0.8,
        restitution: 0.1,
    });

    const ball = createSphere(engine, { diameter: 1, segments: 24 });
    ball.position.y = 4;
    ball.material = createPbrMaterial({
        baseColorFactor: [0.9, 0.2, 0.1, 1],
        metallicFactor: 0,
        roughnessFactor: 0.45,
    });
    addToScene(scene, ball);
    const ballAggregate = createPhysicsAggregate(world, ball, PhysicsShapeType.SPHERE, {
        mass: 1,
        friction: 0.4,
        restitution: 0.7,
    });

    return {
        world,
        ballBody: ballAggregate.body,
        dispose: () => disposePhysics(world),
    };
}
