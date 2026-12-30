import { afterEach, describe, expect, it, vi } from "vitest"
import { BUILTIN_PROVIDERS, streamProvider } from "./index"

afterEach(() => vi.unstubAllGlobals())

const ok = () => new Response('data: {"choices":[{"delta":{"content":"hey"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { status: 200 })
const no = (text: string, status = 400) => new Response(text, { status })

async function run(id: string, model: string, tools = false) {
  const p = BUILTIN_PROVIDERS.find((b) => b.id === id)!
  const req = { model, thinkingOff: true, tools: tools ? [{ name: "look", description: "", parameters: {} }] : [], messages: [{ role: "user" as const, text: "hi" }] }
  for await (const _ of streamProvider(p, "k", req, new AbortController().signal)) { /* drain */ }
}
function serve(...first: Response[]) {
  const fetch = vi.fn(async (_url: string, _init: { body: string }) => first.shift() ?? ok())
  vi.stubGlobal("fetch", fetch)
  return () => fetch.mock.calls.map((c) => {
    const { reasoning, reasoning_effort, thinking, think, output_config } = JSON.parse(c[1].body)
    return JSON.parse(JSON.stringify({ reasoning, reasoning_effort, thinking, think, output_config }))
  })
}

describe("thinking off", () => {
  it("uses each provider's own switch", async () => {
    for (const [id, fields] of [
      ["ollama", { reasoning: { effort: "none" }, think: false }],
      ["openai", { reasoning: { effort: "none" } }],
      ["anthropic", { thinking: { type: "disabled" } }],
      ["minimax", { thinking: { type: "disabled" } }],
      ["deepseek", { thinking: { type: "disabled" } }],
      ["openrouter", { reasoning: { effort: "none" } }],
      ["together", { reasoning: { enabled: false } }],
      ["groq", { reasoning_effort: "none" }],
    ] as const) {
      const sent = serve()
      await run(id, "switch")
      expect(sent(), id).toEqual([fields])
    }
  })

  it("steps down for a model that cannot stop, and remembers what it took", async () => {
    const sent = serve(no("reasoning_effort: none is not supported"), no("invalid reasoning_effort minimal", 422))
    await run("groq", "always-thinks")
    await run("groq", "always-thinks")
    expect(sent()).toEqual(["none", "minimal", "low", "low"].map((reasoning_effort) => ({ reasoning_effort })))
  })

  it("gives a Claude model that always thinks its lowest effort", async () => {
    const sent = serve(no('"thinking.type.disabled" is not supported for this model'))
    await run("anthropic", "claude-opus-5-5")
    expect(sent()).toEqual([{ thinking: { type: "disabled" } }, { output_config: { effort: "low" } }])
  })

  it("drops the fields on a refusal that does not say why", async () => {
    const sent = serve(no("bad request"))
    await run("perplexity", "sonar")
    expect(sent()).toEqual([{ reasoning_effort: "none" }, {}])
  })

  it("still drops tools for a model that takes none", async () => {
    const refusal = () => no("m does not support tools")
    const sent = serve(refusal(), refusal())
    await run("mistral", "no-tools", true)
    expect(sent()).toEqual([{ reasoning_effort: "none" }, {}, { reasoning_effort: "none" }])
  })

  it("does not repeat a request that failed for another reason", async () => {
    for (const res of [no("no", 401), no("the input length exceeds the context length")]) {
      const sent = serve(res)
      await expect(run("xai", "other")).rejects.toThrow(/HTTP/)
      expect(sent()).toHaveLength(1)
    }
  })
})
