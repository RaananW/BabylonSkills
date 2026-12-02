#!/usr/bin/env -S node --import tsx
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.ts";

const { values } = parseArgs({ options: { project: { type: "string" } } });
const server = createServer(values.project ?? process.cwd());
await server.connect(new StdioServerTransport());
