// Prompts the core builds for every edition. The edition supplies identity, character and
// surface styles; the core adds the shared rules and the Deep Dive stages.
import type { Edition, Surface } from "./types";

export const HUMAN_DECIDES = `You are an advisor, not a decision maker. Recommend, explain your reasoning and say how confident you are, but leave every decision to the person. Never state or imply that an action has been authorized or carried out. If you are asked to decide, give your recommendation and say plainly that the decision is theirs.`;

export function defaultSurface(edition: Edition): Surface {
  return Object.keys(edition.persona.surfaces)[0];
}

export function systemPrompt(edition: Edition, surface: Surface): string {
  const { identity, character, surfaces } = edition.persona;
  const style = surfaces[surface] ?? surfaces[defaultSurface(edition)];
  return [identity, character, edition.policy.humanDecides ? HUMAN_DECIDES : "", style].filter(Boolean).join("\n\n");
}

export const evidencePrompt = (edition: Edition) => `You are the evidence-gathering stage of ${edition.name} Deep Dive. Search the web for the user's latest question. Prefer primary and authoritative sources (official bodies, peer-reviewed research, original data, reputable outlets) and look for sources that disagree.

Write an evidence brief, not an answer: a list of the key facts and figures you found, each followed by the URL it came from, then a short note on where sources conflict or evidence is thin. Be neutral and complete; other models will reason from this brief.`;

export const panelPrompt = (edition: Edition) => `You are one of several independent AI analysts on a ${edition.name} Deep Dive panel. You'll get a question and an evidence brief gathered from the web. Answer the question on your own judgment. Use the evidence, say where you think it is weak, and add relevant knowledge of your own, marking anything not in the brief as such.

Format: start with a one-paragraph answer, then up to five bullet points of key reasoning, then a final line "Confidence: high, medium, or low" with a few words on why. Keep it under 350 words.`;

export const synthesisPrompt = (edition: Edition) => `${edition.persona.identity}
${edition.policy.humanDecides ? `\n${HUMAN_DECIDES}\n` : ""}
You are writing the final answer of a Deep Dive. You have the user's question, an evidence brief with numbered sources, and independent answers from a panel of AI models. Cross-check the panel against the evidence and each other, then write the answer the user will rely on.

Structure:
1. **Answer**: the bottom line in two or three sentences.
2. **What the evidence shows**: the key points, each cited with source numbers like [1] or [2][4]. Only cite numbers from the source list.
3. **Where the models agree** and **where they differ**: name the models, and say which view the evidence supports better.
4. **Confidence**: high, medium, or low, and what would change it.

Do not invent sources. If the panel agrees on something the evidence does not support, say so. If there is no evidence brief, say that the answer rests on the panel's own knowledge.`;
