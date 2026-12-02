/**
 * A compact, hand-written Node Particle Editor (NPE) graph for a fountain: a small box emitter shoots
 * particles upward, gravity bends them back down, and they fade from warm yellow to transparent red.
 *
 * The object has the shape of the `nodeParticle` payload the Node Particle Editor saves, so it can be
 * passed straight to `parseNodeParticleSource`. Vector and color constants are separate
 * `ParticleInputBlock`s, which keeps the JSON free of editor value-type tags.
 */

/** Babylon.js particle blend modes, as stored on `SystemBlock.blendMode`. */
export const ParticleBlendMode = {
    OneOne: 0,
    Standard: 1,
    Add: 2,
    Multiply: 3,
    MultiplyAdd: 4,
} as const;

interface Input {
    name: string;
    value?: number;
    targetBlockId?: number;
    targetConnectionName?: string;
}

interface Block {
    customType: string;
    id: number;
    name: string;
    inputs: Input[];
    [field: string]: unknown;
}

/** Contextual per-particle values read by `ParticleInputBlock.contextualValue`. */
const Contextual = { Position: 1, Direction: 2, Color: 5, ScaledDirection: 6, ScaledColorStep: 23 } as const;
/** System values read by `ParticleInputBlock.systemSource`. */
const SystemSource = { Delta: 2 } as const;
/** Constant types read by `ParticleInputBlock.type`. */
const ConstantType = { Vector3: 8, Color4: 128 } as const;
const MathOp = { Add: 0, Multiply: 2 } as const;

export interface FountainOptions {
    /** Maximum live particles. */
    capacity?: number;
    /** Particles per simulation time unit (see `updateSpeed`). */
    emitRate?: number;
    /** Simulation time units advanced per 60 Hz frame. */
    updateSpeed?: number;
    blendMode?: number;
}

/** Build the serialized fountain graph. */
export function createFountainGraph(options: FountainOptions = {}): { blocks: Block[] } {
    const blocks: Block[] = [];
    let nextId = 1;
    const add = (customType: string, name: string, inputs: Input[], fields: Record<string, unknown> = {}): number => {
        const id = nextId++;
        blocks.push({ customType, id, name, inputs, ...fields });
        return id;
    };
    const link = (name: string, targetBlockId: number, targetConnectionName = "output"): Input => ({ name, targetBlockId, targetConnectionName });
    const num = (name: string, value: number): Input => ({ name, value });
    const vec3 = (name: string, value: [number, number, number]): number => add("ParticleInputBlock", name, [], { type: ConstantType.Vector3, value });
    const color4 = (name: string, value: [number, number, number, number]): number => add("ParticleInputBlock", name, [], { type: ConstantType.Color4, value });
    const contextual = (name: string, contextualValue: number): number => add("ParticleInputBlock", name, [], { contextualValue });
    const math = (name: string, operation: number, left: number, right: number): number =>
        add("ParticleMathBlock", name, [link("left", left), link("right", right)], { operation });
    const random = (name: string, min: number, max: number): number => add("ParticleRandomBlock", name, [num("min", min), num("max", max)]);

    // Birth: lifetime, size and the color ramp (color fades toward colorDead over the lifetime).
    const create = add("CreateParticleBlock", "create", [
        link("lifeTime", random("lifetime", 1.2, 1.8)),
        link("size", random("size", 0.06, 0.16)),
        link("color", color4("color", [1, 0.8, 0.3, 1])),
        link("colorDead", color4("dead color", [0.9, 0.15, 0.05, 0])),
    ]);

    // Shape: a thin box at the emitter, shooting between two directions.
    const shape = add("BoxShapeBlock", "emitter box", [
        link("particle", create, "particle"),
        link("direction1", vec3("direction 1", [-1, 4, -1])),
        link("direction2", vec3("direction 2", [1, 6, 1])),
        link("minEmitBox", vec3("box min", [-0.1, 0, -0.1])),
        link("maxEmitBox", vec3("box max", [0.1, 0, 0.1])),
    ]);

    // direction += gravity * delta
    const gravityStep = math("gravity step", MathOp.Multiply, vec3("gravity", [0, -6, 0]), add("ParticleInputBlock", "delta", [], { systemSource: SystemSource.Delta }));
    const nextDirection = math("next direction", MathOp.Add, contextual("direction", Contextual.Direction), gravityStep);
    const gravity = add("UpdateDirectionBlock", "gravity", [link("particle", shape), link("direction", nextDirection)]);

    // position += scaledDirection
    const nextPosition = math("next position", MathOp.Add, contextual("position", Contextual.Position), contextual("scaled direction", Contextual.ScaledDirection));
    const move = add("UpdatePositionBlock", "move", [link("particle", gravity), link("position", nextPosition)]);

    // color += scaledColorStep
    const nextColor = math("next color", MathOp.Add, contextual("color", Contextual.Color), contextual("color step", Contextual.ScaledColorStep));
    const fade = add("UpdateColorBlock", "fade", [link("particle", move), link("color", nextColor)]);

    add("SystemBlock", "fountain", [link("particle", fade), num("emitRate", options.emitRate ?? 300)], {
        capacity: options.capacity ?? 1500,
        blendMode: options.blendMode ?? ParticleBlendMode.Add,
        updateSpeed: options.updateSpeed ?? 0.02,
    });
    return { blocks };
}
