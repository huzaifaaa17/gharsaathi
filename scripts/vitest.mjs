// Starts Vitest from a working directory whose Windows drive letter is upper
// case. VS Code opens this project as "e:\gharsathi"; with a lower-case drive
// Vitest loads two copies of its runner and every suite fails with
// "Cannot read properties of undefined (reading 'config')".
// Usage: node scripts/vitest.mjs [vitest args...]
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const cli = path.join(path.dirname(createRequire(`${cwd}/package.json`).resolve("vitest/package.json")), "vitest.mjs");
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
