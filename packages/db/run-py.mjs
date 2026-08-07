import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "../..");
const script = process.argv[2];
if (!script) {
  console.error("Usage: node run-py.mjs <migrate|seed>");
  process.exit(1);
}

const winPy = join(root, "apps/api/.venv/Scripts/python.exe");
const nixPy = join(root, "apps/api/.venv/bin/python");
const python = existsSync(winPy) ? winPy : existsSync(nixPy) ? nixPy : "python";
const target = join(__dirname, `${script}.py`);

const result = spawnSync(python, [target], { stdio: "inherit", cwd: root });
process.exit(result.status ?? 1);
