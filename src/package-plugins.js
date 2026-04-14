import { PutObjectCommand, S3 } from "@aws-sdk/client-s3";
import toml from "@iarna/toml";
import assert from "node:assert";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { sortPluginsToml } from "./lib/plugins-toml.js";
import {
  fileExists,
  readTomlFile,
  retrieveLicenseCandidates,
} from "./lib/fs.js";
import { exec } from "./lib/process.js";
import {
  assertVersionNotDecreased,
  validateLicense,
  validateManifest,
  validatePluginIdsNotChanged,
  validatePluginsToml,
} from "./lib/validation.js";

/**
 * @typedef {{directory: string, version: string}} PluginCatalogEntry
 */

/**
 * @typedef {Record<string, PluginCatalogEntry>} PluginsToml
 */

const {
  REF_NAME,
  S3_ACCESS_KEY,
  S3_SECRET_KEY,
  S3_BUCKET,
  SHOULD_PUBLISH,
  S3_ENDPOINT,
  S3_REGION,
} = process.env;

const USAGE = `
package-plugins [pluginId]

Package plugins and publish them to the Neo Zed plugin blob store.

* If a plugin ID is provided, only package that plugin.
* Otherwise, if SHOULD_PUBLISH is set to true, package all plugins for
  which there is not already a package in the blob store.
* If SHOULD_PUBLISH is not set to true, then package any plugins that
  have been added or updated on this branch.
`;

let selectedPluginId;
for (const arg of process.argv.slice(2)) {
  if (arg === "-h" || arg === "--help") {
    console.log(USAGE);
    process.exit(0);
  }

  if (arg.startsWith("-")) {
    console.log("no such flag:", arg);
    process.exit(1);
  }

  selectedPluginId = arg;
}

const shouldPublish = SHOULD_PUBLISH === "true";

const s3 = new S3({
  forcePathStyle: false,
  endpoint: S3_ENDPOINT || "https://nyc3.digitaloceanspaces.com",
  region: S3_REGION || "nyc3",
  credentials: {
    accessKeyId: S3_ACCESS_KEY || "",
    secretAccessKey: S3_SECRET_KEY || "",
  },
});

const PLUGINS_PREFIX = "plugins";
/** @type {PluginsToml} */
const pluginsToml = await readTomlFile("plugins.toml");

await fs.mkdir("build", { recursive: true });
await fs.mkdir("output", { recursive: true });

try {
  validatePluginsToml(pluginsToml);

  await sortPluginsToml("plugins.toml");

  const pluginIds = selectedPluginId
    ? selectedPluginIds(pluginsToml, selectedPluginId)
    : shouldPublish
      ? await unpublishedPluginIds(pluginsToml)
      : await changedPluginIds(pluginsToml, REF_NAME !== "main");

  for (const pluginId of pluginIds) {
    const pluginInfo = pluginsToml[pluginId];
    assert(pluginInfo, `Unknown plugin '${pluginId}'`);
    console.log(`Packaging '${pluginId}'. Version: ${pluginInfo.version}`);

    const pluginDirectory = pluginInfo.directory;
    assert(
      typeof pluginDirectory === "string",
      "`directory` must exist and be a string.",
    );

    await packagePlugin(
      pluginId,
      pluginDirectory,
      pluginInfo.version,
      shouldPublish,
    );
  }
} finally {
  await fs.rm("build", { recursive: true, force: true });
  await fs.rm("output", { recursive: true, force: true });
}

/**
 * @param {PluginsToml} pluginsToml
 * @param {string} pluginId
 */
function selectedPluginIds(pluginsToml, pluginId) {
  if (!pluginsToml[pluginId]) {
    throw new Error(`Unknown plugin '${pluginId}'`);
  }

  return [pluginId];
}

/**
 * @param {string} pluginId
 * @param {string} pluginPath
 * @param {string} pluginVersion
 * @param {boolean} shouldPublish
 */
async function packagePlugin(pluginId, pluginPath, pluginVersion, shouldPublish) {
  const pathToPluginToml = path.join(pluginPath, "plugin.toml");
  if (!(await fileExists(pathToPluginToml))) {
    throw new Error(`Plugin ${pluginId} is missing plugin.toml`);
  }

  const pluginToml = await readTomlFile(pathToPluginToml);
  if (pluginToml.id !== pluginId) {
    throw new Error(
      [
        "IDs in `plugins.toml` and `plugin.toml` do not match:",
        "",
        `plugins.toml: ${pluginId}`,
        `    plugin.toml: ${pluginToml.id}`,
      ].join("\n"),
    );
  }

  if (pluginToml.version !== pluginVersion) {
    throw new Error(
      [
        `Incorrect version for plugin ${pluginId}`,
        "",
        `Expected version: ${pluginVersion}`,
        `Actual version: ${pluginToml.version}`,
      ].join("\n"),
    );
  }

  validateManifest(pluginToml);

  const licenseCandidates = await retrieveLicenseCandidates(pluginPath);
  validateLicense(licenseCandidates);

  const archiveFilename = `${pluginId}-${pluginVersion}.tar.gz`;
  const archivePath = path.join("output", archiveFilename);
  await exec("tar", ["-czf", archivePath, "-C", pluginPath, "."]);

  const archiveBytes = await fs.readFile(archivePath);
  const sha256 = crypto
    .createHash("sha256")
    .update(archiveBytes)
    .digest("hex");

  const manifestJson = {
    id: pluginId,
    name: pluginToml.name,
    version: pluginToml.version,
    description: pluginToml.description ?? null,
    authors: pluginToml.authors ?? [],
    repository: pluginToml.repository ?? null,
    homepage: pluginToml.homepage ?? null,
    schema_version: pluginToml.schema_version ?? 1,
    panels: pluginToml.panels ?? [],
    titlebar_widgets: pluginToml.titlebar_widgets ?? [],
    actions: pluginToml.actions ?? [],
    artifacts: [
      {
        kind: "source_archive",
        archive_path: archiveFilename,
        sha256,
      },
    ],
  };

  const manifestPath = path.join("output", "manifest.json");
  await fs.writeFile(
    manifestPath,
    JSON.stringify(manifestJson, null, 2) + "\n",
    "utf-8",
  );

  if (shouldPublish) {
    console.log(`Uploading ${pluginId} version ${pluginVersion}`);
    for (const filename of [archiveFilename, "manifest.json"]) {
      const data = await fs.readFile(path.join("output", filename));
      await s3.send(
        new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: `${PLUGINS_PREFIX}/${pluginId}/${pluginVersion}/${filename}`,
          Body: data,
        }),
      );
    }
  }
}

async function getPublishedVersionsByPluginId() {
  /** @type {string | undefined} */
  let nextMarker;

  /** @type {Record<string, string[]>} */
  const publishedVersionsByPluginId = {};

  do {
    /** @type {any} */
    const bucketList = await s3.listObjects({
      Bucket: S3_BUCKET,
      Prefix: `${PLUGINS_PREFIX}/`,
      ...(nextMarker ? { Marker: nextMarker } : {}),
    });

    for (const object of bucketList.Contents ?? []) {
      const [_prefix, pluginId, version, _filename] = object.Key?.split("/") ?? [];
      assert.ok(pluginId, "No plugin ID in blob store key.");
      assert.ok(version, "No version in blob store key.");

      const publishedVersions = publishedVersionsByPluginId[pluginId] ?? [];
      publishedVersions.push(version);
      publishedVersionsByPluginId[pluginId] = publishedVersions;
    }

    if (bucketList.Contents && bucketList.IsTruncated) {
      /** @type {any} */
      const lastObject = bucketList.Contents[bucketList.Contents.length - 1];
      nextMarker = lastObject?.Key;
    } else {
      nextMarker = undefined;
    }
  } while (nextMarker);

  return publishedVersionsByPluginId;
}

/**
 * @param {PluginsToml} pluginsToml
 */
async function unpublishedPluginIds(pluginsToml) {
  const publishedPluginVersions = await getPublishedVersionsByPluginId();

  const result = [];
  for (const [pluginId, pluginInfo] of Object.entries(pluginsToml)) {
    if (!publishedPluginVersions[pluginId]?.includes(pluginInfo.version)) {
      result.push(pluginId);
    }
  }

  console.log("Plugins needing to be published:", result.join(", "));
  return result;
}

/**
 * @param {PluginsToml} pluginsToml
 * @param {boolean} useMergeBase
 */
async function changedPluginIds(pluginsToml, useMergeBase) {
  let compareTarget;
  if (useMergeBase) {
    const { stdout: forkPoint } = await exec("git", [
      "merge-base",
      "HEAD",
      "origin/main",
    ]);
    compareTarget = forkPoint.trim();
  } else {
    compareTarget = "origin/main";
  }

  const { stdout: pluginsContents } = await exec("git", [
    "show",
    `${compareTarget}:plugins.toml`,
  ]);
  const mainPluginsToml = /** @type {PluginsToml} */ (toml.parse(pluginsContents));

  validatePluginIdsNotChanged(pluginsToml, mainPluginsToml);

  const result = [];
  for (const [pluginId, pluginInfo] of Object.entries(pluginsToml)) {
    const previousVersion = mainPluginsToml[pluginId]?.version;
    const currentVersion = pluginInfo.version;

    if (previousVersion === currentVersion) {
      continue;
    }

    if (previousVersion && currentVersion) {
      assertVersionNotDecreased(pluginId, currentVersion, previousVersion);
    }

    result.push(pluginId);
  }

  console.log(
    "Plugins changed from main:",
    result.length !== 0 ? result.join(", ") : "No changed plugins detected.",
  );
  return result;
}
