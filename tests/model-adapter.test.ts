import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createModelAdapter,
  ModelAdapterError,
} from "../server/src/models/index.ts";

const DUMMY_KEY = "test-openai-key";
const DUMMY_MODEL = "test-gpt-model";
const DUMMY_PROMPT = "Planner prompt for tests. Return JSON only.";
const SUCCESS_TEXT = '{"objective":"fastest"}';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function successPayload(text = SUCCESS_TEXT) {
  return {
    output: [
      {
        type: "message",
        content: [{ type: "output_text", text }],
      },
    ],
  };
}

function createAdapter(
  fetchFn: typeof fetch,
  timeoutMs = 10000,
  promptText = DUMMY_PROMPT,
) {
  return createModelAdapter({
    apiKey: DUMMY_KEY,
    model: DUMMY_MODEL,
    fetchFn,
    timeoutMs,
    promptText,
  });
}

function requestInit(fetchFn: ReturnType<typeof vi.fn<typeof fetch>>) {
  return fetchFn.mock.calls[0]?.[1];
}

function requestBody(fetchFn: ReturnType<typeof vi.fn<typeof fetch>>) {
  const body = requestInit(fetchFn)?.body;
  return JSON.parse(String(body)) as {
    model: string;
    instructions: string;
    input: string;
    text: { format: { type: string } };
  };
}

describe("Model adapter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns model text from a mocked success", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.complete({
        tripRequest: "Drive to Signal Hill",
        locationOn: true,
      }),
    ).resolves.toBe(SUCCESS_TEXT);
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("posts to the Responses API with the configured model and JSON format", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createAdapter(fetchFn);

    await adapter.complete({
      tripRequest: "Drive to Signal Hill",
      locationOn: false,
    });

    expect(String(fetchFn.mock.calls[0]?.[0])).toBe(
      "https://api.openai.com/v1/responses",
    );
    expect(requestInit(fetchFn)?.method).toBe("POST");
    expect(requestInit(fetchFn)?.headers).toMatchObject({
      Authorization: `Bearer ${DUMMY_KEY}`,
      "Content-Type": "application/json",
    });

    const body = requestBody(fetchFn);
    expect(body.model).toBe(DUMMY_MODEL);
    expect(body.instructions).toBe(DUMMY_PROMPT);
    expect(body.text.format.type).toBe("json_object");
    expect(body).not.toHaveProperty("tools");
    expect(body).not.toHaveProperty("previous_response_id");
  });

  it("includes starting address and location state when those are provided", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createAdapter(fetchFn);

    await adapter.complete({
      tripRequest: "Drive to Signal Hill",
      startingAddress: "Harbourview Hotel",
      locationOn: true,
    });

    const body = requestBody(fetchFn);
    expect(body.input).toContain("Trip request:\nDrive to Signal Hill");
    expect(body.input).toContain("Starting address:\nHarbourview Hotel");
    expect(body.input).toContain("Location is on: true");
  });

  it("includes location state and omits a starting address when none is given", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createAdapter(fetchFn);

    await adapter.complete({
      tripRequest: "Drive to Signal Hill",
      locationOn: false,
    });

    const body = requestBody(fetchFn);
    expect(body.input).toContain("Trip request:\nDrive to Signal Hill");
    expect(body.input).toContain("Location is on: false");
    expect(body.input).not.toContain("Starting address:");
  });

  it("includes JSON wording in the input when using json_object format", async () => {
    const globalFetch = vi.spyOn(globalThis, "fetch");
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createAdapter(fetchFn);

    await adapter.complete({
      tripRequest: "Drive to Signal Hill",
      startingAddress: "Harbourview Hotel",
      locationOn: true,
    });

    const body = requestBody(fetchFn);
    expect(body.text.format.type).toBe("json_object");
    expect(body.input).toMatch(/json/i);
    expect(body.input).toContain("Trip request:\nDrive to Signal Hill");
    expect(body.input).toContain("Starting address:\nHarbourview Hotel");
    expect(body.input).toContain("Location is on: true");
    expect(body.instructions).toBe(DUMMY_PROMPT);

    const serialized = String(requestInit(fetchFn)?.body);
    expect(serialized).not.toMatch(/latitude/i);
    expect(serialized).not.toMatch(/longitude/i);

    expect(fetchFn).toHaveBeenCalledOnce();
    expect(globalFetch).not.toHaveBeenCalled();
    expect(String(fetchFn.mock.calls[0]?.[0])).toBe(
      "https://api.openai.com/v1/responses",
    );
  });

  it("does not send latitude, longitude, or coordinate pairs", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createAdapter(fetchFn);

    await adapter.complete({
      tripRequest: "Drive to Signal Hill",
      startingAddress: "Harbourview Hotel",
      locationOn: true,
    });

    const serialized = String(requestInit(fetchFn)?.body);
    expect(serialized).not.toMatch(/latitude/i);
    expect(serialized).not.toMatch(/longitude/i);
    expect(serialized).not.toMatch(/-?\d+\.\d+\s*,\s*-?\d+\.\d+/);
  });

  it("loads the planner prompt from the default v1 file", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createModelAdapter({
      apiKey: DUMMY_KEY,
      model: DUMMY_MODEL,
      fetchFn,
    });

    await adapter.complete({
      tripRequest: "Drive to Signal Hill",
      locationOn: true,
    });

    expect(requestBody(fetchFn).instructions).toContain("Return JSON only");
  });

  it("collects output_text from message items instead of the first output slot", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        output: [
          { type: "reasoning", content: [] },
          {
            type: "message",
            content: [
              { type: "output_text", text: '{"objective":' },
              { type: "output_text", text: '"fastest"}' },
            ],
          },
        ],
      }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.complete({
        tripRequest: "Drive to Signal Hill",
        locationOn: true,
      }),
    ).resolves.toBe(SUCCESS_TEXT);
  });

  it("throws ModelAdapterError with timeout on abort", async () => {
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      return await new Promise<Response>((_resolve, reject) => {
        const abort = () => {
          const error = new Error("Aborted");
          error.name = "AbortError";
          reject(error);
        };

        if (init?.signal?.aborted) {
          abort();
          return;
        }

        init?.signal?.addEventListener("abort", abort, { once: true });
      });
    });
    const adapter = createAdapter(fetchFn, 20);

    try {
      await adapter.complete({
        tripRequest: "Drive to Signal Hill",
        locationOn: true,
      });
      throw new Error("Expected complete to time out");
    } catch (error) {
      expect(error).toBeInstanceOf(ModelAdapterError);
      expect(error).toMatchObject({
        code: "timeout",
        message: "OpenAI request timed out",
      });
    }
  });

  it("throws ModelAdapterError with timeout when the body stalls", async () => {
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      const stream = new ReadableStream({
        start(controller) {
          const abort = () => {
            const error = new Error("The operation was aborted due to timeout");
            error.name = "TimeoutError";
            controller.error(error);
          };

          if (init?.signal?.aborted) {
            abort();
            return;
          }

          init?.signal?.addEventListener("abort", abort, { once: true });
          controller.enqueue(new TextEncoder().encode("{"));
        },
      });

      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const adapter = createAdapter(fetchFn, 20);

    try {
      await adapter.complete({
        tripRequest: "Drive to Signal Hill",
        locationOn: true,
      });
      throw new Error("Expected complete to time out");
    } catch (error) {
      expect(error).toBeInstanceOf(ModelAdapterError);
      expect(error).toMatchObject({
        code: "timeout",
        message: "OpenAI request timed out",
      });
    }
  });

  it("throws provider_error on HTTP 401", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ error: { message: "Unauthorized" } }, 401),
    );
    const adapter = createAdapter(fetchFn);

    try {
      await adapter.complete({
        tripRequest: "Drive to Signal Hill",
        locationOn: true,
      });
      throw new Error("Expected complete to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ModelAdapterError);
      expect(error).toMatchObject({
        code: "provider_error",
        status: 401,
        message: "OpenAI request failed",
      });
    }
  });

  it("throws provider_error on HTTP 500", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ error: { message: "Server error" } }, 500),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.complete({
        tripRequest: "Drive to Signal Hill",
        locationOn: true,
      }),
    ).rejects.toMatchObject({
      name: "ModelAdapterError",
      code: "provider_error",
      status: 500,
      message: "OpenAI request failed",
    });
  });

  it("throws provider_error when output text is missing", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse({ output: [{ type: "message", content: [] }] }),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.complete({
        tripRequest: "Drive to Signal Hill",
        locationOn: true,
      }),
    ).rejects.toMatchObject({
      name: "ModelAdapterError",
      code: "provider_error",
      message: "OpenAI request failed",
    });
  });

  it("throws invalid_input before fetch when the trip request is empty", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createAdapter(fetchFn);

    await expect(
      adapter.complete({
        tripRequest: "   ",
        locationOn: true,
      }),
    ).rejects.toMatchObject({
      name: "ModelAdapterError",
      code: "invalid_input",
      message: "Trip request must not be empty",
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("never calls the live OpenAI network", async () => {
    const globalFetch = vi.spyOn(globalThis, "fetch");
    const fetchFn = vi.fn<typeof fetch>(async () =>
      jsonResponse(successPayload()),
    );
    const adapter = createAdapter(fetchFn);

    await adapter.complete({
      tripRequest: "Drive to Signal Hill",
      locationOn: true,
    });

    expect(fetchFn).toHaveBeenCalledOnce();
    expect(globalFetch).not.toHaveBeenCalled();
    expect(String(fetchFn.mock.calls[0]?.[0])).toBe(
      "https://api.openai.com/v1/responses",
    );
  });
});
