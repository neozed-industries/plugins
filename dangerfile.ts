import { danger, fail } from "danger";
const { prHygiene } = require("danger-plugin-pr-hygiene");

prHygiene({
  rules: {
    // Don't enable this rule just yet, as it can have false positives.
    useImperativeMood: "off",
  },
});

const wasPluginsTomlModified = danger.git.modified_files.some((file) =>
  file.includes("plugins.toml"),
);

// Label to use when a PR does not update a plugin entry.
const ALLOW_NO_PLUGIN_CHANGES_LABEL_NAME = "allow-no-plugin";

const hasNoPluginChangesLabel = danger.github.issue.labels.some(
  (label) => label.name === ALLOW_NO_PLUGIN_CHANGES_LABEL_NAME,
);

if (!wasPluginsTomlModified && !hasNoPluginChangesLabel) {
  fail(
    [
      "This PR doesn't include changes to `plugins.toml`.",
      "",
      "If you are creating a new plugin, add a new entry to it.",
      "",
      "If you are updating an existing plugin, update the version number in the corresponding entry.",
      "",
      "If your PR is not supposed to update or add a plugin, state it explicitly and wait for a maintainer to add the `allow-no-plugin` label.",
    ].join("\n"),
  );
}
