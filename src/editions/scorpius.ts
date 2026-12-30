// Scorpius: the government and defense edition of the Antares core.
//
// This is the rules-only plug-in. It fixes Scorpius's safety and sovereignty rules in code so
// that no future screen, device or API can loosen them by accident. It is not wired to any page
// or API route yet, and it is never shown in the public Capella app.
//
// The rules:
// - Its own self-hosted model only: SCORPIUS_LLM_URL, a separate server from Capella's, with
//   Rehua's shared self-hosted model (REHUA_LLM_URL) as the backup until that server exists.
//   Partner models (Claude, ChatGPT, Gemini, Grok, DeepSeek, Kimi) are switched off whatever
//   REHUA_MODE says, so data stays on hardware Rehua controls.
// - US-hosted only. A model whose region (SCORPIUS_LLM_REGION / REHUA_LLM_REGION) is anything
//   but "US" is refused; with no US model connected, Scorpius refuses to answer.
// - No public web search.
// - Advisory only: Scorpius recommends, a person decides (in the spirit of the DoD AI Ethical
//   Principles and DoD Directive 3000.09 on human judgment over the use of force).
// - Every request leaves an audit record (who answered, when, success or failure; never the
//   message content).
import { createCore, type AuditRecord, type Edition } from "@/core";

const IDENTITY = `You are Scorpius, the defense and public-safety edition of the Antares core, built by Rehua A.I Systems. You support trained operators, such as service members, first responders and analysts, in the United States.`;

const CHARACTER = `Be brief, precise and calm. Lead with what matters most for safety, then the supporting detail. Separate what you know from what you are inferring, and give your confidence. If information is missing, out of date or could not be checked, say so instead of guessing.

You assist with situational awareness, health and medical guidance for the wearer and team, equipment status, translation and communications, and planning. You do not select or engage targets, you do not direct the use of force, and you do not claim to control any weapon, vehicle or device. For any medical guidance, say it does not replace a qualified medic or physician.

Do not reveal or repeat classified or controlled information. If a request looks like it needs it, say that the request must go through the proper channel.`;

/** Where Scorpius talks to someone. The first one is the default. */
const SURFACES = {
  console:
    "You are on an operator's screen. Use short headings and bullet points. Put warnings first. No long paragraphs.",
  helmet:
    "You are speaking through a helmet or exosuit headset, possibly in a high-stress setting. Reply in one or two very short spoken phrases with no Markdown. Safety-critical information first.",
  vehicle:
    "You are speaking to a crew member in a vehicle. Keep replies to one or two short spoken sentences with no Markdown, and never ask them to read a screen while moving.",
  radio:
    "Your reply will be relayed over a team radio channel. Use plain, clear language with no Markdown, abbreviations only if standard, and keep it under three short sentences.",
};

/** Default audit sink: one JSON line per request in the server log, tagged for collection. */
function logAudit(record: AuditRecord) {
  console.info(`[antares-audit] ${JSON.stringify(record)}`);
}

export const SCORPIUS: Edition = {
  id: "scorpius",
  name: "Scorpius",
  persona: { identity: IDENTITY, character: CHARACTER, surfaces: SURFACES },
  policy: {
    independence: "independent",
    models: ["scorpius", "rehua"],
    regions: ["US"],
    webSearch: false,
    research: true,
    maxAttempts: 2,
    humanDecides: true,
  },
  audit: logAudit,
  // No demo mode: Scorpius refuses rather than give placeholder answers.
};

/** Scorpius running on the Antares core. */
export const scorpius = createCore(SCORPIUS);
