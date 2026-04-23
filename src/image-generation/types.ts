import type { AuthProfileStore } from "../agents/auth-profiles/types.js";
import type { OpenClawConfig } from "../config/types.openclaw.js";
import type { MediaNormalizationEntry } from "../media-generation/normalization.types.js";

export type GeneratedImageAsset = {
  buffer: Buffer;
  mimeType: string;
  fileName?: string;
  revisedPrompt?: string;
  metadata?: Record<string, unknown>;
};

export type ImageGenerationResolution = "1K" | "2K" | "4K";

/**
 * Render quality hint. `"low"` trades fidelity for speed and cost; `"auto"`
 * lets the provider decide. Provider hint: backends that do not recognise
 * the value should ignore it.
 */
export type ImageGenerationQuality = "low" | "medium" | "high" | "auto";

/**
 * Encoding for the returned image bytes. Provider hint: backends that do not
 * recognise the value should ignore it. Note that Azure OpenAI currently only
 * accepts `png` and `jpeg`.
 */
export type ImageGenerationOutputFormat = "png" | "jpeg" | "webp";

/**
 * Background handling hint. Provider hint: backends that do not recognise the
 * value should ignore it. Not every model supports every value (for example
 * `"transparent"` is rejected by some gpt-image variants).
 */
export type ImageGenerationBackground = "opaque" | "auto" | "transparent";

/**
 * Provider-side moderation strictness hint. Provider hint: backends that do
 * not recognise the value should ignore it.
 */
export type ImageGenerationModeration = "auto" | "low";

export type ImageGenerationIgnoredOverrideKey = "size" | "aspectRatio" | "resolution";

export type ImageGenerationIgnoredOverride = {
  key: ImageGenerationIgnoredOverrideKey;
  value: string;
};

export type ImageGenerationSourceImage = {
  buffer: Buffer;
  mimeType: string;
  fileName?: string;
  metadata?: Record<string, unknown>;
};

export type ImageGenerationProviderConfiguredContext = {
  cfg?: OpenClawConfig;
  agentDir?: string;
};

export type ImageGenerationRequest = {
  provider: string;
  model: string;
  prompt: string;
  cfg: OpenClawConfig;
  agentDir?: string;
  authStore?: AuthProfileStore;
  timeoutMs?: number;
  count?: number;
  size?: string;
  aspectRatio?: string;
  resolution?: ImageGenerationResolution;
  inputImages?: ImageGenerationSourceImage[];
  /**
   * Provider hint: render quality. Passed through verbatim when the backend
   * supports it (currently OpenAI / Azure OpenAI gpt-image family). Ignored
   * by providers that do not recognise it.
   */
  quality?: ImageGenerationQuality;
  /**
   * Provider hint: requested output encoding. Passed through verbatim when the
   * backend supports it. Ignored by providers that do not recognise it.
   */
  outputFormat?: ImageGenerationOutputFormat;
  /**
   * Provider hint: background handling. Passed through verbatim when the
   * backend supports it. Ignored by providers that do not recognise it.
   */
  background?: ImageGenerationBackground;
  /**
   * Provider hint: moderation strictness. Passed through verbatim when the
   * backend supports it. Ignored by providers that do not recognise it.
   */
  moderation?: ImageGenerationModeration;
  /**
   * Provider hint: JPEG compression level (0-100, higher = better quality /
   * larger file). Only meaningful when the effective output format is JPEG.
   * Passed through verbatim when the backend supports it. Ignored by
   * providers that do not recognise it.
   */
  outputCompression?: number;
  /**
   * Provider hint: stable end-user identifier the backend can use for abuse
   * monitoring and rate-limit differentiation (see OpenAI's `user` field).
   * Passed through verbatim when the backend supports it. Ignored by
   * providers that do not recognise it.
   */
  user?: string;
};

export type ImageGenerationResult = {
  images: GeneratedImageAsset[];
  model?: string;
  metadata?: Record<string, unknown>;
};

export type ImageGenerationModeCapabilities = {
  maxCount?: number;
  supportsSize?: boolean;
  supportsAspectRatio?: boolean;
  supportsResolution?: boolean;
};

export type ImageGenerationEditCapabilities = ImageGenerationModeCapabilities & {
  enabled: boolean;
  maxInputImages?: number;
};

export type ImageGenerationGeometryCapabilities = {
  sizes?: string[];
  aspectRatios?: string[];
  resolutions?: ImageGenerationResolution[];
};

export type ImageGenerationNormalization = {
  size?: MediaNormalizationEntry<string>;
  aspectRatio?: MediaNormalizationEntry<string>;
  resolution?: MediaNormalizationEntry<ImageGenerationResolution>;
};

export type ImageGenerationProviderCapabilities = {
  generate: ImageGenerationModeCapabilities;
  edit: ImageGenerationEditCapabilities;
  geometry?: ImageGenerationGeometryCapabilities;
};

export type ImageGenerationProvider = {
  id: string;
  aliases?: string[];
  label?: string;
  defaultModel?: string;
  models?: string[];
  capabilities: ImageGenerationProviderCapabilities;
  isConfigured?: (ctx: ImageGenerationProviderConfiguredContext) => boolean;
  generateImage: (req: ImageGenerationRequest) => Promise<ImageGenerationResult>;
};
