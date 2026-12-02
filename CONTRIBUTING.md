# Contributing

## Add or change a skill

1. Create `skills/<name>/SKILL.md`. Name it `lite-*` for Babylon Lite, `babylonjs-*` for
   Babylon.js, or without a prefix when it covers both engines.
2. Start from this frontmatter:

   ```yaml
   ---
   name: lite-example
   description: What the skill covers, with the keywords people use. Use when <the situations that should trigger it>.
   license: Apache-2.0
   metadata:
     engine: lite                      # lite | babylonjs | both
     babylon-lite: ">=1.43.0 <1.44.0"  # versions you verified against (babylonjs: for Babylon.js)
     last-verified: "2026-12-02"
   ---
   ```

3. Write imperative, tool-neutral Markdown. Don't mention specific agents, tool names or slash
   commands. Refer to other skills by name in backticks, not by link.
4. Verify every API against `node_modules/@babylonjs/lite/index.d.ts` or `@babylonjs/core`. Don't
   rely on docs or memory, because both lag behind the packages.
5. Run `pnpm check`.

## Code blocks

- `ts` blocks are compiled as standalone ES modules. Include imports, and wrap startup code in
  `async function main()`.
- `ts no-check` marks an intentional fragment. It skips compilation but still runs the forbidden-API
  scan.
- `ts foreign` marks code that isn't Babylon code, such as three.js source being ported. It skips
  both checks. Use it only in porting skills.
- `engine=babylonjs` or `engine=lite` sets the engine of a block in a skill that covers both.
- Prefer a complete, runnable file in `assets/` over a long block. Asset `.ts` files are compiled too.

## Bumping an engine version

1. `pnpm add -Dw @babylonjs/lite@<exact>` (or `@babylonjs/core`).
2. `pnpm gen:api-index && pnpm build:adapters`.
3. `pnpm check`. Lint fails for every skill whose verified range excludes the new version. Re-check
   those skills, fix any snippets, then widen the range and update `last-verified`.

## Generated files

Don't edit these by hand. CI fails when they drift:
`skills/lite-api-reference/references/*`, `skills/choose-babylon-engine/references/lite-feature-status.md`,
`plugin.json`, `.claude-plugin/*`, `.github/plugin/marketplace.json`, `gemini-extension.json`,
`GEMINI.md`, `llms.txt`, `llms-full.txt`, and the skill table in `README.md`.
