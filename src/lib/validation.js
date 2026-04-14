import semver from "semver";
import {
  isApache2License,
  isBsd2ClauseLicense,
  isBsd3ClauseLicense,
  isCcBy4License,
  isGplV3License,
  isLgplV3License,
  isMitLicense,
  isUnlicense,
  isZlibLicense,
  normalizeWhitespace,
} from "./license.js";

const PLUGIN_ID_PATTERN = /^[a-z0-9\-]+$/;

/**
 * @typedef {{directory?: string, version?: string}} PluginCatalogEntry
 */

/**
 * @typedef {Record<string, PluginCatalogEntry>} PluginsToml
 */

/**
 * @typedef {{name?: string, schema_version?: number}} PluginManifest
 */

/**
 * @param {PluginsToml} pluginsToml
 */
export function validatePluginsToml(pluginsToml) {
  for (const [pluginId, pluginInfo] of Object.entries(pluginsToml)) {
    if (!PLUGIN_ID_PATTERN.test(pluginId)) {
      throw new Error(
        `Plugin IDs must only consist of lowercase letters, numbers, and hyphens ('-'): "${pluginId}".`,
      );
    }

    if (pluginId.includes("extension")) {
      throw new Error(
        `Plugin IDs should not include "extension": "${pluginId}".`,
      );
    }

    if (!pluginInfo.directory || !pluginInfo.version) {
      throw new Error(
        `Missing required field "directory" or "version" for plugin "${pluginId}"`,
      );
    }

    if (pluginInfo.directory !== `plugins/${pluginId}`) {
      throw new Error(
        `Plugin "${pluginId}" must live in "plugins/${pluginId}".`,
      );
    }
  }
}

/**
 * @param {PluginManifest} manifest
 */
export function validateManifest(manifest) {
  const pluginName = manifest["name"];
  if (!pluginName || typeof pluginName !== "string") {
    throw new Error("Plugin manifest must define a non-empty `name`.");
  }

  const schemaVersion = manifest["schema_version"];
  if (typeof schemaVersion !== "undefined" && schemaVersion !== 1) {
    throw new Error(
      `Invalid \`schema_version\`. Expected \`1\` but got \`${schemaVersion}\`.`,
    );
  }

  if (pluginName.toLowerCase().includes("extension")) {
    throw new Error(
      `Plugin names should not include the word "extension": "${pluginName}".`,
    );
  }
}

const LICENSE_REQUIREMENT_TEXT = `Plugin repositories must have a valid license:
  - Apache 2.0
  - BSD 2-Clause
  - BSD 3-Clause
  - CC BY 4.0
  - GNU GPLv3
  - GNU LGPLv3
  - MIT
  - Unlicense
  - zlib`;

const LICENSE_DOCUMENTATION_URL =
  "https://github.com/neozed-industries/plugins";

const MISSING_LICENSE_ERROR = `${LICENSE_REQUIREMENT_TEXT}\nSee: ${LICENSE_DOCUMENTATION_URL}`;

/**
 * @param {Array<{name: string, content: string}>} licenseCandidates
 */
export function validateLicense(licenseCandidates) {
  if (licenseCandidates.length === 0) {
    throw new Error(
      ["No license was found.", `${MISSING_LICENSE_ERROR}`].join("\n"),
    );
  }

  for (const licenseData of licenseCandidates) {
    const content = normalizeWhitespace(licenseData.content);
    const isValidLicense =
      isApache2License(content) ||
      isBsd2ClauseLicense(content) ||
      isBsd3ClauseLicense(content) ||
      isCcBy4License(content) ||
      isGplV3License(content) ||
      isLgplV3License(content) ||
      isMitLicense(content) ||
      isUnlicense(content) ||
      isZlibLicense(content);

    if (isValidLicense) {
      return;
    }
  }

  const licenseNames = licenseCandidates
    .map((licenseData) => `"${licenseData.name}"`)
    .join(", ");

  throw new Error(
    [
      `No valid license found in the following files: ${licenseNames}.`,
      `${MISSING_LICENSE_ERROR}`,
    ].join("\n"),
  );
}

/**
 * @param {string} pluginId
 * @param {string} currentVersion
 * @param {string} previousVersion
 */
export function assertVersionNotDecreased(
  pluginId,
  currentVersion,
  previousVersion,
) {
  if (semver.lt(currentVersion, previousVersion)) {
    throw new Error(
      `Version for plugin "${pluginId}" must not decrease: ${previousVersion} -> ${currentVersion}`,
    );
  }
}

/**
 * @param {PluginsToml} currentPluginsToml
 * @param {PluginsToml} previousPluginsToml
 */
export function validatePluginIdsNotChanged(
  currentPluginsToml,
  previousPluginsToml,
) {
  const currentPluginIds = new Set(Object.keys(currentPluginsToml));
  const previousPluginIds = new Set(Object.keys(previousPluginsToml));

  const addedPluginIds = [...currentPluginIds].filter(
    (pluginId) => !previousPluginIds.has(pluginId),
  );
  const removedPluginIds = [...previousPluginIds].filter(
    (pluginId) => !currentPluginIds.has(pluginId),
  );

  if (addedPluginIds.length !== 0 && removedPluginIds.length !== 0) {
    throw new Error(
      [
        "Plugin IDs appear to have been renamed.",
        `Added: ${addedPluginIds.join(", ")}`,
        `Removed: ${removedPluginIds.join(", ")}`,
      ].join("\n"),
    );
  }
}
