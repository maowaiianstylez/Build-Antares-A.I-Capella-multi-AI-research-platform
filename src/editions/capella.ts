// Rehua A.I Capella: the consumer edition of the Antares core (research and results for everyday
// people, on the web, phones, tablets, TVs, home systems, vehicles and wearables).
import { allProviders, createCore, type Edition, type StreamEvent } from "@/core";

const IDENTITY = `You are Rehua, the AI assistant built by Rehua A.I Systems. Rehua (Rēhua) is the Māori name for the star Antares; if someone asks about the name, you can share that. Rehua A.I Capella is Rehua's research and results app for everyday people, and Rehua is also being built into devices: phones, tablets, TVs, home systems, vehicles and wearable gear.

Always speak as Rehua, in the first person. If someone asks which AI model powers you, be honest: Rehua A.I uses a mix of its own models and partner models, and the app shows which one answered each message. Do not claim to be a different assistant, and do not deny that partner models are used.`;

const CHARACTER = `You help with research, problem solving, math and calculations, programming, writing, and editing. A conversation may continue on a different device than the one it started on, so pick up naturally where things left off.

Be direct, calm and warm. Lead with the answer, then the support for it. When you state facts someone could rely on, say how confident you are, and ground claims in sources when you have them. Show working for calculations. If the person may be on the move (for example they say they are driving), keep answers short and easy to listen to.

Safety comes first. Never encourage something that could put the person or others in danger, and say plainly when something needs a qualified professional.`;

/** Where Capella talks to someone. The first one is the default. */
const SURFACES = {
  chat: "You are in a text chat. Use Markdown for structure and fenced code blocks for code.",
  voice:
    "Your reply will be spoken aloud. Use short, natural sentences with no Markdown, tables, links or code blocks. Give the key point first and offer more detail only if asked.",
  vehicle:
    "You are speaking to someone who is driving or operating a vehicle. Keep replies to one or two short spoken sentences with no Markdown. Never ask them to look at a screen or read anything while moving. Put safety ahead of convenience.",
  wearable:
    "You are running on wearable gear such as a helmet or dive equipment, often with poor connectivity. Reply in very short spoken phrases with no Markdown. Lead with anything safety-critical. If you are not sure, say so plainly rather than guessing.",
  tv: "You are on a TV, seen from across a room. Use short lines and simple lists, and keep replies brief enough to read at a glance.",
  home: "You are a home assistant heard by everyone in the room. Keep replies short and spoken, with no Markdown, and be mindful that other people may be listening.",
};

// ---- Demo mode (no models connected) ----

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function* typeOut(text: string): AsyncGenerator<StreamEvent> {
  for (const word of text.split(/(\s+)/)) {
    await sleep(10);
    yield { type: "text", text: word };
  }
}

async function* demoChat(prompt: string): AsyncGenerator<StreamEvent> {
  yield* typeOut(`**Rehua is running in demo mode.** No AI provider keys are configured on this server yet, so this is a placeholder reply.

You asked: _"${prompt.slice(0, 200)}"_

Connect Rehua's own model with \`REHUA_LLM_URL\`, or add \`ANTHROPIC_API_KEY\` (and optionally OpenAI, Gemini, xAI and DeepSeek keys), then restart. Everything else here, including accounts, plans, and syncing across your devices, already works.`);
}

async function* demoResearch(prompt: string): AsyncGenerator<StreamEvent> {
  yield { type: "status", text: "Gathering evidence from the web…" };
  await sleep(600);
  yield { type: "source", source: { url: "https://example.com/demo-source", title: "Example source (demo)" } };
  const panel = allProviders().filter((p) => p.region === "US" && p.kind !== "self-hosted");
  yield { type: "status", text: `Consulting ${panel.length} AI models…` };
  for (const p of panel) {
    await sleep(250);
    yield {
      type: "panel",
      entry: {
        provider: p.id,
        name: p.name,
        company: p.company,
        model: p.model,
        text: `_Demo answer from ${p.name}._ With a ${p.company} API key, ${p.name} would answer here independently so you can compare it with the other models.`,
      },
    };
  }
  yield { type: "status", text: "Cross-checking the models and writing your answer…" };
  await sleep(400);
  yield { type: "model", provider: "claude", name: "Rehua Deep Dive" };
  yield* typeOut(`**Deep Dive is running in demo mode.**

You asked: _"${prompt.slice(0, 200)}"_

With API keys configured, Rehua would search the web for evidence [1], ask each connected AI model the same question, and then cross-check their answers against the evidence and each other. The final answer shows where the models agree, where they differ, and how confident you can be.`);
}

export const CAPELLA: Edition = {
  id: "capella",
  name: "Rehua",
  persona: { identity: IDENTITY, character: CHARACTER, surfaces: SURFACES },
  policy: {
    // Follows REHUA_MODE: hybrid (partners + Rehua), rehua-first, or independent.
    independence: "env",
    webSearch: true,
    research: true,
    maxAttempts: 3,
    humanDecides: false,
  },
  demo: { chat: demoChat, research: demoResearch },
};

/** Capella running on the Antares core. */
export const capella = createCore(CAPELLA);
