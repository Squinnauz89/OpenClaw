import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOpenAIImageGenerationProvider } from "./image-generation-provider.js";

const {
  resolveApiKeyForProviderMock,
  postJsonRequestMock,
  assertOkOrThrowHttpErrorMock,
  resolveProviderHttpRequestConfigMock,
} = vi.hoisted(() => ({
  resolveApiKeyForProviderMock: vi.fn(async () => ({ apiKey: "openai-key" })),
  postJsonRequestMock: vi.fn(),
  assertOkOrThrowHttpErrorMock: vi.fn(async () => {}),
  resolveProviderHttpRequestConfigMock: vi.fn((params) => ({
    baseUrl: params.baseUrl ?? params.defaultBaseUrl,
    allowPrivateNetwork: Boolean(params.allowPrivateNetwork),
    headers: new Headers(params.defaultHeaders),
    dispatcherPolicy: undefined,
  })),
}));

vi.mock("openclaw/plugin-sdk/provider-auth-runtime", () => ({
  resolveApiKeyForProvider: resolveApiKeyForProviderMock,
}));

vi.mock("openclaw/plugin-sdk/provider-http", () => ({
  assertOkOrThrowHttpError: assertOkOrThrowHttpErrorMock,
  postJsonRequest: postJsonRequestMock,
  resolveProviderHttpRequestConfig: resolveProviderHttpRequestConfigMock,
}));

function mockGeneratedPngResponse() {
  postJsonRequestMock.mockResolvedValue({
    response: {
      json: async () => ({
        data: [{ b64_json: Buffer.from("png-bytes").toString("base64") }],
      }),
    },
    release: vi.fn(async () => {}),
  });
}

describe("openai image generation provider", () => {
  afterEach(() => {
    resolveApiKeyForProviderMock.mockClear();
    postJsonRequestMock.mockReset();
    assertOkOrThrowHttpErrorMock.mockClear();
    resolveProviderHttpRequestConfigMock.mockClear();
    vi.unstubAllEnvs();
  });

  it("advertises the current OpenAI image model and 2K/4K size hints", () => {
    const provider = buildOpenAIImageGenerationProvider();

    expect(provider.defaultModel).toBe("gpt-image-2");
    expect(provider.models).toEqual(["gpt-image-2"]);
    expect(provider.capabilities.geometry?.sizes).toEqual(
      expect.arrayContaining(["2048x2048", "3840x2160", "2160x3840"]),
    );
  });

  it("does not auto-allow local baseUrl overrides for image requests", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    const result = await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "Draw a QA lighthouse",
      cfg: {
        models: {
          providers: {
            openai: {
              baseUrl: "http://127.0.0.1:44080/v1",
              models: [],
            },
          },
        },
      },
    });

    expect(resolveProviderHttpRequestConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "http://127.0.0.1:44080/v1",
      }),
    );
    expect(postJsonRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://127.0.0.1:44080/v1/images/generations",
        allowPrivateNetwork: false,
      }),
    );
    expect(result.images).toHaveLength(1);
  });

  it("forwards generation count and custom size overrides", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    const result = await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "Create two landscape campaign variants",
      cfg: {},
      count: 2,
      size: "3840x2160",
    });

    expect(postJsonRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://api.openai.com/v1/images/generations",
        body: {
          model: "gpt-image-2",
          prompt: "Create two landscape campaign variants",
          n: 2,
          size: "3840x2160",
        },
      }),
    );
    expect(result.images).toHaveLength(1);
  });

  it("forwards gpt-image-2 provider hints (quality/output_format/background/moderation/output_compression/user) on generations", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "Draft cheap preview",
      cfg: {},
      quality: "low",
      outputFormat: "jpeg",
      background: "opaque",
      moderation: "low",
      outputCompression: 80,
      user: "end-user-abc",
    });

    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call.url).toBe("https://api.openai.com/v1/images/generations");
    expect(call.body).toEqual({
      model: "gpt-image-2",
      prompt: "Draft cheap preview",
      n: 1,
      size: "1024x1024",
      quality: "low",
      output_format: "jpeg",
      background: "opaque",
      moderation: "low",
      output_compression: 80,
      user: "end-user-abc",
    });
  });

  it("forwards gpt-image-2 provider hints through the Azure deployment route", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2-deployment",
      prompt: "Azure cheap preview",
      cfg: {
        models: {
          providers: {
            openai: {
              baseUrl: "https://my-resource.openai.azure.com",
              models: [],
            },
          },
        },
      },
      quality: "low",
      outputFormat: "png",
    });

    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call.url).toBe(
      "https://my-resource.openai.azure.com/openai/deployments/gpt-image-2-deployment/images/generations?api-version=2024-12-01-preview",
    );
    expect(call.body).toEqual(
      expect.objectContaining({
        quality: "low",
        output_format: "png",
      }),
    );
    expect(call.body).not.toHaveProperty("background");
    expect(call.body).not.toHaveProperty("moderation");
  });

  it("omits provider-hint fields entirely when the caller does not supply them", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "No hints",
      cfg: {},
    });

    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call.body).not.toHaveProperty("quality");
    expect(call.body).not.toHaveProperty("output_format");
    expect(call.body).not.toHaveProperty("background");
    expect(call.body).not.toHaveProperty("moderation");
    expect(call.body).not.toHaveProperty("output_compression");
    expect(call.body).not.toHaveProperty("user");
  });

  it("forwards output_compression and user independently (camelCase -> snake_case)", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "JPEG at 60% quality for a specific end user",
      cfg: {},
      outputFormat: "jpeg",
      outputCompression: 60,
      user: "end-user-42",
    });

    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call.body).toEqual(
      expect.objectContaining({
        output_format: "jpeg",
        output_compression: 60,
        user: "end-user-42",
      }),
    );
    expect(call.body).not.toHaveProperty("outputCompression");
    expect(call.body).not.toHaveProperty("outputFormat");
  });

  it("allows loopback image requests for the synthetic mock-openai provider", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    const result = await provider.generateImage({
      provider: "mock-openai",
      model: "gpt-image-2",
      prompt: "Draw a QA lighthouse",
      cfg: {
        models: {
          providers: {
            openai: {
              baseUrl: "http://127.0.0.1:44080/v1",
              models: [],
            },
          },
        },
      },
    });

    expect(resolveProviderHttpRequestConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        allowPrivateNetwork: true,
      }),
    );
    expect(postJsonRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://127.0.0.1:44080/v1/images/generations",
        allowPrivateNetwork: true,
      }),
    );
    expect(result.images).toHaveLength(1);
  });

  it("allows loopback image requests for openai only inside the QA harness envelope", async () => {
    mockGeneratedPngResponse();
    vi.stubEnv("OPENCLAW_QA_ALLOW_LOCAL_IMAGE_PROVIDER", "1");

    const provider = buildOpenAIImageGenerationProvider();
    const result = await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "Draw a QA lighthouse",
      cfg: {
        models: {
          providers: {
            openai: {
              baseUrl: "http://127.0.0.1:44080/v1",
              models: [],
            },
          },
        },
      },
    });

    expect(resolveProviderHttpRequestConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        allowPrivateNetwork: true,
      }),
    );
    expect(postJsonRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        allowPrivateNetwork: true,
      }),
    );
    expect(result.images).toHaveLength(1);
  });

  it("routes requests for Azure OpenAI base URLs through the deployment-scoped path with api-key header", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2-deployment",
      prompt: "Azure generate test",
      cfg: {
        models: {
          providers: {
            openai: {
              baseUrl: "https://my-resource.openai.azure.com",
              models: [],
            },
          },
        },
      },
    });

    expect(resolveProviderHttpRequestConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://my-resource.openai.azure.com",
        // Azure branch writes `api-key` exactly once, via the azureRoute override
        // (not via `defaultHeaders`), so `resolveProviderHttpRequestConfig` must
        // not receive it here.
        defaultHeaders: {},
      }),
    );
    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call).toBeDefined();
    expect(call.url).toBe(
      "https://my-resource.openai.azure.com/openai/deployments/gpt-image-2-deployment/images/generations?api-version=2024-12-01-preview",
    );
    const headers = call.headers as Headers;
    expect(headers.get("api-key")).toBe("openai-key");
    expect(headers.get("Authorization")).toBeNull();
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("strips an onboarding-style `/openai/v1` suffix from the Azure baseUrl before appending the deployment path", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2-deployment",
      prompt: "Azure with /openai/v1 baseUrl",
      cfg: {
        models: {
          providers: {
            openai: {
              // Standard OpenClaw onboarding writes Azure baseUrls in this form.
              baseUrl: "https://my-resource.openai.azure.com/openai/v1",
              models: [],
            },
          },
        },
      },
    });

    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call.url).toBe(
      "https://my-resource.openai.azure.com/openai/deployments/gpt-image-2-deployment/images/generations?api-version=2024-12-01-preview",
    );
  });

  it("honors AZURE_OPENAI_API_VERSION when routing Azure image requests", async () => {
    mockGeneratedPngResponse();
    vi.stubEnv("AZURE_OPENAI_API_VERSION", "2024-10-21");

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2-deployment",
      prompt: "Azure generate with pinned api-version",
      cfg: {
        models: {
          providers: {
            openai: {
              baseUrl: "https://my-resource.openai.azure.com/",
              models: [],
            },
          },
        },
      },
    });

    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call.url).toBe(
      "https://my-resource.openai.azure.com/openai/deployments/gpt-image-2-deployment/images/generations?api-version=2024-10-21",
    );
  });

  it("detects alternative Azure host suffixes (services.ai.azure.com / cognitiveservices.azure.com)", async () => {
    const provider = buildOpenAIImageGenerationProvider();

    for (const host of [
      "https://foo.services.ai.azure.com",
      "https://foo.cognitiveservices.azure.com",
    ]) {
      mockGeneratedPngResponse();
      await provider.generateImage({
        provider: "openai",
        model: "dep",
        prompt: "p",
        cfg: {
          models: {
            providers: {
              openai: { baseUrl: host, models: [] },
            },
          },
        },
      });
      const call = postJsonRequestMock.mock.calls.at(-1)?.[0];
      expect(call.url).toBe(
        `${host}/openai/deployments/dep/images/generations?api-version=2024-12-01-preview`,
      );
      expect((call.headers as Headers).get("api-key")).toBe("openai-key");
    }
  });

  it("routes Azure image edits through the deployment-scoped edits path with api-key header", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2-deployment",
      prompt: "Tweak the background",
      cfg: {
        models: {
          providers: {
            openai: {
              baseUrl: "https://my-resource.openai.azure.com",
              models: [],
            },
          },
        },
      },
      inputImages: [{ buffer: Buffer.from("png-bytes"), mimeType: "image/png", fileName: "r.png" }],
    });

    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call.url).toBe(
      "https://my-resource.openai.azure.com/openai/deployments/gpt-image-2-deployment/images/edits?api-version=2024-12-01-preview",
    );
    expect((call.headers as Headers).get("api-key")).toBe("openai-key");
  });

  it("keeps the public OpenAI path (Bearer auth, /images/generations) for non-Azure base URLs", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "Public OpenAI path",
      cfg: {},
    });

    expect(resolveProviderHttpRequestConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultHeaders: { Authorization: "Bearer openai-key" },
      }),
    );
    const call = postJsonRequestMock.mock.calls[0]?.[0];
    expect(call.url).toBe("https://api.openai.com/v1/images/generations");
    expect((call.headers as Headers).get("Authorization")).toBe("Bearer openai-key");
    expect((call.headers as Headers).get("api-key")).toBeNull();
  });

  it("labels returned images as JPEG when outputFormat=jpeg was requested", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    const result = await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "A JPEG render",
      cfg: {},
      outputFormat: "jpeg",
    });

    expect(result.images).toHaveLength(1);
    const [image] = result.images;
    expect(image?.mimeType).toBe("image/jpeg");
    expect(image?.fileName?.endsWith(".jpg")).toBe(true);
  });

  it("labels returned images as WebP when outputFormat=webp was requested", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    const result = await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "A WebP render",
      cfg: {},
      outputFormat: "webp",
    });

    expect(result.images).toHaveLength(1);
    const [image] = result.images;
    expect(image?.mimeType).toBe("image/webp");
    expect(image?.fileName?.endsWith(".webp")).toBe(true);
  });

  it("defaults returned images to PNG when outputFormat is not supplied", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    const result = await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "Default format",
      cfg: {},
    });

    expect(result.images).toHaveLength(1);
    const [image] = result.images;
    expect(image?.mimeType).toBe("image/png");
    expect(image?.fileName?.endsWith(".png")).toBe(true);
  });

  it("forwards edit count, custom size, and multiple input images", async () => {
    mockGeneratedPngResponse();

    const provider = buildOpenAIImageGenerationProvider();
    const result = await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "Change only the background to pale blue",
      cfg: {},
      count: 2,
      size: "1024x1536",
      inputImages: [
        {
          buffer: Buffer.from("png-bytes"),
          mimeType: "image/png",
          fileName: "reference.png",
        },
        {
          buffer: Buffer.from("jpeg-bytes"),
          mimeType: "image/jpeg",
          fileName: "style.jpg",
        },
      ],
    });

    expect(postJsonRequestMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://api.openai.com/v1/images/edits",
        body: expect.objectContaining({
          model: "gpt-image-2",
          prompt: "Change only the background to pale blue",
          n: 2,
          size: "1024x1536",
          images: [
            {
              image_url: "data:image/png;base64,cG5nLWJ5dGVz",
            },
            {
              image_url: "data:image/jpeg;base64,anBlZy1ieXRlcw==",
            },
          ],
        }),
      }),
    );
    expect(result.images).toHaveLength(1);
  });

  it("forwards gpt-image-2 provider hints on edits (public OpenAI and Azure)", async () => {
    const provider = buildOpenAIImageGenerationProvider();

    // Public OpenAI edits path
    mockGeneratedPngResponse();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2",
      prompt: "Edit with hints",
      cfg: {},
      inputImages: [{ buffer: Buffer.from("png-bytes"), mimeType: "image/png", fileName: "r.png" }],
      quality: "high",
      outputFormat: "jpeg",
      background: "auto",
      moderation: "auto",
    });
    let call = postJsonRequestMock.mock.calls.at(-1)?.[0];
    expect(call.url).toBe("https://api.openai.com/v1/images/edits");
    expect(call.body).toEqual(
      expect.objectContaining({
        quality: "high",
        output_format: "jpeg",
        background: "auto",
        moderation: "auto",
      }),
    );

    // Azure edits path
    mockGeneratedPngResponse();
    await provider.generateImage({
      provider: "openai",
      model: "gpt-image-2-deployment",
      prompt: "Azure edit with hints",
      cfg: {
        models: {
          providers: {
            openai: {
              baseUrl: "https://my-resource.openai.azure.com",
              models: [],
            },
          },
        },
      },
      inputImages: [{ buffer: Buffer.from("png-bytes"), mimeType: "image/png", fileName: "r.png" }],
      quality: "low",
    });
    call = postJsonRequestMock.mock.calls.at(-1)?.[0];
    expect(call.url).toBe(
      "https://my-resource.openai.azure.com/openai/deployments/gpt-image-2-deployment/images/edits?api-version=2024-12-01-preview",
    );
    expect(call.body).toEqual(expect.objectContaining({ quality: "low" }));
    expect(call.body).not.toHaveProperty("output_format");
  });
});
