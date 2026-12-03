"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const manifest = require("../manifest.json");
const { firefoxManifest } = require("../../scripts/build-firefox.js");

test("Firefox uses the shared HTTPS scripts, without Chromium-only manifest keys", () => {
  const firefox = firefoxManifest();
  assert.deepEqual(firefox.background.scripts, ["lib.js", "sw.js"]);
  assert.deepEqual(firefox.content_scripts, manifest.content_scripts);
  assert.deepEqual(firefox.host_permissions, ["https://*/*"]);
  assert.equal(firefox.browser_specific_settings.gecko.strict_min_version, "153.0");
  assert.equal(firefox.browser_specific_settings.gecko.id, "99passwords@phillipmcmahon.github.io");
  assert.equal(firefox.permissions.includes("nativeMessaging"), true);
  assert.equal(firefox.permissions.includes("favicon"), false);
  assert.equal("key" in firefox, false);
  assert.equal("minimum_chrome_version" in firefox, false);
  assert.deepEqual(manifest.background, { service_worker: "sw.js" });
});

test("Firefox probes and fills through the same top-level document ID", async () => {
  const event = { addListener() {} };
  const injections = [];
  const api = {
    runtime: { getURL: () => "moz-extension://test/", onMessage: event },
    tabs: { onActivated: event, onUpdated: event },
    windows: { onFocusChanged: event },
    action: { onClicked: event },
    commands: { onCommand: event },
    scripting: {
      async executeScript(request) {
        injections.push(request);
        return [{ frameId: 0, documentId: "original-document", result: true }];
      },
    },
  };
  const context = vm.createContext({ browser: api });
  vm.runInContext(fs.readFileSync(require.resolve("../lib.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(require.resolve("../sw.js"), "utf8"), context);

  const origin = "https://example.com:8443";
  const { bound } = await vm.runInContext(
    `probeDocument(1, "original-document", "request", "${origin}", null, true)`, context,
  );
  context.bound = bound;
  assert.equal(await vm.runInContext(
    `fillDocument(bound, "request", "${origin}", { username: "test" }, true)`, context,
  ), true);
  assert.equal(injections.length, 2);
  for (const injection of injections) {
    assert.equal(injection.target.tabId, 1);
    assert.deepEqual(Array.from(injection.target.documentIds), ["original-document"]);
  }

  const mismatch = await vm.runInContext(
    `probeDocument(1, "navigated", "next-request", "${origin}", null, true)`, context,
  );
  assert.equal(mismatch, null);
  assert.equal(injections.length, 3);
  const toolbar = await vm.runInContext(
    `probeDocument(1, undefined, "toolbar", "${origin}", null, false)`, context,
  );
  assert.deepEqual(Array.from(injections.at(-1).target.frameIds), [0]);
  assert.deepEqual(Array.from(toolbar.bound.documentIds), ["original-document"]);
  assert.equal(await vm.runInContext(`favicon("${origin}")`, context), null);
});
