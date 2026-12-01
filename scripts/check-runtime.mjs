import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import "./check-shared-tools.mjs";

const { assertRuntimeContract, parseNpmVersion } = await import("./runtime-contract.mjs");

const root = process.cwd();
const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const nodeVersion = (await readFile(path.join(root, ".node-version"), "utf8")).trim();
const currentNpmVersion = parseNpmVersion(process.env.npm_config_user_agent);
const currentNodeVersion = process.versions.node;
const [nodeMajor, nodeMinor, nodePatch] = currentNodeVersion.split(".").map(Number);
const communityBuild = process.argv[2] === "--build"
  && nodeMajor === 22
  && (nodeMinor > 23 || (nodeMinor === 23 && nodePatch >= 5));

// The Community build has its own toolchain bounds. Validate the official pin metadata
// in both modes, and compare it with the actual runtime for the official checks.
assertRuntimeContract({
  configuredNodeVersion: nodeVersion,
  currentNodeVersion: communityBuild ? nodeVersion : currentNodeVersion,
  currentNpmVersion: communityBuild ? packageJson.packageManager?.slice("npm@".length) : currentNpmVersion,
  packageJson,
});
const runtimeDependencies = packageJson.dependencies ?? {};
if (Object.keys(runtimeDependencies).length !== 1 || runtimeDependencies.yaml !== "2.9.1") {
  throw new Error("Runtime dependencies must be reviewed and bundled intentionally.");
}

const sourceFiles = [];
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await collect(absolute);
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      sourceFiles.push(absolute);
    }
  }
}
await collect(path.join(root, "src"));
sourceFiles.push(path.join(root, "main.ts"));

const forbidden = [
  { label: "Node runtime import", pattern: /(?:from\s+|require\()["'](?:node:|fs(?:\/|["'])|path["']|child_process["']|net["']|tls["'])/u },
  { label: "outbound fetch", pattern: /\bfetch\s*\(/u },
  { label: "XMLHttpRequest", pattern: /\bXMLHttpRequest\b/u },
  { label: "WebSocket", pattern: /\bWebSocket\b/u },
  { label: "telemetry SDK", pattern: /\b(?:Sentry|posthog|analytics)\b/iu },
];

for (const file of sourceFiles) {
  const source = await readFile(file, "utf8");
  for (const rule of forbidden) {
    if (rule.pattern.test(source)) {
      throw new Error(`${rule.label} is not allowed in plugin runtime source: ${path.relative(root, file)}`);
    }
  }
}

process.stdout.write(`Runtime contract passed for Node ${currentNodeVersion} and npm ${currentNpmVersion}; ${sourceFiles.length} source files are offline-only.\n`);
