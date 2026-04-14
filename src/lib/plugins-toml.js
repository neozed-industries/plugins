import toml from "@iarna/toml";
import fs from "node:fs/promises";
import { readTomlFile } from "./fs.js";

/** @param {string} path */
export async function sortPluginsToml(path) {
  const pluginsToml = await readTomlFile(path);

  const pluginIds = Object.keys(pluginsToml);
  pluginIds.sort();

  /** @type {Record<string, any>} */
  const sortedPluginsToml = {};

  for (const pluginId of pluginIds) {
    sortedPluginsToml[pluginId] = pluginsToml[pluginId];
  }

  await fs.writeFile(
    path,
    toml.stringify(sortedPluginsToml).trimEnd() + "\n",
    "utf-8",
  );
}
