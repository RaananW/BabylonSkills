import { createCanvasHosts, mountCanvasApp, type CanvasStatus } from "@underglass/react";
import { install, uninstall, type PolyfillStatus } from "@underglass/html-in-canvas-polyfill";
import { mountExampleMeta } from "../shared/meta.js";
import { App, PRESENTATION_EVENT, type PresentationDetail } from "./App.js";

try {
    mountExampleMeta("underglass");
} catch (error) {
    console.warn("Showcase metadata could not be mounted.", error);
}

function requireElement<T extends Element>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`Missing showcase element: ${selector}`);
    return element;
}

const stage = requireElement<HTMLElement>("#underglass-stage");
const modeBadge = requireElement<HTMLElement>("#mode-badge");

let polyfillStatus: PolyfillStatus;

try {
    // install() is a no-op when the browser supports HTML-in-Canvas natively and returns the true status.
    polyfillStatus = install();
} catch (error) {
    console.warn("HTML-in-Canvas polyfill installation failed; keeping the ordinary DOM.", error);
    polyfillStatus = {
        native: false,
        polyfilled: false,
        version: "unavailable",
        limitations: ["The polyfill could not be installed in this browser."],
    };
}

const implementation = polyfillStatus.native
    ? "native HTML-in-Canvas"
    : polyfillStatus.polyfilled
      ? `HTML-in-Canvas polyfill ${polyfillStatus.version}`
      : "plain DOM fallback";

function publishPresentation(status: Pick<CanvasStatus, "mode" | "reason">): void {
    const detail: PresentationDetail = {
        mode: status.mode,
        reason: status.reason,
        htmlInCanvas: implementation,
    };

    stage.dataset.mode = status.mode;
    modeBadge.classList.toggle("ok", status.mode === "gpu");
    modeBadge.classList.toggle("warn", status.mode !== "gpu");
    modeBadge.textContent =
        status.mode === "gpu"
            ? polyfillStatus.native
                ? "GPU · native HTML-in-Canvas"
                : "GPU · polyfill"
            : status.mode === "admitting"
              ? "GPU check…"
              : "DOM fallback";
    modeBadge.title = `${implementation}: ${status.reason}`;

    window.dispatchEvent(new CustomEvent(PRESENTATION_EVENT, { detail }));
}

const hosts = createCanvasHosts(stage);
const controller = mountCanvasApp(
    {
        ...hosts,
        budgets: { layers: 8, pixels: 8_000_000 },
        onStatusChange: publishPresentation,
    },
    <App htmlInCanvas={implementation} />,
);

let disposed = false;

async function teardown(): Promise<void> {
    if (disposed) return;
    disposed = true;
    await controller.dispose();
    hosts.remove();
    if (polyfillStatus.polyfilled) uninstall();
}

window.addEventListener("pagehide", () => void teardown(), { once: true });

void controller.enable({ whenVisible: true }).then((outcome) => {
    publishPresentation(outcome);
});
