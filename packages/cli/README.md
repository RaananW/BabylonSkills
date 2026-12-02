# babylon-skills CLI

Installs the Babylon Agent Skills into the folders your coding agent reads skills from. The package ships
a copy of [`skills/`](../../skills/), so it works offline and needs only Node.js 20 or later. It has no
runtime dependencies.

> **Provisional.** The package name comes from `packages.cli` in
> [`config/project.json`](../../config/project.json) and isn't published to npm yet. Until it is, build and
> run it from a clone (see [Develop](#develop)).

```bash
npx babylon-skills install                       # every skill, for every supported tool, in this project
npx babylon-skills install --target copilot      # .github/skills only
npx babylon-skills install --scope user --only "lite-*"
npx babylon-skills list
npx babylon-skills update
npx babylon-skills uninstall
```

## Commands

| Command | What it does |
|---|---|
| `install` | Copies whole skill folders into each target's skill folder and records them in a manifest. |
| `update` | Re-installs the skills the manifest lists from the version you're running. Skills that are no longer shipped are removed. |
| `uninstall` | Removes only files the manifest records. Files you added are never touched. |
| `list` | Shows the bundled skills with their engine and description. |
| `mcp` | Prints the MCP server config for a tool, or merges it into the tool's config file with `--write`. |

## Options

| Option | Default | Meaning |
|---|---|---|
| `--target <t,...>` | `all` | `copilot`, `claude`, `codex`, `cursor`, `gemini`, `agents` (any other tool that reads `.agents/skills`) or `all`. |
| `--scope project\|user` | `project` | `project` writes under `--dir`; `user` writes under your home directory. |
| `--dir <path>` | current directory | Project root for `--scope project`. |
| `--only <glob,...>` | all skills | Skill names or globs such as `lite-*`. `babylon-core-rules` is always included, because every other skill assumes its rules. With `update` and `uninstall`, limits which installed skills are touched. |
| `--dry-run` | off | Print what would change without writing anything. |
| `--force` | off | Overwrite or delete files you changed since they were installed. |
| `--write` | off | `mcp` only: merge the server into the config file. |

`update` and `uninstall` act on every skill folder in the scope that holds a manifest. Pass `--target` to
limit them to the folders `install --target` would use.

## Where skills go

Each tool reads skills from these folders, according to its documentation (checked 2026-12-02):

| Target | Project folders | User folders |
|---|---|---|
| `copilot` (Copilot CLI, cloud agent, VS Code) | `.github/skills`, `.claude/skills`, `.agents/skills` | `~/.copilot/skills`, `~/.agents/skills` |
| `claude` (Claude Code) | `.claude/skills` | `~/.claude/skills` |
| `codex` (OpenAI Codex) | `.agents/skills` | `~/.agents/skills` |
| `cursor` | `.agents/skills`, `.cursor/skills`, `.claude/skills` | `~/.agents/skills`, `~/.cursor/skills`, `~/.claude/skills` |
| `gemini` (Gemini CLI) | `.agents/skills`, `.gemini/skills` | `~/.agents/skills`, `~/.gemini/skills` |
| `agents` | `.agents/skills` | `~/.agents/skills` |

The installer writes one copy per folder and reuses a folder when another selected tool already reads it,
because a tool that finds the same skill in two folders may list it twice. For example, `--target all`
writes `.claude/skills` (Claude Code, Copilot, Cursor) and `.agents/skills` (Codex, Gemini CLI, others),
and `--target copilot` alone writes `.github/skills`. The table above is in
[`src/targets.ts`](src/targets.ts).

## Your changes are safe

Each skill folder the CLI writes to gets a `.babylon-skills-manifest.json` that records the SHA-256 of every
file it installed. Before writing or deleting a file, the CLI compares the file on disk with the manifest:

- A file you edited, or a file the CLI didn't install, is never overwritten or deleted without `--force`.
  The whole skill is skipped, so it is never half-updated, and the command exits with code 1.
- Extra files you add inside a skill folder are left alone by `update` and `uninstall`.
- When the last skill is uninstalled, the manifest and any folders left empty are removed.

## MCP server

`mcp --target <tool>` prints the config for the optional MCP server package (`packages.mcp` in
`config/project.json`, provisional and not published yet). With `--write` it merges the server into:

| Target | Project | User |
|---|---|---|
| `copilot` | `.github/mcp.json` | `~/.copilot/mcp-config.json` |
| `claude` | `.mcp.json` | prints a `claude mcp add --scope user` command instead |
| `codex` | `.codex/config.toml` | `~/.codex/config.toml` |
| `cursor` | `.cursor/mcp.json` | `~/.cursor/mcp.json` |
| `gemini` | `.gemini/settings.json` | `~/.gemini/settings.json` |

Other servers and settings in those files are preserved. An existing entry with the same name is left as it
is unless you pass `--force` (JSON files only). Files with comments must be edited by hand.

## Develop

```bash
pnpm --filter babylon-skills build                   # copies skills/ into bundle/, compiles src/ to dist/
node packages/cli/dist/main.js install --dir ../my-app
```

The build runs `src/prepare.ts`, which copies `skills/` and the names from `config/project.json` into
`bundle/`, then compiles the rest of `src/` with `tsc`. `prepack` runs the build, so the published package
always contains the current skills. Tests are in [`test/`](test/) and run with `pnpm test` from the
repository root.
