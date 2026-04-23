import type { OpenClawConfig } from "openclaw/plugin-sdk/config-runtime";
import type {
  ImageGenerationOutputFormat,
  ImageGenerationProvider,
} from "openclaw/plugin-sdk/image-generation";
import { isProviderApiKeyConfigured } from "openclaw/plugin-sdk/provider-auth";
import { resolveApiKeyForProvider } from "openclaw/plugin-sdk/provider-auth-runtime";
import {
  assertOkOrThrowHttpError,
  postJsonRequest,
  resolveProviderHttpRequestConfig,
} from "openclaw/plugin-sdk/provider-http";
import { buildAzureOpenAIImageRoute, isAzureOpenAIBaseUrl } from "./azure.js";
import { OPENAI_DEFAULT_IMAGE_MODEL as DEFAULT_OPENAI_IMAGE_MODEL } from "./default-models.js";
import { resolveConfiguredOpenAIBaseUrl, toOpenAIDataUrl } from "./shared.js";

const DEFAULT_OPENAI_IMAGE_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_OUTPUT_MIME = "image/png";
const DEFAULT_OUTPUT_EXTENSION = "png";

/**
 * Resolves the MIME type and filename extension for generated image assets,
 * keyed on the `outputFormat` we requested from the backend. Without this the
 * returned asset lies about its encoding (e.g. a JPEG body labeled as PNG),
 * which breaks downstream consumers that trust `mimeType` / `fileName`.
 */
function resolveOutputMime(outputFormat?: ImageGenerationOutputFormat): {
  mimeType: string;
  extension: string;
} {
  switch (outputFormat) {
    case "jpeg":
      return { mimeType: "image/jpeg", extension: "jpg" };
    case "webp":
      return { mimeType: "image/webp", extension: "webp" };
    case "png":
    case undefined:
      return { mimeType: DEFAULT_OUTPUT_MIME, extension: DEFAULT_OUTPUT_EXTENSION };
    default: {
      // Unknown format strings should not silently mislabel the asset; fall back
      // to the safe PNG default rather than inventing a mime/extension.
      return { mimeType: DEFAULT_OUTPUT_MIME, extension: DEFAULT_OUTPUT_EXTENSION };
    }
  }
}
const DEFAULT_SIZE = "1024x1024";
const OPENAI_SUPPORTED_SIZES = [
  "1024x1024",
  "1536x1024",
  "1024x1536",
  "2048x2048",
  "2048x1152",
  "3840x2160",
  "2160x3840",
] as const;
const OPENAI_MAX_INPUT_IMAGES = 5;
const MOCK_OPENAI_PROVIDER_ID = "mock-openai";

function shouldAllowPrivateImageEndpoint(req: {
  provider: string;
  cfg: OpenClawConfig | undefined;
}) {
  if (req.provider === MOCK_OPENAI_PROVIDER_ID) {
    return true;
  }
  const baseUrl = resolveConfiguredOpenAIBaseUrl(req.cfg);
  if (!baseUrl.startsWith("http://127.0.0.1:") && !baseUrl.startsWith("http://localhost:")) {
    return false;
  }
  return process.env.OPENCLAW_QA_ALLOW_LOCAL_IMAGE_PROVIDER === "1";
}

type OpenAIImageApiResponse = {
  data?: Array<{
    b64_json?: string;
    revised_prompt?: string;
  }>;
};

export function buildOpenAIImageGenerationProvider(): ImageGenerationProvider {
  return {
    id: "openai",
    label: "OpenAI",
    defaultModel: DEFAULT_OPENAI_IMAGE_MODEL,
    models: [DEFAULT_OPENAI_IMAGE_MODEL],
    isConfigured: ({ agentDir }) =>
      isProviderApiKeyConfigured({
        provider: "openai",
        agentDir,
      }),
    capabilities: {
      generate: {
        maxCount: 4,
        supportsSize: true,
        supportsAspectRatio: false,
        supportsResolution: false,
      },
      edit: {
        enabled: true,
        maxCount: 4,
        maxInputImages: OPENAI_MAX_INPUT_IMAGES,
        supportsSize: true,
        supportsAspectRatio: false,
        supportsResolution: false,
      },
      geometry: {
        sizes: [...OPENAI_SUPPORTED_SIZES],
      },
    },
    async generateImage(req) {
      const inputImages = req.inputImages ?? [];
      const isEdit = inputImages.length > 0;
      const auth = await resolveApiKeyForProvider({
        provider: "openai",
        cfg: req.cfg,
        agentDir: req.agentDir,
        store: req.authStore,
      });
      if (!auth.apiKey) {
        throw new Error("OpenAI API key missing");
      }
      const configuredBaseUrl = resolveConfiguredOpenAIBaseUrl(req.cfg);
      const isAzure = isAzureOpenAIBaseUrl(configuredBaseUrl);
      // For Azure, the `api-key` header is written once via `azureRoute.headers`
      // below; keep `defaultHeaders` empty so it isn't set twice.
      const defaultHeaders: Record<string, string> = isAzure
        ? {}
        : { Authorization: `Bearer ${auth.apiKey}` };
      const { baseUrl, allowPrivateNetwork, headers, dispatcherPolicy } =
        resolveProviderHttpRequestConfig({
          baseUrl: configuredBaseUrl,
          defaultBaseUrl: DEFAULT_OPENAI_IMAGE_BASE_URL,
          allowPrivateNetwork: shouldAllowPrivateImageEndpoint(req),
          defaultHeaders,
          provider: "openai",
          capability: "image",
          transport: "http",
        });

      const model = req.model || DEFAULT_OPENAI_IMAGE_MODEL;
      const count = req.count ?? 1;
      const size = req.size ?? DEFAULT_SIZE;
      const operation: "generations" | "edits" = isEdit ? "edits" : "generations";
      const azureRoute = isAzure
        ? buildAzureOpenAIImageRoute({
            baseUrl,
            deployment: model,
            apiKey: auth.apiKey,
            operation,
          })
        : undefined;
      const jsonHeaders = new Headers(headers);
      jsonHeaders.set("Content-Type", "application/json");
      if (azureRoute) {
        for (const [headerKey, headerValue] of Object.entries(azureRoute.headers)) {
          jsonHeaders.set(headerKey, headerValue);
        }
      }
      const requestUrl = azureRoute ? azureRoute.url : `${baseUrl}/images/${operation}`;
      const requestBody: Record<string, unknown> = isEdit
        ? {
            model,
            prompt: req.prompt,
            n: count,
            size,
            images: inputImages.map((image) => ({
              image_url: toOpenAIDataUrl(
                image.buffer,
                image.mimeType?.trim() || DEFAULT_OUTPUT_MIME,
              ),
            })),
          }
        : {
            model,
            prompt: req.prompt,
            n: count,
            size,
          };
      // Provider hints. Only emit a field when the caller supplied one so that
      // existing requests stay byte-identical and backends can keep their
      // defaults. Passed through for both public OpenAI and Azure OpenAI since
      // the gpt-image family accepts the same keys on both surfaces.
      if (req.quality !== undefined) {
        requestBody.quality = req.quality;
      }
      if (req.outputFormat !== undefined) {
        requestBody.output_format = req.outputFormat;
      }
      if (req.background !== undefined) {
        requestBody.background = req.background;
      }
      if (req.moderation !== undefined) {
        requestBody.moderation = req.moderation;
      }
      if (req.outputCompression !== undefined) {
        requestBody.output_compression = req.outputCompression;
      }
      if (req.user !== undefined) {
        requestBody.user = req.user;
      }
      const requestResult = await postJsonRequest({
        url: requestUrl,
        headers: jsonHeaders,
        body: requestBody,
        timeoutMs: req.timeoutMs,
        fetchFn: fetch,
        allowPrivateNetwork,
        dispatcherPolicy,
      });
      const { response, release } = requestResult;
      try {
        await assertOkOrThrowHttpError(
          response,
          isEdit ? "OpenAI image edit failed" : "OpenAI image generation failed",
        );

        const data = (await response.json()) as OpenAIImageApiResponse;
        const { mimeType: outputMimeType, extension: outputExtension } = resolveOutputMime(
          req.outputFormat,
        );
        const images = (data.data ?? [])
          .map((entry, index) => {
            if (!entry.b64_json) {
              return null;
            }
            return Object.assign(
              {
                buffer: Buffer.from(entry.b64_json, `base64`),
                mimeType: outputMimeType,
                fileName: `image-${index + 1}.${outputExtension}`,
              },
              entry.revised_prompt ? { revisedPrompt: entry.revised_prompt } : {},
            );
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

        return {
          images,
          model,
        };
      } finally {
        await release();
      }
    },
  };
}
