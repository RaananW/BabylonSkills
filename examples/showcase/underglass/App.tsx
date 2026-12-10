import { useEffect, useRef, useState, type FormEvent } from "react";
import { NativeOverlay, Surface, useGPUHost } from "@underglass/react";
import type { Transform } from "@underglass/core";

type PresetName = "flat" | "angled" | "dramatic";
type SurfaceId = "deck" | "telemetry" | "notes";

interface ShowcaseStatus {
    mode: "dom" | "admitting" | "gpu" | "disposed";
    reason: string;
}

interface AppProps {
    captureLabel: string;
    onAuroraIntensity(value: number): void;
}

type CardTransforms = Record<SurfaceId, Transform>;

const PRESETS: Record<PresetName, CardTransforms> = {
    flat: {
        deck: { tiltX: 0, tiltY: 0, perspective: 1500 },
        telemetry: { tiltX: 0, tiltY: 0, perspective: 1500 },
        notes: { tiltX: 0, tiltY: 0, perspective: 1500 },
    },
    angled: {
        deck: { tiltX: 2, tiltY: -7, perspective: 1450 },
        telemetry: { tiltX: -2, tiltY: 6, perspective: 1450 },
        notes: { tiltX: 3, tiltY: 4, perspective: 1450 },
    },
    dramatic: {
        deck: { tiltX: 6, tiltY: -15, perspective: 1050 },
        telemetry: { tiltX: -7, tiltY: 13, perspective: 1050 },
        notes: { tiltX: 8, tiltY: 10, perspective: 1050 },
    },
};

const CARD_IDS: SurfaceId[] = ["deck", "telemetry", "notes"];

export function App({ captureLabel, onAuroraIntensity }: AppProps) {
    const controller = useGPUHost();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [preset, setPreset] = useState<PresetName>("angled");
    const [transforms, setTransforms] = useState<CardTransforms>(PRESETS.angled);
    const [aurora, setAurora] = useState(0.78);
    const [operatorNote, setOperatorNote] = useState("Native controls, GPU composition.");
    const [announceChanges, setAnnounceChanges] = useState(true);
    const [pinDiagnostics, setPinDiagnostics] = useState(true);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [waveCount, setWaveCount] = useState(0);
    const [runtimeStatus, setRuntimeStatus] = useState<ShowcaseStatus>({
        mode: "dom",
        reason: "Mounted as ordinary DOM before GPU admission.",
    });

    useEffect(() => {
        const onStatus = (event: Event) => {
            const detail = (event as CustomEvent<ShowcaseStatus>).detail;
            if (detail) setRuntimeStatus(detail);
        };
        window.addEventListener("underglass-showcase-status", onStatus);
        return () => window.removeEventListener("underglass-showcase-status", onStatus);
    }, []);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (dialogOpen && !dialog.open) dialog.showModal();
        if (!dialogOpen && dialog.open) dialog.close();
    }, [dialogOpen]);

    const applyPreset = (nextPreset: PresetName) => {
        const next = PRESETS[nextPreset];
        controller.transitionGroup(
            CARD_IDS.map((id) => ({
                id,
                motion: {
                    keyframes: [
                        { offset: 0, ...transforms[id] },
                        { offset: 1, ...next[id] },
                    ],
                    timing: { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
                },
            })),
            34,
        );
        setPreset(nextPreset);
        setTransforms(next);
    };

    const playWave = () => {
        controller.transitionGroup(
            CARD_IDS.map((id, index) => {
                const resting = transforms[id];
                const direction = index === 1 ? -1 : 1;
                return {
                    id,
                    motion: {
                        keyframes: [
                            { offset: 0, ...resting },
                            {
                                offset: 0.46,
                                ...resting,
                                tiltX: (resting.tiltX ?? 0) - 7 * direction,
                                tiltY: (resting.tiltY ?? 0) + 10 * direction,
                                scaleX: 1.025,
                                scaleY: 1.025,
                            },
                            { offset: 1, ...resting },
                        ],
                        timing: { duration: 720, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
                    },
                };
            }),
            115,
        );
        setWaveCount((count) => count + 1);
    };

    const updateAurora = (value: number) => {
        setAurora(value);
        onAuroraIntensity(value);
    };

    const submitNote = (event: FormEvent) => {
        event.preventDefault();
        setDialogOpen(true);
    };

    const statusMode =
        runtimeStatus.mode === "gpu"
            ? "GPU presenting"
            : runtimeStatus.mode === "admitting"
              ? "GPU admission"
              : "Plain DOM";

    return (
        <>
            <Surface
                id="backdrop"
                decorative
                className="backdrop-surface"
                layout={{ x: 0, y: 0, width: 980, height: 610 }}
                appearance={{
                    background: "#07111f",
                    borderColor: "rgba(56, 189, 248, 0.24)",
                    borderWidth: 1,
                    radius: 26,
                }}
            />

            <Surface
                id="deck"
                className="surface-card"
                origin="center"
                layout={{ x: 38, y: 46, width: 286, height: 518, padding: 22, gap: 17, direction: "column" }}
                appearance={{
                    background: "#101e33",
                    color: "#f8fafc",
                    borderColor: "rgba(56, 189, 248, 0.44)",
                    borderWidth: 1,
                    radius: 18,
                    fontSize: 14,
                }}
                transform={transforms.deck}
            >
                <p className="card-kicker">Control Deck</p>
                <h1 className="card-title">One DOM tree.<br />GPU presence.</h1>
                <p className="card-copy">
                    Change perspective without surrendering focus, typing, selection, or native hit testing.
                </p>

                <div className="control-stack">
                    <div className="control-label">
                        <span>Perspective preset</span>
                        <div className="segment-group" role="group" aria-label="Perspective tilt preset">
                            {(["flat", "angled", "dramatic"] as const).map((name) => (
                                <button
                                    className="segment"
                                    type="button"
                                    aria-pressed={preset === name}
                                    onClick={() => applyPreset(name)}
                                    key={name}
                                >
                                    {name[0].toUpperCase() + name.slice(1)}
                                </button>
                            ))}
                        </div>
                    </div>

                    <label className="control-label">
                        <span className="slider-row">
                            <span>Aurora intensity</span>
                            <output className="mono-value">{aurora.toFixed(2)}</output>
                        </span>
                        <input
                            className="aurora-slider"
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={aurora}
                            onChange={(event) => updateAurora(Number(event.currentTarget.value))}
                        />
                    </label>

                    <button className="action-button" type="button" onClick={playWave}>
                        Run staggered surface wave
                    </button>
                </div>

                <div className="mini-status" aria-live={announceChanges ? "polite" : "off"}>
                    <span>Presentation</span><strong>{statusMode}</strong>
                    <span>Capture</span><strong>{captureLabel}</strong>
                    <span>Wave runs</span><strong>{waveCount}</strong>
                </div>
            </Surface>

            <Surface
                id="telemetry"
                className="surface-card"
                origin="center"
                layout={{ x: 346, y: 46, width: 594, height: 244, padding: 20, gap: 13, direction: "column" }}
                appearance={{
                    background: "#111b31",
                    color: "#f8fafc",
                    borderColor: "rgba(129, 140, 248, 0.45)",
                    borderWidth: 1,
                    radius: 18,
                    fontSize: 14,
                }}
                transform={transforms.telemetry}
            >
                <div className="slider-row">
                    <div>
                        <p className="card-kicker">Live WGSL &amp; Tilt Telemetry</p>
                        <h2 className="card-title">Contrast stays protected.</h2>
                    </div>
                    <span className={`badge ${runtimeStatus.mode === "gpu" ? "ok" : "warn"}`}>{statusMode}</span>
                </div>

                <div className="telemetry-grid">
                    <pre className="shader-code">{`let wave = sin(uv.x * 8.0 + seconds);
let lift = 1.0 + parameters.x * wave;
return vec4f(color.rgb * lift, color.a);

interaction: "material"
interior.max: 0.04`}</pre>

                    <div className="meter-list">
                        <div className="meter">
                            <span>Aurora signal · {Math.round(aurora * 100)}%</span>
                            <div className="meter-track"><div className="meter-fill" style={{ width: `${aurora * 100}%` }} /></div>
                        </div>
                        <div className="meter">
                            <span>Tilt Y · {Math.abs(transforms.telemetry.tiltY ?? 0)}°</span>
                            <div className="meter-track">
                                <div
                                    className="meter-fill"
                                    style={{ width: `${Math.min(100, Math.abs(transforms.telemetry.tiltY ?? 0) * 6.5)}%` }}
                                />
                            </div>
                        </div>
                        <div className="meter">
                            <span>Native interaction · 100%</span>
                            <div className="meter-track"><div className="meter-fill" style={{ width: "100%" }} /></div>
                        </div>
                        <p className="selectable" title={runtimeStatus.reason}>
                            Runtime: {runtimeStatus.reason}
                        </p>
                    </div>
                </div>
            </Surface>

            <Surface
                id="notes"
                className="surface-card"
                origin="center"
                layout={{ x: 346, y: 310, width: 594, height: 254, padding: 20, gap: 12, direction: "column" }}
                appearance={{
                    background: "#151d30",
                    color: "#f8fafc",
                    borderColor: "rgba(52, 211, 153, 0.34)",
                    borderWidth: 1,
                    radius: 18,
                    fontSize: 14,
                }}
                transform={transforms.notes}
            >
                <div>
                    <p className="card-kicker">Native Form &amp; Notes</p>
                    <h2 className="card-title">The controls are still HTML.</h2>
                </div>

                <form className="notes-form" onSubmit={submitNote}>
                    <div className="control-stack">
                        <label className="control-label">
                            <span>Operator note · {operatorNote.length} chars</span>
                            <input
                                className="text-input"
                                type="text"
                                value={operatorNote}
                                onChange={(event) => setOperatorNote(event.currentTarget.value)}
                                autoComplete="off"
                            />
                        </label>
                        <button className="action-button" type="submit">Open NativeOverlay dialog</button>
                    </div>

                    <div className="check-list">
                        <label className="check-row">
                            <input
                                type="checkbox"
                                checked={announceChanges}
                                onChange={(event) => setAnnounceChanges(event.currentTarget.checked)}
                            />
                            Announce mode changes
                        </label>
                        <label className="check-row">
                            <input
                                type="checkbox"
                                checked={pinDiagnostics}
                                onChange={(event) => setPinDiagnostics(event.currentTarget.checked)}
                            />
                            Pin diagnostics
                        </label>
                        <p className="selectable">
                            Select and copy this sentence: the browser still owns every glyph, caret, checkbox, and
                            click target.
                        </p>
                        {pinDiagnostics && <span className="mono-value">DOM selection enabled</span>}
                    </div>
                </form>
            </Surface>

            <NativeOverlay>
                <dialog
                    ref={dialogRef}
                    className="native-dialog"
                    onClose={() => setDialogOpen(false)}
                    onCancel={() => setDialogOpen(false)}
                >
                    <p className="card-kicker">NativeOverlay</p>
                    <h2>Real modal, outside capture</h2>
                    <p>
                        “{operatorNote || "No note entered."}” remains a native dialog with browser focus management,
                        keyboard handling, and accessibility semantics.
                    </p>
                    <form method="dialog">
                        <button className="dialog-button" type="submit">Close dialog</button>
                    </form>
                </dialog>
            </NativeOverlay>
        </>
    );
}
