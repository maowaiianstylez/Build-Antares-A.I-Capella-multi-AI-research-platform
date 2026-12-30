# Antares core

The shared AI brain behind every Rehua product. Products plug in as **editions**; the core never
knows which product is calling beyond what the edition tells it.

```
            ┌──────────────┐   ┌───────────────┐
            │   Capella    │   │   Scorpius    │   ...future editions
            │ (consumer)   │   │ (defense)     │
            └──────┬───────┘   └───────┬───────┘
                   │ Edition: persona + policy
            ┌──────▼───────────────────▼───────┐
            │          Antares core            │
            │ routing · fallback · Deep Dive   │
            │ prompts · audit trail            │
            └──────┬───────────────────────────┘
                   │ providers.ts
   Rehua's own models (REHUA_LLM_URL, SCORPIUS_LLM_URL)  ·  partner models (only where allowed)
```

## Plugging in an edition

```ts
import { createCore, type Edition } from "@/core";

const MY_EDITION: Edition = {
  id: "my-edition",
  name: "My Edition",
  persona: {
    identity: "Who the AI is.",
    character: "How it behaves.",
    surfaces: { chat: "Text chat style.", voice: "Spoken style." }, // first one is the default
  },
  policy: {
    independence: "env",   // or "hybrid" | "rehua-first" | "independent"
    models: undefined,     // optional allow-list, best first, e.g. ["rehua"]
    regions: ["US"],       // optional: where models may process data
    webSearch: true,
    research: true,
    maxAttempts: 3,
    humanDecides: false,   // true = advisory only; added to every prompt and audit record
  },
  audit: (record) => console.info(record), // optional; records never contain message content
};

export const myEdition = createCore(MY_EDITION);

for await (const ev of myEdition.chat({ history: [{ role: "user", text: "Hi" }], surface: "voice" })) {
  // ev: text | status | source | model | panel | error
}
```

What the core guarantees, whatever the edition asks for:

- A model dedicated to one edition (like Scorpius's own model) is never used by another.
- In `independent` mode only self-hosted models are used, so no outside AI sees the data.
- Models outside the edition's `regions` or `models` list are never called.
- If a model fails before it says anything, the next allowed model answers (up to `maxAttempts`).

The end state for every edition is `independent`: Rehua's own models only.
