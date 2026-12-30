// Capella's connection to the Antares core. The AI brain itself lives in src/core; Capella's
// persona and rules live in src/editions/capella.ts.
import type { Mode, ModelChoice, StreamEvent, Surface } from "@/core";
import { capella } from "@/editions/capella";
import type { ChatMessage } from "./store";

export type { Mode, ModelChoice, StreamEvent };

export const hasApiKey = () => capella.live();

/** Streams Rehua's reply: text, status, sources, which model answered, and Deep Dive panel results. */
export function runAntares(
  history: ChatMessage[],
  mode: Mode,
  choice: ModelChoice = "auto",
  surface: Surface = "chat",
): AsyncGenerator<StreamEvent> {
  return capella.run(mode, { history: history.map(({ role, text }) => ({ role, text })), choice, surface });
}
