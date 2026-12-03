import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { build } from "esbuild";

const headingCount = 10_000;
const sampleCount = 20;
const warmupCount = 3;

const entry = [
  'export { parseHeadingSections } from "./src/application/heading-sections.ts";',
  'export { createHeadingMap, createHeadingMapDocument, headingMapOverview } from "./src/application/heading-map.ts";',
  'export { layoutHeadingMap } from "./src/application/heading-map-layout.ts";',
].join("\n");

const bundled = await build({
  stdin: { contents: entry, resolveDir: process.cwd(), sourcefile: "heading-map-benchmark.ts" },
  bundle: true, format: "esm", platform: "node", target: "node22", write: false,
});
const moduleUrl = `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString("base64")}`;
const { parseHeadingSections, createHeadingMap, createHeadingMapDocument, headingMapOverview, layoutHeadingMap } = await import(moduleUrl);

const lines = [];
for (let index = 0; index < headingCount; index += 1) {
  const level = (index % 6) + 1;
  lines.push(`${"#".repeat(level)} Heading ${index + 1}`);
  lines.push(`Body paragraph for heading ${index + 1}.`);
}
const markdown = lines.join("\n");

function measure(operation) {
  for (let index = 0; index < warmupCount; index += 1) operation();
  const samples = [];
  let value;
  for (let index = 0; index < sampleCount; index += 1) {
    const startedAt = performance.now();
    value = operation();
    samples.push(performance.now() - startedAt);
  }
  const sorted = [...samples].sort((left, right) => left - right);
  return {
    p50Ms: Number(sorted[Math.floor(sorted.length * 0.5)].toFixed(2)),
    p95Ms: Number(sorted[Math.ceil(sorted.length * 0.95) - 1].toFixed(2)),
    maxMs: Number(Math.max(...sorted).toFixed(2)),
    value,
  };
}

function countNodes(nodes) {
  return nodes.reduce((count, node) => count + 1 + countNodes(node.children), 0);
}

const parse = measure(() => parseHeadingSections(markdown));
assert.equal(parse.value.sections.length, headingCount, "input must produce 10,000 heading sections");

const map = measure(() => createHeadingMap(parse.value.sections, { headingDisplayPlan: [] }));
assert.equal(countNodes(map.value), headingCount, "heading map must retain all 10,000 headings");

const overview = measure(() => headingMapOverview(map.value));
assert.ok(overview.value instanceof Set);
assert.ok(overview.value.size > 0, "mixed-depth fixture must exercise collapsed overview nodes");

const documentRoot = createHeadingMapDocument("Benchmark", map.value);
const fullLayout = measure(() => layoutHeadingMap([documentRoot], new Set()));
assert.equal(fullLayout.value.nodes.length, headingCount + 1, "expanded layout must retain every heading");
assert.equal(fullLayout.value.edges.length, headingCount, "expanded layout must retain every parent edge");

const overviewLayout = measure(() => layoutHeadingMap([documentRoot], overview.value));
assert.ok(overviewLayout.value.nodes.length < fullLayout.value.nodes.length,
  "collapsed overview layout must reduce visible nodes");

process.stdout.write(JSON.stringify({
  benchmark: "number-suite-heading-map-10k",
  node: process.version,
  headings: headingCount,
  markdownBytes: Buffer.byteLength(markdown),
  samples: sampleCount,
  warmups: warmupCount,
  parse: { p50Ms: parse.p50Ms, p95Ms: parse.p95Ms, maxMs: parse.maxMs },
  map: { p50Ms: map.p50Ms, p95Ms: map.p95Ms, maxMs: map.maxMs },
  overview: { p50Ms: overview.p50Ms, p95Ms: overview.p95Ms, maxMs: overview.maxMs },
  expandedLayout: { p50Ms: fullLayout.p50Ms, p95Ms: fullLayout.p95Ms, maxMs: fullLayout.maxMs, nodes: fullLayout.value.nodes.length, edges: fullLayout.value.edges.length },
  collapsedOverviewLayout: { p50Ms: overviewLayout.p50Ms, p95Ms: overviewLayout.p95Ms, maxMs: overviewLayout.maxMs, nodes: overviewLayout.value.nodes.length, edges: overviewLayout.value.edges.length },
  overviewCollapsedNodes: overview.value.size,
  heapUsedBytes: process.memoryUsage().heapUsed,
}, null, 2) + "\n");
