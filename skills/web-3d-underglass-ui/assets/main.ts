import {
    compileStyle,
    createCanvasHosts,
    defineEffect,
    mountApplicationModule,
} from "@underglass/core";
import { hasNativeSupport, install, uninstall } from "@underglass/html-in-canvas-polyfill";

const auroraBackdrop = defineEffect({
    name: "aurora-backdrop",
    parameters: {
        intensity: { min: 0, max: 1 },
    },
    geometry: "color",
    bounds: "layer",
    capabilities: ["webgpu"],
    wgsl: `
        let uv = local / max(extent, vec2f(1.0));
        let wave = 0.5 + 0.5 * sin(uv.x * 5.0 + uv.y * 3.0 + seconds * 1.4);
        let accent = vec3f(0.12, 0.55, 0.92) * (0.25 + 0.35 * wave) * parameters.x;
        return vec4f(min(color.rgb + accent, vec3f(1.0)), color.a);
    `,
});

const tactileSheen = defineEffect({
    name: "tactile-sheen",
    parameters: {
        lift: { min: 0, max: 1 },
    },
    geometry: "color",
    bounds: "layer",
    capabilities: ["webgpu"],
    wgsl: `
        let uv = local / max(extent, vec2f(1.0));
        let band = 1.0 - abs(uv.x - 0.35) * 1.4;
        let factor = 1.0 + clamp(band, 0.0, 1.0) * 0.08 * parameters.x;
        return vec4f(color.rgb * factor, color.a);
    `,
});

async function main(): Promise<void> {
    const stage = document.getElementById("stage") as HTMLElement;
    const polyfill = hasNativeSupport() ? null : install();

    let count = 0;
    const hosts = createCanvasHosts(stage);
    const controller = mountApplicationModule(
        {
            ...hosts,
            onStatusChange: (status) => {
                stage.dataset.mode = status.mode;
            },
        },
        {
            mount({ container, enroll }) {
                // Decorative backdrop layer (supports continuous WGSL effects)
                const backdrop = document.createElement("div");
                backdrop.setAttribute("drawable", "");
                backdrop.setAttribute("aria-hidden", "true");
                backdrop.setAttribute("inert", "");
                Object.assign(
                    backdrop.style,
                    compileStyle(
                        { x: 24, y: 24, width: 592, height: 432 },
                        { background: "#0f172a", borderColor: "#1e3a5f", borderWidth: 2, radius: 24 },
                        true,
                    ),
                );
                container.append(backdrop);

                // Interactive card layer (keeps native focus, clicks, and text selection)
                const card = document.createElement("section");
                card.setAttribute("drawable", "");
                Object.assign(
                    card.style,
                    compileStyle(
                        { x: 110, y: 76, width: 420, padding: 28, gap: 16, direction: "column" },
                        {
                            background: "#132038",
                            color: "#f8fafc",
                            borderColor: "#38bdf8",
                            borderWidth: 2,
                            radius: 20,
                            fontSize: 16,
                        },
                        true,
                    ),
                );

                const heading = document.createElement("h1");
                heading.textContent = "Underglass GPU UI";
                heading.style.margin = "0";
                heading.style.fontSize = "26px";

                const subtitle = document.createElement("p");
                subtitle.textContent =
                    "One live DOM tree presented through WebGPU with 3D perspective tilt and contrast-protected WGSL materials.";
                subtitle.style.margin = "0";
                subtitle.style.lineHeight = "1.45";
                subtitle.style.color = "#cbd5e1";

                const statusLine = document.createElement("div");
                statusLine.textContent = "Clicks handled natively: 0";
                statusLine.style.fontWeight = "600";
                statusLine.style.color = "#7dd3fc";

                const button = document.createElement("button");
                button.type = "button";
                button.textContent = "Pulse 3D Tilt";
                button.style.cssText =
                    "align-self: flex-start; padding: 10px 18px; border-radius: 999px; border: 1px solid #38bdf8; background: #0284c7; color: #ffffff; font-weight: 600; font-size: 15px; cursor: pointer;";

                card.append(heading, subtitle, statusLine, button);
                container.append(card);

                const releaseBackdrop = enroll({
                    id: "backdrop",
                    element: backdrop,
                    layout: { x: 24, y: 24, width: 592, height: 432 },
                    transform: {},
                    decorative: true,
                });

                const releaseCard = enroll({
                    id: "card",
                    element: card,
                    layout: { x: 110, y: 76, width: 420 },
                    transform: { tiltY: -10, tiltX: 4, perspective: 1400 },
                    origin: "center",
                });

                const onClick = () => {
                    count++;
                    statusLine.textContent = `Clicks handled natively: ${count}`;
                    controller.transition("card", {
                        keyframes: [
                            { offset: 0, tiltY: -10, tiltX: 4, perspective: 1400 },
                            { offset: 0.5, tiltY: 12, tiltX: -4, scaleX: 1.03, scaleY: 1.03, perspective: 1400 },
                            { offset: 1, tiltY: -10, tiltX: 4, perspective: 1400 },
                        ],
                        timing: { duration: 480, easing: "ease-out" },
                    });
                };
                button.addEventListener("click", onClick);

                return () => {
                    button.removeEventListener("click", onClick);
                    releaseCard();
                    releaseBackdrop();
                    card.remove();
                    backdrop.remove();
                };
            },
        },
    );

    const outcome = await controller.enable({ whenVisible: true });
    if (outcome.mode === "gpu") {
        controller.setEffects("backdrop", [
            {
                kind: "custom",
                definition: auroraBackdrop,
                parameters: { intensity: 0.85 },
                bounds: "layer",
                interaction: "decorative",
                media: "identity",
                fallback: "static",
                time: { seconds: 0, playing: true },
            },
        ]);
        controller.setMaterial("card", {
            kind: "custom",
            definition: tactileSheen,
            parameters: { lift: 0.9 },
            bounds: "layer",
            interaction: "material",
            media: "identity",
            fallback: "static",
            interior: { max: 0.04 },
        });
    }

    const dispose = async () => {
        await controller.dispose();
        hosts.remove();
        if (polyfill?.polyfilled) uninstall();
    };
    window.addEventListener("pagehide", () => void dispose(), { once: true });
}

void main();
