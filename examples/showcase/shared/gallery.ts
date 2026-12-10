import { EXAMPLES, type ExampleMeta } from "./meta.js";

const ORDER: readonly ExampleMeta["id"][] = ["studio", "compute", "html-in-canvas", "underglass"];

const VISUAL_META: Record<ExampleMeta["id"], { cls: string; tag: string; summary: string; index: number }> = {
    studio: {
        cls: "studio",
        tag: "Babylon Lite · PBR + Volumetric Fog",
        summary:
            "Procedural sky IBL with live Morning, Golden Hour, and Cobalt Dusk presets, clearcoat and brushed-brass PBR materials, PCF shadows, volumetric fog with sun shafts and dust motes, smooth interruptible hotspot camera moves, and a projected 3D callout pin.",
        index: 1,
    },
    compute: {
        cls: "compute",
        tag: "Babylon Lite · WGSL Compute",
        summary:
            "A 96×96 (9,216-vertex) surface synthesized every frame by a WebGPU compute shader into a GPU storage buffer and drawn in a single call with a custom WGSL shader—analytic normals, Fresnel rim glow, grid contours, and live parameter controls.",
        index: 2,
    },
    "html-in-canvas": {
        cls: "html",
        tag: "HTML-in-Canvas · 3D Surface",
        summary:
            "Real CSS-styled HTML telemetry rendered onto a lit, shadowed 3D console screen in Babylon Lite via createHtmlTexture and @underglass/html-in-canvas-polyfill, with live mode switches, SVG sparkline updates, and automatic native/polyfill/SVG fallback.",
        index: 3,
    },
    underglass: {
        cls: "underglass",
        tag: "Underglass · GPU-Presented UI",
        summary:
            "One live React 19 DOM tree presented through WebGPU with @underglass/react: animated WGSL aurora backdrop, contrast-protected interactive WGSL surface sheen, 3D perspective tilt choreography, native form inputs, NativeOverlay dialog, and automatic plain-DOM fallback.",
        index: 4,
    },
};

function renderGallery(): void {
    const grid = document.getElementById("showcaseGrid");
    if (!grid) return;

    grid.innerHTML = "";
    for (const id of ORDER) {
        const meta = EXAMPLES[id];
        const visual = VISUAL_META[id];
        const isSol = meta.modelId.includes("gpt");

        const card = document.createElement("article");
        card.className = "card";

        const skillsHtml = meta.skills.map((s) => `<span class="skill-chip">${s}</span>`).join("");
        const mcpHtml = meta.mcpTools.map((t) => `<span class="skill-chip mcp-chip">mcp:${t}</span>`).join("");

        card.innerHTML = `
            <div>
                <div class="card-visual ${visual.cls}">
                    <span class="badge">${visual.tag}</span>
                    <span class="model-pill ${isSol ? "sol" : ""}"><span class="dot"></span>${meta.model}</span>
                </div>
                <h2 style="margin-top: 16px">${visual.index}. ${meta.title}</h2>
                <p style="margin-top: 8px">${visual.summary}</p>
            </div>
            <div style="display: flex; flex-direction: column; gap: 12px">
                <div class="skill-chips">${skillsHtml}${mcpHtml}</div>
                <details class="prompt-details">
                    <summary>Prompt &amp; model details (<code>${meta.modelId}</code>)</summary>
                    <p class="prompt-text"></p>
                </details>
                <div class="card-footer">
                    <a class="launch-btn" href="${meta.path}">Launch Demo →</a>
                    <a class="source-link" href="${meta.sourceUrl}" target="_blank" rel="noreferrer">source ↗</a>
                </div>
            </div>
        `;

        const promptText = card.querySelector<HTMLElement>(".prompt-text");
        if (promptText) promptText.textContent = meta.prompt;

        grid.append(card);
    }
}

renderGallery();
