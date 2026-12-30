// The Antares core engine: one AI brain shared by every edition. createCore(edition) returns
// the edition's view of it, with the edition's persona and policy applied to every call.
import { randomUUID } from "node:crypto";
import { askClaude, claudeStream, type ClaudeMessage } from "./claude";
import { HUMAN_DECIDES, evidencePrompt, panelPrompt, synthesisPrompt, systemPrompt as buildPrompt, defaultSurface } from "./prompts";
import {
  askCompatible,
  availableProviders,
  panelProviders,
  rehuaMode,
  streamCompatible,
  type ProviderId,
  type ProviderInfo,
  type RehuaMode,
} from "./providers";
import { routeTask, type Task } from "./router";
import type {
  AntaresCore,
  AuditRecord,
  ChatRequest,
  CoreMessage,
  Edition,
  Mode,
  ModelChoice,
  PanelEntry,
  Source,
  StreamEvent,
  Surface,
} from "./types";

type StreamOpts = { effort: "low" | "medium" | "high"; searches: number };

const toClaude = (history: CoreMessage[]): ClaudeMessage[] =>
  history.filter((m) => m.text.trim()).map((m) => ({ role: m.role, content: m.text }));

const toSimple = (messages: ClaudeMessage[]) =>
  messages.map((m) => ({
    role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: typeof m.content === "string" ? m.content : "",
  }));

const PANEL_TIMEOUT_MS = 120_000;

export function createCore(edition: Edition): AntaresCore {
  const policy = edition.policy;
  const mode = (): RehuaMode => (policy.independence === "env" ? rehuaMode() : policy.independence);
  const inRegion = (p: ProviderInfo) => !policy.regions || policy.regions.includes(p.region);
  const permitted = (p: ProviderInfo) =>
    (!p.dedicatedTo || p.dedicatedTo === edition.id) && (!policy.models || policy.models.includes(p.id));
  /** Allowed models, best first: the edition's own order when it lists its models. */
  const providers = () => {
    const list = availableProviders(mode()).filter((p) => inRegion(p) && permitted(p));
    const order = policy.models;
    return order ? list.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : list;
  };
  const has = (id: ProviderId) => providers().some((p) => p.id === id);
  const isSurface = (v: unknown): v is Surface => typeof v === "string" && v in edition.persona.surfaces;
  const surfaceOf = (v?: Surface) => (isSurface(v) ? v : defaultSurface(edition));

  /** Picks the models for a chat, best first: the user's choice if allowed, else routed by task. */
  function resolve(choice: ModelChoice, text: string): { candidates: ProviderInfo[]; task?: Task } | null {
    const available = providers();
    if (choice !== "auto") {
      const target = available.find((p) => p.id === choice);
      return target ? { candidates: [target] } : null;
    }
    // An edition with its own fixed model list (Scorpius) uses that order, not task routing.
    if (policy.models) return available.length ? { candidates: available } : null;
    const { task, prefer } = routeTask(text, mode());
    const ranked = prefer.map((id) => available.find((p) => p.id === id)).filter((p): p is ProviderInfo => Boolean(p));
    const candidates = ranked.length ? ranked : available.slice(0, 1);
    return candidates.length ? { candidates, task } : null;
  }

  async function* streamFrom(target: ProviderInfo, system: string, messages: ClaudeMessage[], opts: StreamOpts) {
    if (target.id === "claude") {
      yield* claudeStream({ system, messages, ...opts, searches: policy.webSearch ? opts.searches : 0 });
      return;
    }
    for await (const text of streamCompatible(target.id, system, toSimple(messages))) {
      yield { type: "text", text } as StreamEvent;
    }
  }

  /** Tries each candidate in turn; if one fails before saying anything, the next one answers. */
  async function* withFallback(
    candidates: ProviderInfo[],
    label: (p: ProviderInfo) => string,
    system: string,
    messages: ClaudeMessage[],
    opts: StreamOpts,
  ): AsyncGenerator<StreamEvent> {
    const tries = candidates.slice(0, Math.max(1, policy.maxAttempts));
    for (const [i, target] of tries.entries()) {
      yield { type: "model", provider: target.id, name: label(target) };
      let produced = false;
      try {
        for await (const ev of streamFrom(target, system, messages, opts)) {
          if (ev.type === "text") produced = true;
          yield ev;
        }
        return;
      } catch (err) {
        const next = tries.at(i + 1);
        if (produced || !next) throw err;
        console.error(`${target.name} failed; falling back to ${next.name}`, err);
        yield { type: "status", text: `${target.name} was unavailable, so ${next.name} is answering…` };
      }
    }
  }

  async function* chatInner(req: ChatRequest): AsyncGenerator<StreamEvent> {
    const last = req.history.at(-1)?.text ?? "";
    const choice = req.choice ?? "auto";
    if (!providers().length) {
      if (edition.demo) yield* edition.demo.chat(last);
      else yield { type: "error", message: `No approved AI model is connected for ${edition.name} yet.` };
      return;
    }
    const routed = resolve(choice, last);
    if (!routed) {
      yield { type: "error", message: `That model isn't available for ${edition.name} on this server.` };
      return;
    }
    yield* withFallback(
      routed.candidates,
      (p) => (routed.task ? `${p.name} · Auto picked for ${routed.task}` : p.name),
      buildPrompt(edition, surfaceOf(req.surface)),
      toClaude(req.history),
      { effort: "low", searches: 3 },
    );
  }

  /** Who writes the final Deep Dive answer, best first. Rehua's own model leads outside hybrid mode. */
  function synthesisCandidates(): ProviderInfo[] {
    if (policy.models) return providers();
    const lead: ProviderId[] = mode() === "hybrid" ? ["claude", "rehua"] : ["rehua", "claude"];
    const available = providers();
    const first = lead.map((id) => available.find((p) => p.id === id)).filter((p): p is ProviderInfo => Boolean(p));
    return [...first, ...available.filter((p) => !lead.includes(p.id))];
  }

  async function askOne(p: ProviderInfo, system: string, prompt: string): Promise<string> {
    return p.id === "claude" ? askClaude(system, prompt) : askCompatible(p.id, system, prompt);
  }

  async function askPanelist(p: ProviderInfo, prompt: string): Promise<PanelEntry> {
    const base = { provider: p.id, name: p.name, company: p.company, model: p.model };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("took too long to answer")), PANEL_TIMEOUT_MS);
      });
      const text = await Promise.race([askOne(p, panelPrompt(edition), prompt), timeout]);
      return text ? { ...base, text } : { ...base, error: "returned an empty answer" };
    } catch (err) {
      console.error(`Deep Dive panelist ${p.id} failed`, err);
      // Users see a plain reason; provider error details stay in the server log.
      const timedOut = err instanceof Error && err.message === "took too long to answer";
      return { ...base, error: timedOut ? "took too long to answer" : "was unavailable right now" };
    } finally {
      clearTimeout(timer);
    }
  }

  async function* researchInner(req: ChatRequest): AsyncGenerator<StreamEvent> {
    const history = req.history;
    const question = history.at(-1)?.text ?? "";
    if (!providers().length) {
      if (edition.demo) yield* edition.demo.research(question);
      else yield { type: "error", message: `No approved AI model is connected for ${edition.name} yet.` };
      return;
    }
    const context = history
      .slice(-7, -1)
      .map((m) => `${m.role === "user" ? "User" : edition.name}: ${m.text.slice(0, 1500)}`)
      .join("\n\n");

    // 1. Evidence: Claude searches the web and writes a neutral brief. Without Claude or web
    //    search (independent mode, or a policy that forbids it) the panel answers from its own knowledge.
    const sources: Source[] = [];
    let brief = "";
    if (policy.webSearch && has("claude")) {
      yield { type: "status", text: "Gathering evidence from the web…" };
      for await (const ev of claudeStream({ system: evidencePrompt(edition), messages: toClaude(history), effort: "medium", searches: 8 })) {
        if (ev.type === "source") {
          sources.push(ev.source);
          yield ev;
        } else if (ev.type === "text") {
          brief += ev.text;
        } else if (ev.type === "status") {
          yield { type: "status", text: "Searching the web…" };
        } else if (ev.type === "error") {
          yield ev;
          return;
        }
      }
    } else {
      yield { type: "status", text: "Web search isn't connected, so the panel will answer from its own knowledge…" };
    }
    const sourceList = sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}`).join("\n");
    const casePrompt = `${context ? `Earlier conversation:\n${context}\n\n` : ""}Question: ${question}

Evidence brief:
${brief || "(No web evidence was gathered.)"}

Sources:
${sourceList || "(none)"}`;

    // 2. Panel: every allowed model answers independently, in parallel.
    const core = policy.models ? [] : panelProviders(mode()).filter((p) => inRegion(p) && permitted(p));
    const panel = core.length ? core : providers();
    yield { type: "status", text: `Consulting ${panel.length} AI model${panel.length === 1 ? "" : "s"}: ${panel.map((p) => p.name).join(", ")}…` };
    const pending = new Map(panel.map((p) => [p.id, askPanelist(p, casePrompt).then((entry) => ({ id: p.id, entry }))]));
    const results: PanelEntry[] = [];
    while (pending.size) {
      const { id, entry } = await Promise.race(pending.values());
      pending.delete(id);
      results.push(entry);
      yield { type: "panel", entry };
    }

    // 3. Synthesis: one model cross-checks the panel against the evidence and writes the answer.
    yield { type: "status", text: "Cross-checking the models and writing your answer…" };
    const panelText = results
      .map((r) => `### ${r.name} (${r.company}, ${r.model})\n${r.error ? `Did not answer: ${r.error}` : r.text}`)
      .join("\n\n");
    yield* withFallback(
      synthesisCandidates(),
      () => `${edition.name} Deep Dive`,
      synthesisPrompt(edition),
      [{ role: "user", content: `${casePrompt}\n\nPanel answers:\n\n${panelText}` }],
      { effort: "high", searches: 0 },
    );
  }

  /** Runs a stream and writes one audit record when it ends (no message content is recorded). */
  async function* audited(runMode: Mode, req: ChatRequest, inner: AsyncGenerator<StreamEvent>): AsyncGenerator<StreamEvent> {
    if (!edition.audit) {
      yield* inner;
      return;
    }
    const record: AuditRecord = {
      edition: edition.id,
      requestId: randomUUID(),
      at: new Date().toISOString(),
      mode: runMode,
      surface: surfaceOf(req.surface),
      tried: [],
      ok: true,
      humanDecides: policy.humanDecides,
    };
    try {
      for await (const ev of inner) {
        if (ev.type === "model" && !record.tried.includes(ev.provider)) record.tried.push(ev.provider);
        if (ev.type === "model") record.answeredBy = ev.provider;
        if (ev.type === "error") {
          record.ok = false;
          record.error = ev.message;
        }
        yield ev;
      }
    } catch (err) {
      record.ok = false;
      record.error = err instanceof Error ? err.message : "failed";
      throw err;
    } finally {
      if (!record.ok) record.answeredBy = undefined;
      try {
        edition.audit(record);
      } catch (err) {
        console.error("Audit sink failed", err);
      }
    }
  }

  const chat = (req: ChatRequest) => audited("chat", req, chatInner(req));

  function research(req: ChatRequest) {
    if (!policy.research) throw new Error(`Deep Dive is turned off for ${edition.name}.`);
    return audited("research", req, researchInner(req));
  }

  return {
    edition,
    chat,
    research,
    run: (m, req) => (m === "research" ? research(req) : chat(req)),
    async ask(system, prompt) {
      const list = providers();
      if (!list.length) throw new Error(`No approved AI model is connected for ${edition.name} yet.`);
      const ranked = policy.models || mode() === "hybrid" ? list : [...list].sort((a, b) => Number(b.id === "rehua") - Number(a.id === "rehua"));
      let lastErr: unknown;
      for (const p of ranked.slice(0, Math.max(1, policy.maxAttempts))) {
        try {
          const text = await askOne(p, policy.humanDecides ? `${system}\n\n${HUMAN_DECIDES}` : system, prompt);
          return { provider: p, text };
        } catch (err) {
          lastErr = err;
          console.error(`${p.name} failed in ask()`, err);
        }
      }
      throw lastErr;
    },
    providers,
    live: () => providers().length > 0,
    isSurface,
    systemPrompt: (surface) => buildPrompt(edition, surfaceOf(surface)),
  };
}
