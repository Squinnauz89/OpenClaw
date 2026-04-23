import type { ModelRegistry } from "@mariozechner/pi-coding-agent";
import { parseModelRef } from "../../agents/model-selection.js";
import { normalizeProviderId } from "../../agents/provider-id.js";
import {
  resolveProviderPluginsForHooks,
  resolveProviderRuntimePlugin,
} from "../../plugins/provider-hook-runtime.js";
import type { RuntimeEnv } from "../../runtime.js";
import { normalizeLowercaseStringOrEmpty } from "../../shared/string-coerce.js";
import { resolveConfiguredEntries } from "./list.configured.js";
import { formatErrorWithStack } from "./list.errors.js";
import {
  appendCatalogSupplementRows,
  appendConfiguredRows,
  appendDiscoveredRows,
  appendProviderCatalogRows,
  loadListModelRegistry,
} from "./list.rows.js";
import { printModelTable } from "./list.table.js";
import type { ModelRow } from "./list.types.js";
import { loadModelsConfigWithSource } from "./load-config.js";
import { DEFAULT_PROVIDER, ensureFlagCompatibility } from "./shared.js";

const DISPLAY_MODEL_PARSE_OPTIONS = { allowPluginNormalization: false } as const;

export async function modelsListCommand(
  opts: {
    all?: boolean;
    local?: boolean;
    provider?: string;
    json?: boolean;
    plain?: boolean;
  },
  runtime: RuntimeEnv,
) {
  ensureFlagCompatibility(opts);
  const providerFilter = (() => {
    const raw = opts.provider?.trim();
    if (!raw) {
      return undefined;
    }
    if (/\s/u.test(raw)) {
      runtime.error(
        `Invalid provider filter "${raw}". Use a provider id such as "moonshot", not a display label.`,
      );
      process.exitCode = 1;
      return null;
    }
    const parsed = parseModelRef(`${raw}/_`, DEFAULT_PROVIDER, DISPLAY_MODEL_PARSE_OPTIONS);
    return parsed?.provider ?? normalizeLowercaseStringOrEmpty(raw);
  })();
  if (providerFilter === null) {
    return;
  }
  const { ensureAuthProfileStore, ensureOpenClawModelsJson, resolveOpenClawAgentDir } =
    await import("./list.runtime.js");
  const { sourceConfig, resolvedConfig: cfg } = await loadModelsConfigWithSource({
    commandName: "models list",
    runtime,
  });
  const authStore = ensureAuthProfileStore();
  const agentDir = resolveOpenClawAgentDir();

  let modelRegistry: ModelRegistry | undefined;
  let discoveredKeys = new Set<string>();
  let availableKeys: Set<string> | undefined;
  let availabilityErrorMessage: string | undefined;
  const useProviderCatalogFastPath = Boolean(opts.all && providerFilter === "codex");
  try {
    // Keep command behavior explicit: sync models.json from the source config
    // before building the read-only model registry view.
    if (!useProviderCatalogFastPath) {
      await ensureOpenClawModelsJson(sourceConfig ?? cfg);
      const loaded = await loadListModelRegistry(cfg, { sourceConfig, providerFilter });
      modelRegistry = loaded.registry;
      discoveredKeys = loaded.discoveredKeys;
      availableKeys = loaded.availableKeys;
      availabilityErrorMessage = loaded.availabilityErrorMessage;
    }
  } catch (err) {
    runtime.error(`Model registry unavailable:\n${formatErrorWithStack(err)}`);
    process.exitCode = 1;
    return;
  }
  if (availabilityErrorMessage !== undefined) {
    runtime.error(
      `Model availability lookup failed; falling back to auth heuristics for discovered models: ${availabilityErrorMessage}`,
    );
  }
  const { entries } = resolveConfiguredEntries(cfg);
  const configuredByKey = new Map(entries.map((entry) => [entry.key, entry]));

  const rows: ModelRow[] = [];
  const rowContext = {
    cfg,
    agentDir,
    authStore,
    availableKeys,
    configuredByKey,
    discoveredKeys,
    filter: {
      provider: providerFilter,
      local: opts.local,
    },
    skipRuntimeModelSuppression: useProviderCatalogFastPath,
  };

  if (opts.all) {
    const preserveDiscoveryOrderProviders = new Set<string>();
    try {
      // When filtered, only the selected provider plugin can contribute the
      // preserve-order flag. When unfiltered, honor every provider plugin that
      // opts in so providers like DeepInfra keep their curated upstream order
      // even in mixed output, matching the ProviderPluginCatalog contract.
      const plugins =
        providerFilter !== undefined
          ? (() => {
              const plugin = resolveProviderRuntimePlugin({
                provider: providerFilter,
                config: cfg,
              });
              return plugin ? [plugin] : [];
            })()
          : resolveProviderPluginsForHooks({ config: cfg, env: process.env });
      for (const plugin of plugins) {
        if (plugin.catalog?.preserveDiscoveryOrder !== true) {
          continue;
        }
        for (const id of [plugin.id, ...(plugin.aliases ?? []), ...(plugin.hookAliases ?? [])]) {
          const normalized = normalizeProviderId(id);
          if (normalized) {
            preserveDiscoveryOrderProviders.add(normalized);
          }
        }
      }
    } catch (err) {
      runtime.error(
        `Provider plugin lookup failed for preserve-order flag; falling back to name sort: ${formatErrorWithStack(err)}`,
      );
    }

    const seenKeys = appendDiscoveredRows({
      rows,
      models: modelRegistry?.getAll() ?? [],
      context: rowContext,
      preserveDiscoveryOrderProviders,
    });

    if (modelRegistry) {
      await appendCatalogSupplementRows({
        rows,
        modelRegistry,
        context: rowContext,
        seenKeys,
      });
    } else if (useProviderCatalogFastPath) {
      await appendProviderCatalogRows({
        rows,
        context: rowContext,
        seenKeys,
      });
    }
  } else {
    const registry = modelRegistry;
    if (!registry) {
      runtime.error("Model registry unavailable.");
      process.exitCode = 1;
      return;
    }
    appendConfiguredRows({
      rows,
      entries,
      modelRegistry: registry,
      context: rowContext,
    });
  }

  if (rows.length === 0) {
    runtime.log("No models found.");
    return;
  }

  printModelTable(rows, runtime, opts);
}
