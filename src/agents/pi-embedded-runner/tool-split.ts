import type { AgentTool } from "@mariozechner/pi-agent-core";
import type { CreateAgentSessionOptions } from "@mariozechner/pi-coding-agent";
import { toToolDefinitions } from "../pi-tool-definition-adapter.js";
import { collectRegisteredToolNames, toSessionToolAllowlist } from "./tool-name-allowlist.js";

// We always register tools via `customTools` so our policy filtering, sandbox integration,
// and extended toolset remain consistent across providers. The SDK `tools` option is the
// active tool-name allowlist for the registered tools.
type AnyAgentTool = AgentTool;

export function splitSdkTools(options: { tools: AnyAgentTool[]; sandboxEnabled: boolean }): {
  toolNames: NonNullable<CreateAgentSessionOptions["tools"]>;
  customTools: ReturnType<typeof toToolDefinitions>;
} {
  const { tools } = options;
  const customTools = toToolDefinitions(tools);
  return {
    toolNames: toSessionToolAllowlist(collectRegisteredToolNames(customTools)),
    customTools,
  };
}
