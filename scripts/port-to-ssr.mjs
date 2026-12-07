/**
 * One-off codemod: swap Next.js imports for the small SSR runtime and turn
 * `<form action={fn}>` into `<Form action={fn}>` so the server can dispatch.
 */
import fs from "node:fs";
import path from "node:path";

const ROOTS = ["app", "components", "lib"];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = ROOTS.flatMap((root) => (fs.existsSync(root) ? walk(root) : []));
let changed = 0;

for (const file of files) {
  let source = fs.readFileSync(file, "utf8");
  const original = source;

  const isLib = file.startsWith("lib" + path.sep);
  const ctxImport = isLib ? '"./ctx"' : '"@/lib/ctx"';
  const navImport = '"@/lib/nav"';

  source = source.replace(/from "next\/headers"/g, `from ${ctxImport}`);
  source = source.replace(/from "next\/navigation"/g, `from ${navImport}`);
  source = source.replace(/from "next\/cache"/g, `from ${navImport}`);
  source = source.replace(/from "next\/link"/g, 'from "@/lib/link"');

  if (file.startsWith("app" + path.sep) || file.startsWith("components" + path.sep)) {
    const hasForms = /<form[\s>]/.test(source);
    source = source.replace(/<form([\s>])/g, "<Form$1").replace(/<\/form>/g, "</Form>");
    if (hasForms && !/import \{[^}]*\bForm\b[^}]*\} from "@\/lib\/link"/.test(source)) {
      if (/import \{[^}]*\} from "@\/lib\/link";/.test(source)) {
        source = source.replace(/import \{([^}]*)\} from "@\/lib\/link";/, (match, names) =>
          `import {${names.replace(/\s+$/, "")}, Form } from "@/lib/link";`,
        );
      } else {
        source = `import { Form } from "@/lib/link";\n${source}`;
      }
    }
  }

  if (source !== original) {
    fs.writeFileSync(file, source);
    changed += 1;
    console.log("rewrote", file);
  }
}

console.log(`\n${changed} files updated.`);
