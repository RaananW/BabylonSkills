import type { ApiIndex } from "./api-index.ts";

export interface FeatureProbe {
    feature: string;
    /** Exact export names; the feature is available when any of them exists. */
    lite: string[];
    /** True when the feature is intentionally out of scope for Lite. */
    byDesign?: boolean;
    babylonjs: string;
}

export type FeatureStatus = "available" | "not-found" | "by-design";

export interface FeatureResult {
    probe: FeatureProbe;
    status: FeatureStatus;
    found: string[];
}

export function evaluateProbes(index: ApiIndex, probes: readonly FeatureProbe[]): FeatureResult[] {
    const names = new Set(index.entries.map((e) => e.name));
    return probes.map((probe) => {
        const found = probe.lite.filter((name) => names.has(name));
        const status: FeatureStatus = found.length ? "available" : probe.byDesign ? "by-design" : "not-found";
        return { probe, status, found };
    });
}

const STATUS_LABEL: Record<FeatureStatus, string> = {
    available: "Available",
    "not-found": "No Lite API found",
    "by-design": "Not planned (by design)",
};

export function renderFeatureStatusMarkdown(index: ApiIndex, results: readonly FeatureResult[]): string {
    let md = `# Babylon Lite feature status\n\n<!-- Generated from ${index.packageName}@${index.version} and config/feature-probes.json by tools/gen-api-index.ts. Do not edit. -->\n\n`;
    md += `Checked against the public exports of \`${index.packageName}@${index.version}\`. "Available" means the listed export exists; read its signature in the \`lite-api-reference\` skill before relying on it. "No Lite API found" means none of the probed export names exist in this version, so search the installed package before concluding the feature is missing.\n\n`;
    md += "| Feature | Lite status | Lite exports | Babylon.js equivalent |\n|---|---|---|---|\n";
    for (const { probe, status, found } of results) {
        const exportsCell = found.length ? found.map((n) => `\`${n}\``).join(", ") : "—";
        md += `| ${probe.feature} | ${STATUS_LABEL[status]} | ${exportsCell} | ${probe.babylonjs} |\n`;
    }
    return md;
}
