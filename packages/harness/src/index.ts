import { brainErrorReason } from "@openlive/shared"
import type { ChatRequest, ProviderEvent, ProviderInfo } from "./types"
import { streamAnthropic } from "./anthropic"
import { streamOpenAIResponses } from "./openai-responses"
import { streamOpenAIChat } from "./openai-chat"
import { fetchLoadedModel } from "./models"
import { streamThinkingOff } from "./thinking-off"

export * from "./types"
export * from "./effort"
export * from "./catalog"
export * from "./models"
export * from "./registry"

/** Models that refused a request carrying tools and answered the same one without, so later turns skip tools. */
const noTools = new Set<string>()

/** A 400 that tools may have caused. A context overflow or a missing model would pass or fail without tools for other reasons. */
const refusedAsBadRequest = (e: unknown) =>
  e instanceof Error && /^HTTP 400\b/.test(e.message) && !["context_length", "model_not_found"].includes(brainErrorReason(e))

/** Dispatch a streaming chat request to the right wire adapter: Anthropic
 *  (/messages), OpenAI Responses (/responses), or OpenAI Chat (/chat/completions). */
export function streamProvider(
  provider: ProviderInfo,
  apiKey: string | undefined,
  req: ChatRequest,
  signal: AbortSignal,
): AsyncGenerator<ProviderEvent> {
  if (provider.protocol === "anthropic")
    return withThinking(provider, req, (r) => streamAnthropic({ baseURL: provider.baseURL, apiKey, req: r, signal, quirks: provider.quirks }))
  if (provider.id === "ollama") return streamLoaded(provider, apiKey, req, signal)
  return streamOpenAICompatible(provider, apiKey, req, signal)
}

const withThinking = (provider: ProviderInfo, req: ChatRequest, stream: (r: ChatRequest) => AsyncGenerator<ProviderEvent>) =>
  req.thinkingOff ? streamThinkingOff(provider, req.model, (extraBody) => stream({ ...req, extraBody })) : stream(req)

/** Strata answers 404 to the saved model once another one is loaded. The turn then runs once more on the loaded
 *  model, before anything has streamed. Asked per refusal, never remembered: the next swap may come at any time. */
async function* streamLoaded(
  provider: ProviderInfo,
  apiKey: string | undefined,
  req: ChatRequest,
  signal: AbortSignal,
): AsyncGenerator<ProviderEvent> {
  let started = false
  try {
    for await (const ev of streamOpenAICompatible(provider, apiKey, req, signal)) {
      started = true
      yield ev
    }
  } catch (e) {
    if (started || signal.aborted || !(e instanceof Error) || !/^HTTP 404\b/.test(e.message)) throw e
    const model = await fetchLoadedModel(provider.baseURL, apiKey)
    if (!model || model === req.model) throw e
    yield* streamOpenAICompatible(provider, apiKey, { ...req, model }, signal)
  }
}

/** A server that cannot take tools (an Ollama model without them answers 400) still answers the turn: the
 *  request is retried once without them, before anything has streamed, and the model is remembered for the session. */
async function* streamOpenAICompatible(
  provider: ProviderInfo,
  apiKey: string | undefined,
  req: ChatRequest,
  signal: AbortSignal,
): AsyncGenerator<ProviderEvent> {
  const stream = (asked: ChatRequest) => withThinking(provider, asked, (r) =>
    provider.protocol === "openai-chat"
      ? streamOpenAIChat({ baseURL: provider.baseURL, apiKey, req: r, signal })
      : streamOpenAIResponses({ baseURL: provider.baseURL, apiKey, req: r, signal }))
  const key = `${provider.baseURL}|${req.model}`
  const bare: ChatRequest = { ...req, tools: [], toolChoice: undefined }
  if (!req.tools.length || noTools.has(key)) return yield* stream(bare)
  let started = false
  try {
    for await (const ev of stream(req)) {
      started = true
      yield ev
    }
  } catch (e) {
    if (started || !refusedAsBadRequest(e)) throw e
    yield* stream(bare)
    noTools.add(key)
  }
}

