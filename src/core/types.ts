// The Antares core's public contract. An "edition" (Capella for everyday people, Scorpius for
// government and defense, and any future product) plugs into the core by describing who it is
// and what it is allowed to do. The core does the rest: picking models, falling back when one
// fails, multi-model research, and an audit trail.
import type { ProviderId, ProviderInfo, RehuaMode } from "./providers";

export type { ProviderId, ProviderInfo, RehuaMode };

/** "chat" talks to one model; "research" is Deep Dive: evidence, a panel of models, then a cross-checked answer. */
export type Mode = "chat" | "research";
export type ModelChoice = ProviderId | "auto";

/** Where a reply will be read or heard (chat, voice, vehicle, helmet...). Each edition names its own. */
export type Surface = string;

export type Source = { url: string; title: string };

export type PanelEntry = {
  provider: string;
  name: string;
  company: string;
  model: string;
  text?: string;
  error?: string;
};

export type CoreMessage = { role: "user" | "assistant"; text: string };

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "status"; text: string }
  | { type: "source"; source: Source }
  | { type: "model"; provider: ProviderId; name: string }
  | { type: "panel"; entry: PanelEntry }
  | { type: "error"; message: string };

/** What an edition is allowed to do. The core enforces these; the edition cannot bypass them. */
export type EditionPolicy = {
  /**
   * How independent the edition runs. "env" follows the REHUA_MODE setting (see providers.ts);
   * a fixed value ignores it, e.g. Scorpius is always "independent" (Rehua's own model only).
   */
  independence: RehuaMode | "env";
  /**
   * The only models this edition may use, best first. Omit to allow every model the
   * independence mode allows (except models dedicated to another edition).
   */
  models?: ProviderId[];
  /** Regions a model may process data in. Omit to allow every region. */
  regions?: string[];
  /** Whether a model may search the public web while answering. */
  webSearch: boolean;
  /** Whether multi-model research (Deep Dive) is offered. */
  research: boolean;
  /** How many models to try, in order, before giving up on a reply. */
  maxAttempts: number;
  /**
   * Advisory only: the edition's AI recommends and a person decides. The core adds this rule to
   * every prompt and marks every audit record with it.
   */
  humanDecides: boolean;
};

/** One line in the audit trail. Holds no message content, only what happened. */
export type AuditRecord = {
  edition: string;
  requestId: string;
  at: string;
  mode: Mode;
  surface: Surface;
  tried: ProviderId[];
  answeredBy?: ProviderId;
  ok: boolean;
  error?: string;
  humanDecides: boolean;
};

export type EditionPersona = {
  /** Who the AI is, shared by every prompt in this edition. */
  identity: string;
  /** How it behaves. */
  character: string;
  /** Speaking style per surface. The first key is the default surface. */
  surfaces: Record<Surface, string>;
};

/** The plug-in interface. Implement this to put a new product on the Antares core. */
export type Edition = {
  id: string;
  name: string;
  persona: EditionPersona;
  policy: EditionPolicy;
  /** Where audit records go. Omit for no audit trail. */
  audit?: (record: AuditRecord) => void;
  /** Placeholder replies when no model is connected (a demo server). Omit to return an error instead. */
  demo?: {
    chat: (prompt: string) => AsyncGenerator<StreamEvent>;
    research: (prompt: string) => AsyncGenerator<StreamEvent>;
  };
};

export type ChatRequest = {
  history: CoreMessage[];
  choice?: ModelChoice;
  surface?: Surface;
};

/** What every edition gets back from createCore(). */
export type AntaresCore = {
  edition: Edition;
  /** Streams a single-model reply (with automatic routing and fallback). */
  chat(req: ChatRequest): AsyncGenerator<StreamEvent>;
  /** Streams a Deep Dive. Throws if the edition's policy turns research off. */
  research(req: ChatRequest): AsyncGenerator<StreamEvent>;
  /** Runs chat or research by mode. */
  run(mode: Mode, req: ChatRequest): AsyncGenerator<StreamEvent>;
  /** One complete answer to a one-off task with its own instructions (used by tools like Shield). */
  ask(system: string, prompt: string): Promise<{ provider: ProviderInfo; text: string }>;
  /** Models this edition may use right now. */
  providers(): ProviderInfo[];
  /** True when at least one model is connected and allowed. */
  live(): boolean;
  isSurface(v: unknown): v is Surface;
  /** The full system prompt for a conversation on a surface. */
  systemPrompt(surface?: Surface): string;
};
