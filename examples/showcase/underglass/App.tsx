import {
    NativeOverlay,
    defineEffect,
    useGPUHost,
    useSurfaceRef,
    type EffectHandle,
    type MaterialHandle,
    type Transform,
} from "@underglass/react";
import { useEffect, useRef, useState } from "react";

export const PRESENTATION_EVENT = "underglass:presentation";

export interface PresentationDetail {
    mode: "dom" | "admitting" | "gpu" | "disposed";
    reason: string;
    htmlInCanvas: string;
}

type Preset = "flat" | "angled" | "dramatic";

const CARD_IDS = ["summary", "controls", "signals", "operator"] as const;
type CardId = (typeof CARD_IDS)[number];

const PRESETS: Record<Preset, Record<CardId, Transform>> = {
    flat: {
        summary: { tiltX: 0, tiltY: 0, perspective: 1600 },
        controls: { tiltX: 0, tiltY: 0, perspective: 1600 },
        signals: { tiltX: 0, tiltY: 0, perspective: 1600 },
        operator: { tiltX: 0, tiltY: 0, perspective: 1600 },
    },
    angled: {
        summary: { tiltX: 3, tiltY: -7, perspective: 1450 },
        controls: { tiltX: 2, tiltY: 7, perspective: 1450 },
        signals: { tiltX: -2, tiltY: -6, perspective: 1500 },
        operator: { tiltX: -3, tiltY: 6, perspective: 1500 },
    },
    dramatic: {
        summary: { tiltX: 7, tiltY: -15, perspective: 1050 },
        controls: { tiltX: 6, tiltY: 15, perspective: 1050 },
        signals: { tiltX: -7, tiltY: -13, perspective: 1100 },
        operator: { tiltX: -8, tiltY: 13, perspective: 1100 },
    },
};

const auroraEffect = defineEffect({
    name: "aurora-flow",
    parameters: {
        intensity: { min: 0, max: 1 },
    },
    geometry: "color",
    bounds: "layer",
    capabilities: ["webgpu"],
    wgsl: `
        let uv = local / max(extent, vec2f(1.0));
        let intensity = parameters.x;
        let sweep = uv.y - (0.50 + 0.11 * sin(uv.x * 5.5 + seconds * 0.42));
        let ribbon = exp(-abs(sweep) * (8.0 + intensity * 12.0));
        let shimmer = 0.55 + 0.45 * sin(uv.x * 12.0 - seconds * 0.85 + uv.y * 4.0);
        let hue = mix(
            vec3f(0.27, 0.12, 0.72),
            vec3f(0.08, 0.82, 0.68),
            0.5 + 0.5 * sin(uv.x * 3.2 + seconds * 0.18)
        );
        let glow = hue * ribbon * (0.35 + intensity * 0.9) * (0.72 + 0.28 * shimmer);
        let deep = vec3f(0.018, 0.027, 0.075)
            + vec3f(0.04, 0.02, 0.11) * (0.5 + 0.5 * sin(uv.x * 2.0 - seconds * 0.1));
        return vec4f(max(color.rgb * 0.42 + deep + glow, vec3f(0.0)), color.a);
    `,
});

const cardSheen = defineEffect({
    name: "card-sheen",
    parameters: {
        strength: { min: 0, max: 1 },
    },
    geometry: "color",
    bounds: "layer",
    capabilities: ["webgpu"],
    wgsl: `
        let uv = local / max(extent, vec2f(1.0));
        let diagonal = uv.x + uv.y * 0.35;
        let band = smoothstep(0.10, 0.45, diagonal)
            * (1.0 - smoothstep(0.45, 0.80, diagonal));
        let edge = smoothstep(0.0, 0.08, uv.y)
            * (1.0 - smoothstep(0.88, 1.0, uv.y));
        let boost = 1.0 + parameters.x * (0.012 + band * 0.045 + edge * 0.012);
        return vec4f(color.rgb * boost, color.a);
    `,
});

const INITIAL_PRESENTATION: PresentationDetail = {
    mode: "dom",
    reason: "The dashboard starts as ordinary HTML before GPU admission.",
    htmlInCanvas: "plain DOM fallback",
};

export function App({ htmlInCanvas }: { htmlInCanvas: string }) {
    const gpu = useGPUHost();
    const auroraRef = useSurfaceRef<HTMLDivElement>({
        id: "aurora",
        decorative: true,
        origin: "center",
    });
    const summaryRef = useSurfaceRef<HTMLElement>({ id: "summary", origin: "center" });
    const controlsRef = useSurfaceRef<HTMLElement>({ id: "controls", origin: "center" });
    const signalsRef = useSurfaceRef<HTMLElement>({ id: "signals", origin: "center" });
    const operatorRef = useSurfaceRef<HTMLElement>({ id: "operator", origin: "center" });

    const dialogRef = useRef<HTMLDialogElement>(null);
    const auroraHandleRef = useRef<EffectHandle | null>(null);
    const intensityRef = useRef(0.72);
    const [presentation, setPresentation] = useState<PresentationDetail>({
        ...INITIAL_PRESENTATION,
        htmlInCanvas,
    });
    const [preset, setPreset] = useState<Preset>("angled");
    const [auroraIntensity, setAuroraIntensity] = useState(0.72);
    const [note, setNote] = useState("");
    const [checks, setChecks] = useState({
        nativeFocus: true,
        semanticAlerts: true,
        reducedMotion: false,
    });

    const presetRef = useRef<Preset>("angled");

    useEffect(() => {
        const materialHandles: MaterialHandle[] = [];
        let gpuConfigured = false;

        function configureGpuPresentation(): void {
            if (gpuConfigured) return;
            gpuConfigured = true;

            for (const id of CARD_IDS) {
                gpu.setTransform(id, PRESETS[presetRef.current][id]);
                materialHandles.push(
                    gpu.setMaterial(id, {
                        kind: "custom",
                        definition: cardSheen,
                        parameters: { strength: 0.7 },
                        bounds: "layer",
                        interaction: "material",
                        media: "identity",
                        fallback: "static",
                        interior: { max: 0.035 },
                    }),
                );
            }

            const existing = auroraHandleRef.current;
            if (!existing?.state().active) {
                existing?.dispose();
                const handle = gpu.setEffects("aurora", [
                    {
                        kind: "custom",
                        definition: auroraEffect,
                        parameters: { intensity: intensityRef.current },
                        bounds: "layer",
                        interaction: "decorative",
                        media: "identity",
                        fallback: "static",
                        time: { seconds: 0, playing: true },
                    },
                ]);
                auroraHandleRef.current = handle;
                void handle.finished.then(() => {
                    if (auroraHandleRef.current === handle) auroraHandleRef.current = null;
                });
            }
        }

        function onPresentation(event: Event): void {
            const detail = (event as CustomEvent<PresentationDetail>).detail;
            setPresentation(detail);
            if (detail.mode === "gpu") configureGpuPresentation();
        }

        window.addEventListener(PRESENTATION_EVENT, onPresentation);

        return () => {
            window.removeEventListener(PRESENTATION_EVENT, onPresentation);
            for (const handle of materialHandles) handle.dispose();
            auroraHandleRef.current?.dispose();
            auroraHandleRef.current = null;
        };
    }, [gpu]);

    useEffect(() => {
        intensityRef.current = auroraIntensity;
        const handle = auroraHandleRef.current;
        if (handle?.state().active) {
            handle.update([{ intensity: auroraIntensity }]);
        }
    }, [auroraIntensity]);

    function choosePreset(next: Preset): void {
        if (next === preset) return;
        presetRef.current = next;

        gpu.transitionGroup(
            CARD_IDS.map((id) => ({
                id,
                motion: {
                    keyframes: [
                        { offset: 0, ...PRESETS[preset][id] },
                        { offset: 1, ...PRESETS[next][id] },
                    ],
                    timing: {
                        duration: 520,
                        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                    },
                },
            })),
            45,
        );
        setPreset(next);
    }

    function runTiltWave(): void {
        gpu.transitionGroup(
            CARD_IDS.map((id, index) => {
                const base = PRESETS[preset][id];
                const direction = index % 2 === 0 ? 1 : -1;

                return {
                    id,
                    motion: {
                        keyframes: [
                            { offset: 0, ...base },
                            {
                                offset: 0.46,
                                ...base,
                                tiltX: (base.tiltX ?? 0) - 7,
                                tiltY: (base.tiltY ?? 0) + direction * 11,
                                scaleX: 1.025,
                                scaleY: 1.025,
                            },
                            { offset: 1, ...base },
                        ],
                        timing: {
                            duration: checks.reducedMotion ? 1 : 760,
                            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                        },
                    },
                };
            }),
            checks.reducedMotion ? 0 : 90,
        );
    }

    function toggleCheck(key: keyof typeof checks): void {
        setChecks((current) => ({ ...current, [key]: !current[key] }));
    }

    function openNoteDialog(): void {
        dialogRef.current?.showModal();
    }

    const isGpu = presentation.mode === "gpu";

    return (
        <>
            <div ref={auroraRef} className="aurora-layer" aria-hidden="true" inert />

            <section ref={summaryRef} className="ug-card card-summary" aria-labelledby="summary-title">
                <p className="card-kicker">Orbital operations · live</p>
                <div className="card-title-row">
                    <h1 id="summary-title">One DOM. GPU presence.</h1>
                    <span
                        className={`mode-chip${isGpu ? " is-gpu" : ""}`}
                        title={`${presentation.htmlInCanvas}. ${presentation.reason}`}
                    >
                        {isGpu ? "GPU presented" : "DOM fallback"}
                    </span>
                </div>
                <p className="selectable-copy">
                    Select this sentence, tab through every control, or use your screen reader. The original
                    React elements stay authoritative while Underglass presents those same pixels through
                    WebGPU.
                </p>
                <div className="metric-grid" aria-label="Live dashboard metrics">
                    <div className="metric">
                        <strong>99.98%</strong>
                        <span>Uplink</span>
                    </div>
                    <div className="metric">
                        <strong>18 ms</strong>
                        <span>Latency</span>
                    </div>
                    <div className="metric">
                        <strong>04</strong>
                        <span>Live nodes</span>
                    </div>
                </div>
            </section>

            <section ref={controlsRef} className="ug-card card-controls" aria-labelledby="controls-title">
                <p className="card-kicker">Presentation lab</p>
                <h2 id="controls-title">Shape the glass</h2>
                <div className="preset-group" aria-label="Perspective preset">
                    {(["flat", "angled", "dramatic"] as const).map((value) => (
                        <button
                            key={value}
                            type="button"
                            className="preset-button"
                            aria-pressed={preset === value}
                            onClick={() => choosePreset(value)}
                        >
                            {value[0].toUpperCase() + value.slice(1)}
                        </button>
                    ))}
                </div>
                <label className="control-label" htmlFor="aurora-intensity">
                    Aurora intensity
                    <output htmlFor="aurora-intensity">{Math.round(auroraIntensity * 100)}%</output>
                </label>
                <input
                    id="aurora-intensity"
                    className="ug-slider"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={auroraIntensity}
                    onChange={(event) => setAuroraIntensity(event.currentTarget.valueAsNumber)}
                />
                <button type="button" className="ug-button primary" onClick={runTiltWave}>
                    Run staggered tilt wave
                </button>
                <p className="card-copy">
                    The card sheen is a contrast-clamped shader material: it relights pixels in place
                    without displacing text or hit targets.
                </p>
            </section>

            <section ref={signalsRef} className="ug-card card-signals" aria-labelledby="signals-title">
                <div className="card-title-row">
                    <div>
                        <p className="card-kicker">Signal health</p>
                        <h2 id="signals-title">Native controls</h2>
                    </div>
                    <span className="micro-chip">A11y online</span>
                </div>
                <div className="check-list">
                    <label className="check-row">
                        <input
                            type="checkbox"
                            checked={checks.nativeFocus}
                            onChange={() => toggleCheck("nativeFocus")}
                        />
                        Preserve native keyboard focus
                    </label>
                    <label className="check-row">
                        <input
                            type="checkbox"
                            checked={checks.semanticAlerts}
                            onChange={() => toggleCheck("semanticAlerts")}
                        />
                        Announce semantic alerts
                    </label>
                    <label className="check-row">
                        <input
                            type="checkbox"
                            checked={checks.reducedMotion}
                            onChange={() => toggleCheck("reducedMotion")}
                        />
                        Minimize the manual tilt wave
                    </label>
                </div>
                <div className="signal-row">
                    <span>GPU capture</span>
                    <span className="signal-track">
                        <span className="signal-fill" style={{ width: isGpu ? "94%" : "12%" }} />
                    </span>
                    <output>{isGpu ? "94" : "12"}</output>
                </div>
                <div className="signal-row">
                    <span>DOM fidelity</span>
                    <span className="signal-track">
                        <span className="signal-fill" style={{ width: "100%" }} />
                    </span>
                    <output>100</output>
                </div>
            </section>

            <section ref={operatorRef} className="ug-card card-operator" aria-labelledby="operator-title">
                <div className="card-title-row">
                    <div>
                        <p className="card-kicker">Operator channel</p>
                        <h2 id="operator-title">Live note</h2>
                    </div>
                    <span className="micro-chip">{htmlInCanvas}</span>
                </div>
                <p className="card-copy">
                    Type normally—the input, selection, caret, IME, validation, and React state all belong
                    to this original element.
                </p>
                <div className="note-form">
                    <input
                        className="ug-input"
                        type="text"
                        value={note}
                        onChange={(event) => setNote(event.currentTarget.value)}
                        placeholder="Add an operator note…"
                        aria-label="Operator note"
                    />
                    <button type="button" className="ug-button" onClick={openNoteDialog}>
                        Review
                    </button>
                </div>
                <p className="note-preview" aria-live="polite">
                    {note}
                </p>
            </section>

            <NativeOverlay>
                <dialog
                    ref={dialogRef}
                    className="native-dialog"
                    aria-labelledby="note-dialog-title"
                    aria-describedby="note-dialog-description"
                >
                    <div className="dialog-body">
                        <p className="card-kicker">Native top layer</p>
                        <h2 id="note-dialog-title">Review operator note</h2>
                        <p id="note-dialog-description">
                            This accessible modal is portaled outside the captured canvas tree, preserving
                            browser focus trapping, Escape handling, and top-layer semantics.
                        </p>
                        <div className="dialog-note">{note || "No operator note has been entered yet."}</div>
                        <form method="dialog" className="dialog-actions">
                            <button type="submit" className="ug-button primary">
                                Return to dashboard
                            </button>
                        </form>
                    </div>
                </dialog>
            </NativeOverlay>
        </>
    );
}
