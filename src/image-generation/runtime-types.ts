import type { AuthProfileStore } from "../agents/auth-profiles/types.js";
import type { FallbackAttempt } from "../agents/model-fallback.types.js";
import type { OpenClawConfig } from "../config/types.openclaw.js";
import type {
  GeneratedImageAsset,
  ImageGenerationBackground,
  ImageGenerationIgnoredOverride,
  ImageGenerationModeration,
  ImageGenerationNormalization,
  ImageGenerationOutputFormat,
  ImageGenerationProvider,
  ImageGenerationQuality,
  ImageGenerationResolution,
  ImageGenerationSourceImage,
} from "./types.js";

export type GenerateImageParams = {
  cfg: OpenClawConfig;
  prompt: string;
  agentDir?: string;
  authStore?: AuthProfileStore;
  modelOverride?: string;
  count?: number;
  size?: string;
  aspectRatio?: string;
  resolution?: ImageGenerationResolution;
  inputImages?: ImageGenerationSourceImage[];
  /** Provider hint forwarded to ImageGenerationRequest.quality. */
  quality?: ImageGenerationQuality;
  /** Provider hint forwarded to ImageGenerationRequest.outputFormat. */
  outputFormat?: ImageGenerationOutputFormat;
  /** Provider hint forwarded to ImageGenerationRequest.background. */
  background?: ImageGenerationBackground;
  /** Provider hint forwarded to ImageGenerationRequest.moderation. */
  moderation?: ImageGenerationModeration;
  /** Provider hint forwarded to ImageGenerationRequest.outputCompression. */
  outputCompression?: number;
  /** Provider hint forwarded to ImageGenerationRequest.user. */
  user?: string;
};

export type GenerateImageRuntimeResult = {
  images: GeneratedImageAsset[];
  provider: string;
  model: string;
  attempts: FallbackAttempt[];
  normalization?: ImageGenerationNormalization;
  metadata?: Record<string, unknown>;
  ignoredOverrides: ImageGenerationIgnoredOverride[];
};

export type ListRuntimeImageGenerationProvidersParams = {
  config?: OpenClawConfig;
};

export type RuntimeImageGenerationProvider = ImageGenerationProvider;
