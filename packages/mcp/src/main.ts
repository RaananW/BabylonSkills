#!/usr/bin/env -S node --import tsx
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.ts";

const { values } = parseArgs({ options: { project: { type: "string" } } });
const server = createServer(values.project);
// The WGSL compiler (Dawn) keeps the event loop alive, so exit explicitly when the client disconnects.
server.server.onclose = () => process.exit(0);
process.stdin.on("end", () => process.exit(0));
await server.connect(new StdioServerTransport());
