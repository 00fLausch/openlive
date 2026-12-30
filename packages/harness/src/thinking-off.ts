import { brainErrorReason } from "@openlive/shared"
import type { ProviderEvent, ProviderInfo } from "./types"

type Fields = Record<string, unknown>

const EFFORT_FORMS: Fields[] = [{ reasoning_effort: "none" }, { reasoning_effort: "minimal" }, { reasoning_effort: "low" }]

/**
 * The request fields that switch thinking off, best first. No two providers agree on the form, and some models
 * (gpt-oss, o3, Claude Opus 5.5, Grok 4.5) cannot stop thinking and answer 400, so each list goes on to the least
 * such a model takes and ends with no field at all: a turn that thinks a little beats a turn that fails.
 */
export function thinkingOffForms(p: ProviderInfo, model: string): Fields[] {
  if (p.protocol === "anthropic") {
    const forms: Fields[] = [{ thinking: { type: "disabled" } }]
    if (!p.quirks?.noThinking) {
      if (/sonnet-5-5/.test(model)) forms.push({ thinking: { type: "between_tools" } }) // the one model that takes it
      forms.push({ output_config: { effort: "low" } })
    }
    return [...forms, {}]
  }
  if (p.protocol === "openai") {
    const forms = ["none", "minimal", "low"].map((effort): Fields => ({ reasoning: { effort } }))
    // Ollama's own switch wins over the effort there. Strata reads the effort.
    if (p.id === "ollama" || p.id === "ollama-cloud") forms.unshift({ reasoning: { effort: "none" }, think: false })
    return [...forms, {}]
  }
  switch (p.id) {
    case "deepseek": return [{ thinking: { type: "disabled" } }, {}]
    case "openrouter": return [{ reasoning: { effort: "none" } }, { reasoning: { effort: "low" } }, {}]
    case "together": return [{ reasoning: { enabled: false } }, { reasoning_effort: "low" }, {}]
    default: return [...EFFORT_FORMS, {}]
  }
}

/** The form each model accepted, so only its first turn pays for the refusals. */
const accepted = new Map<string, number>()

/** Stream with thinking off, stepping to the next form when the server refuses one before anything has streamed. */
export async function* streamThinkingOff(
  p: ProviderInfo,
  model: string,
  stream: (fields: Fields) => AsyncGenerator<ProviderEvent>,
): AsyncGenerator<ProviderEvent> {
  const key = `${p.baseURL}|${model}`
  const forms = thinkingOffForms(p, model)
  const last = forms.length - 1
  let i = accepted.get(key) ?? 0
  while (true) {
    let started = false
    try {
      for await (const ev of stream(forms[i]!)) {
        if (!started) accepted.set(key, i)
        started = true
        yield ev
      }
      return
    } catch (e) {
      const message = e instanceof Error ? e.message : ""
      if (started || i === last || !/^HTTP (400|422)\b/.test(message) || ["context_length", "model_not_found"].includes(brainErrorReason(e))) throw e
      // A refusal that names thinking may take the next form. Any other one is settled by a request without the fields.
      i = /think|reason|effort/i.test(message) ? i + 1 : last
    }
  }
}
