"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const chromium = require("../manifest.json");
const { firefoxManifest } = require("../../scripts/build-firefox.js");

test("desktop and browser packages share one release version", () => {
  const read = file => fs.readFileSync(path.join(__dirname, "../..", file), "utf8");
  const version = read("Cargo.toml").match(/^version = "(\d+\.\d+\.\d+)"$/m)?.[1];
  assert.ok(version, "missing workspace release version");
  assert.equal(chromium.version, version);
  assert.equal(firefoxManifest().version, version);
  assert.equal(read("macos/Info.plist").match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)?.[1], version);
  for (const project of ["windows/App/NinetyNinePasswords.csproj", "windows/VaultKit/VaultKit.csproj"]) {
    assert.equal(read(project).match(/<Version>([^<]+)<\/Version>/)?.[1], version, project);
  }
  assert.equal(read("windows/App/app.manifest").match(/<assemblyIdentity version="([^"]+)"/)?.[1], `${version}.0`);
});
