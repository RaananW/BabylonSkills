#!/usr/bin/env node
import { defaultEnv, run } from "./cli.ts";

process.exitCode = run(process.argv.slice(2), defaultEnv());
