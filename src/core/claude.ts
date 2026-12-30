// Claude, through the Anthropic SDK. It is the one partner model with live web search wired in.
import Anthropic from "@anthropic-ai/sdk";
import { providerInfo } from "./providers";
import type { StreamEvent } from "./types";

export type ClaudeMessage = Anthropic.Beta.BetaMessageParam;

export async function* claudeStream(opts: {
  system: string;
  messages: ClaudeMessage[];
  effort: "low" | "medium" | "high";
  searches: number;
}): AsyncGenerator<StreamEvent> {
  const client = new Anthropic();
  const messages = [...opts.messages];
  const seen = new Set<string>();

  // Web search runs server-side; a long search can pause the turn, so continue it a few times.
  for (let attempt = 0; attempt < 4; attempt++) {
    const stream = client.beta.messages.stream({
      model: providerInfo("claude").model,
      max_tokens: 64000,
      system: opts.system,
      messages,
      thinking: { type: "adaptive" },
      output_config: { effort: opts.effort },
      ...(opts.searches > 0 && {
        tools: [{ type: "web_search_20260209" as const, name: "web_search" as const, max_uses: opts.searches }],
      }),
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });

    for await (const event of stream) {
      if (event.type === "content_block_start") {
        const block = event.content_block;
        if (block.type === "server_tool_use" && block.name === "web_search") {
          yield { type: "status", text: "Searching the web…" };
        } else if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
          for (const r of block.content) {
            if (!seen.has(r.url)) {
              seen.add(r.url);
              yield { type: "source", source: { url: r.url, title: r.title } };
            }
          }
        }
      } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "text", text: event.delta.text };
      }
    }

    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") {
      yield { type: "error", message: "That request can't be answered." };
      return;
    }
    if (final.stop_reason !== "pause_turn") return;
    messages.push({ role: "assistant", content: final.content as Anthropic.Beta.BetaContentBlockParam[] });
  }
}

/** One complete answer from Claude, without web search. */
export async function askClaude(system: string, prompt: string): Promise<string> {
  let text = "";
  for await (const ev of claudeStream({ system, messages: [{ role: "user", content: prompt }], effort: "low", searches: 0 })) {
    if (ev.type === "text") text += ev.text;
  }
  return text.trim();
}
