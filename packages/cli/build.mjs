// Bundles the command line tool and everything it needs (engine, Excel
// builder, ExcelJS) into one file that runs with only Node installed.
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  // unzipper (through ExcelJS) can read from S3; nothing here does.
  external: ["@aws-sdk/client-s3"],
  outfile: "dist/ballpark.mjs",
  banner: {
    // Some bundled dependencies still call require().
    js: '#!/usr/bin/env node\nimport { createRequire as __createRequire } from "node:module";\nconst require = __createRequire(import.meta.url);',
  },
  logLevel: "warning",
});
console.log("Wrote dist/ballpark.mjs");
