import { createCanvasHosts, mountCanvasApp } from "@underglass/react";
import { defineEffect, type CanvasStatus, type EffectHandle } from "@underglass/core";
import { hasNativeSupport, install, uninstall } from "@underglass/html-in-canvas-polyfill";
import { mountExampleMeta } from "../shared/meta.js";
import { App } from "./App";

const auroraBackdrop = defineEffect({
    name: "showcase-aurora",
    parameters: {
        intensity: { min: 0, max: 1 },
    },
    geometry: "color",
    bounds: "layer",
    capabilities: ["webgpu"],
    wgsl: `
        let uv = local / max(extent, vec2f(1.0));
        let ribbonA = 0.5 + 0.5 * sin(uv.x * 7.0 + uv.y * 3.2 + seconds * 0.82);
        let ribbonB = 0.5 + 0.5 * cos(uv.x * 4.1 - uv.y * 6.0 - seconds * 0.58);
        let cyan = vec3f(0.02, 0.40, 0.62) * ribbonA;
        let violet = vec3f(0.28, 0.14, 0.58) * ribbonB;
        let glow = (cyan + violet) * (0.18 + 0.34 * parameters.x);
        return vec4f(min(color.rgb + glow, vec3f(1.0)), color.a);
    `,
});

const tactileMaterial = defineEffect({
    name: "showcase-tactile-sheen",
    parameters: {
        lift: { min: 0, max: 1 },
    },
    geometry: "color",
    bounds: "layer",
    capabilities: ["webgpu"],
    wgsl: `
        let uv = local / max(extent, vec2f(1.0));
        let diagonal = clamp(1.0 - abs((uv.x + uv.y * 0.55) - 0.72) * 2.4, 0.0, 1.0);
        let pulse = 0.82 + 0.18 * sin(seconds * 0.7 + uv.x * 5.0);
        let factor = 1.0 + diagonal * pulse * parameters.x * 0.08;
        return vec4f(color.rgb * factor, color.a);
    `,
});

function publishStatus(status: Pick<CanvasStatus, "mode" | "reason">): void {
    const badge = document.getElementById("modeBadge");
    if (!badge) return;

    const capture = badge.dataset.capture ?? "capture pending";
    const mode =
        status.mode === "gpu"
            ? "GPU"
            : status.mode === "admitting"
              ? "Admitting"
              : status.mode === "disposed"
                ? "Disposed"
                : "DOM fallback";

    badge.className = `badge ${status.mode === "gpu" ? "ok" : status.mode === "dom" ? "warn" : ""}`;
    badge.textContent = `${mode} · ${capture}`;
    badge.title = `${mode} mode — ${capture}. ${status.reason}`;

    window.dispatchEvent(
        new CustomEvent("underglass-showcase-status", {
            detail: { mode: status.mode, reason: status.reason },
        }),
    );
}

async function main(): Promise<void> {
    mountExampleMeta("underglass");
    const stage = document.getElementById("stage");
    const badge = document.getElementById("modeBadge");
    if (!(stage instanceof HTMLElement) || !(badge instanceof HTMLElement)) {
        throw new Error("The Underglass showcase hosts are missing.");
    }

    const nativeCapture = hasNativeSupport();
    const polyfillStatus = nativeCapture ? null : install();
    const captureLabel = nativeCapture
        ? "native HTML-in-Canvas"
        : polyfillStatus?.polyfilled
          ? "HTML-in-Canvas polyfill"
          : "HTML-in-Canvas unavailable";

    badge.dataset.capture = captureLabel;

    const hosts = createCanvasHosts(stage);
    let auroraHandle: EffectHandle | null = null;
    const controller = mountCanvasApp(
        {
            ...hosts,
            onStatusChange: publishStatus,
        },
        <App
            captureLabel={captureLabel}
            onAuroraIntensity={(intensity) => auroraHandle?.update([{ intensity }])}
        />,
    );

    const outcome = await controller.enable({ whenVisible: true });
    publishStatus(outcome);

    if (outcome.mode === "gpu") {
        auroraHandle = controller.setEffects("backdrop", [
            {
                kind: "custom",
                definition: auroraBackdrop,
                parameters: { intensity: 0.78 },
                bounds: "layer",
                interaction: "decorative",
                media: "identity",
                fallback: "static",
                time: { seconds: 0, playing: true },
            },
        ]);

        for (const id of ["deck", "telemetry", "notes"]) {
            controller.setMaterial(id, {
                kind: "custom",
                definition: tactileMaterial,
                parameters: { lift: 0.9 },
                bounds: "layer",
                interaction: "material",
                media: "identity",
                fallback: "static",
                interior: { max: 0.04 },
            });
        }
    }

    let disposing = false;
    const dispose = async (): Promise<void> => {
        if (disposing) return;
        disposing = true;
        await controller.dispose();
        hosts.remove();
        if (polyfillStatus?.polyfilled) uninstall();
    };

    window.addEventListener("pagehide", () => void dispose(), { once: true });
}

void main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    publishStatus({ mode: "dom", reason: message });
    console.error(error);
});
