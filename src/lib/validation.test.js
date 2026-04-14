import { describe, expect, it } from "vitest";
import {
  assertVersionNotDecreased,
  validateLicense,
  validateManifest,
  validatePluginIdsNotChanged,
  validatePluginsToml,
} from "./validation.js";
import {
  readApache2License,
  readOtherLicense,
} from "./test-licenses/utilities.js";

describe("validateManifest", () => {
  it("accepts a valid plugin manifest", () => {
    expect(() =>
      validateManifest({
        name: "Codex Usage",
        schema_version: 1,
      }),
    ).not.toThrow();
  });

  it("rejects extension wording in plugin names", () => {
    expect(() =>
      validateManifest({
        name: "Something Extension",
      }),
    ).toThrow(`Plugin names should not include the word "extension"`);
  });
});

describe("validatePluginsToml", () => {
  it("accepts valid plugin ids and entries", () => {
    expect(() =>
      validatePluginsToml({
        "codex-usage-plugin": {
          directory: "plugins/codex-usage-plugin",
          version: "0.1.0",
        },
      }),
    ).not.toThrow();
  });

  it("rejects invalid plugin ids", () => {
    expect(() =>
      validatePluginsToml({
        BadPlugin: {
          directory: "plugins/bad-plugin",
          version: "0.1.0",
        },
      }),
    ).toThrow(
      `Plugin IDs must only consist of lowercase letters, numbers, and hyphens ('-'): "BadPlugin".`,
    );
  });

  it("rejects mismatched plugin directories", () => {
    expect(() =>
      validatePluginsToml({
        "codex-usage-plugin": {
          directory: "plugins/not-codex-usage-plugin",
          version: "0.1.0",
        },
      }),
    ).toThrow(`Plugin "codex-usage-plugin" must live in "plugins/codex-usage-plugin".`);
  });
});

describe("validateLicense", () => {
  it("rejects missing licenses", () => {
    expect(() => validateLicense([])).toThrow("Plugin repositories must have a valid license");
  });

  it("rejects unknown license text", () => {
    expect(() =>
      validateLicense([{ name: "LICENSE", content: readOtherLicense() }]),
    ).toThrow("No valid license found");
  });

  it("accepts a known license", () => {
    expect(() =>
      validateLicense([{ name: "LICENSE", content: readApache2License() }]),
    ).not.toThrow();
  });
});

describe("version and id checks", () => {
  it("rejects version decreases", () => {
    expect(() =>
      assertVersionNotDecreased("codex-usage-plugin", "0.1.0", "0.2.0"),
    ).toThrow(`Version for plugin "codex-usage-plugin" must not decrease: 0.2.0 -> 0.1.0`);
  });

  it("rejects plugin renames", () => {
    expect(() =>
      validatePluginIdsNotChanged(
        { "new-plugin": { version: "0.1.0" } },
        { "old-plugin": { version: "0.1.0" } },
      ),
    ).toThrow("Plugin IDs appear to have been renamed.");
  });
});
