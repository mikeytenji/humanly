import { access, readFile, readdir } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";

const root = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(import.meta.dirname, "..");
const roots = [
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "CODE_OF_CONDUCT.md",
  "CHANGELOG.md",
  "docs",
  "examples",
  "sdk",
  "packages/sdk/README.md",
  "packages/cli/README.md",
  "packages/python-sdk/README.md",
];
const markdownExtensions = new Set([".md", ".mdx"]);
const failures = [];

async function collect(path) {
  const absolute = resolve(root, path);
  try {
    const entries = await readdir(absolute, { withFileTypes: true });
    const nested = await Promise.all(entries.map((entry) =>
      collect(relative(root, join(absolute, entry.name)))));
    return nested.flat();
  } catch {
    if (!markdownExtensions.has(extname(absolute))) return [];
    return access(absolute).then(() => [absolute], () => []);
  }
}

function candidates(file, target) {
  const withoutFragment = target.split("#")[0].split("?")[0];
  if (!withoutFragment) return [];
  const base = withoutFragment.startsWith("/")
    ? resolve(root, withoutFragment.slice(1))
    : resolve(dirname(file), withoutFragment);
  return [
    base,
    `${base}.md`,
    `${base}.mdx`,
    join(base, "README.md"),
    join(base, "index.md"),
    join(base, "index.mdx"),
  ];
}

// Complete fenced ```json blocks must parse. A block that is intentionally
// a fragment (not standalone JSON) is marked in the info string and skipped:
//
//     ```json fragment
//     { "partial": true,
//     ```
//
// Only blocks marked `fragment` are skipped; other languages are untouched.
function jsonBlocks(content) {
  const blocks = [];
  const lines = content.split("\n");
  let open = null;
  for (let index = 0; index < lines.length; index += 1) {
    const fence = lines[index].match(/^\s*(`{3,}|~{3,})\s*(\S.*)?$/);
    if (!open) {
      if (fence) {
        const info = (fence[2] || "").trim().split(/\s+/).filter(Boolean);
        open = {
          marker: fence[1][0],
          length: fence[1].length,
          language: (info[0] || "").toLowerCase(),
          fragment: info.slice(1).includes("fragment"),
          line: index + 1,
          body: [],
        };
      }
      continue;
    }
    if (
      fence &&
      fence[1][0] === open.marker &&
      fence[1].length >= open.length &&
      !(fence[2] || "").trim()
    ) {
      if (open.language === "json") {
        blocks.push({
          line: open.line,
          fragment: open.fragment,
          body: open.body.join("\n"),
        });
      }
      open = null;
      continue;
    }
    open.body.push(lines[index]);
  }
  return blocks;
}

const files = (await Promise.all(roots.map(collect))).flat();
for (const file of files) {
  const content = await readFile(file, "utf8");
  for (const block of jsonBlocks(content)) {
    if (block.fragment) continue;
    try {
      JSON.parse(block.body);
    } catch (error) {
      failures.push(
        `${relative(root, file)}:${block.line} invalid JSON example: ${error.message}`,
      );
    }
  }
  const links = [...content.matchAll(/!?\[[^\]]*]\(([^)]+)\)/g)].map((match) => match[1].trim());
  for (const target of links) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const possible = candidates(file, target);
    if (!possible.length) continue;
    const exists = await Promise.any(possible.map(async (candidate) => {
      await readFile(candidate);
      return true;
    })).catch(() => false);
    if (!exists) failures.push(`${relative(root, file)} -> ${target}`);
  }
}

if (failures.length) {
  console.error("Documentation check failures:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(
  `Checked internal links and JSON examples in ${files.length} documentation files.`,
);