// Stage Firefox's manifest and the shared extension files. Requires only Node.js.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const extensionDir = path.join(__dirname, "../extension");
const chromium = require("../extension/manifest.json");

function firefoxManifest() {
  const { key, minimum_chrome_version, options_page, ...manifest } = chromium;
  return {
    ...manifest,
    background: { scripts: ["lib.js", "sw.js"] },
    options_ui: { page: options_page },
    permissions: manifest.permissions.filter(permission => permission !== "favicon"),
    browser_specific_settings: {
      gecko: {
        id: "99passwords@phillipmcmahon.github.io",
        strict_min_version: "153.0",
        data_collection_permissions: { required: ["browsingActivity", "authenticationInfo"] },
      },
    },
  };
}

if (require.main === module) {
  const output = path.resolve(process.argv[2] || path.join(__dirname, "../build/extension-firefox"));
  // Require a new or empty directory so the add-on contains only these files.
  fs.mkdirSync(output, { recursive: true });
  if (fs.readdirSync(output).length) {
    throw new Error("Choose an empty output directory.");
  }
  const manifest = firefoxManifest();
  const files = new Set([
    ...manifest.background.scripts,
    ...manifest.content_scripts.flatMap(content => content.js),
    ...Object.values(manifest.icons),
    manifest.options_ui.page,
    "vendor/LICENSE-MPL-2.0.txt",
    "vendor/README.md",
  ]);
  for (const file of files) {
    const destination = path.join(output, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(extensionDir, file), destination);
  }
  fs.copyFileSync(path.join(__dirname, "../LICENSE"), path.join(output, "LICENSE"));
  fs.writeFileSync(path.join(output, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(output);
}

module.exports = { firefoxManifest };
