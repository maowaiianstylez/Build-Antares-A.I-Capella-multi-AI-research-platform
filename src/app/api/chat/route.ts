import { runAntares, type Mode, type ModelChoice } from "@/lib/antares";
import { isProviderId } from "@/core";
import { capella } from "@/editions/capella";
import { consumeMessage, currentUser } from "@/lib/auth";
import { DEEP_DIVE_COST, PLANS } from "@/lib/plans";
import { notifyUser } from "@/lib/push";
import { appendMessage, getConversation, updateMessage, type PanelEntry, type Source } from "@/lib/store";

const MAX_INPUT = 20_000;

/**
 * POST { conversationId, text, mode, model, device, surface }
 * Streams newline-delimited JSON events back to the sender, and mirrors the reply
 * into the store as it grows so the user's other devices can follow along live.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Please sign in." }, { status: 401 });
  const spaceId = user.spaceId;
  const plan = PLANS[user.plan];

  const body = await request.json().catch(() => null);
  const { conversationId, text, device } = body ?? {};
  const mode: Mode = body?.mode === "research" ? "research" : "chat";
  const choice: ModelChoice = isProviderId(body?.model) ? body.model : "auto";
  // Which device Rehua is speaking on (chat, voice, vehicle, wearable, tv, home); tunes its style.
  const surface = capella.isSurface(body?.surface) ? body.surface : "chat";

  if (mode === "research" && !plan.research) {
    return Response.json(
      { error: "Deep Dive is part of Pro and Max. Upgrade on the pricing page.", upgrade: true },
      { status: 402 },
    );
  }

  if (typeof text !== "string" || !text.trim() || text.length > MAX_INPUT) {
    return Response.json({ error: "Message is empty or too long" }, { status: 400 });
  }
  if (!(await getConversation(spaceId, conversationId))) {
    return Response.json({ error: "Conversation not found" }, { status: 404 });
  }
  if (!(await consumeMessage(user.id, mode === "research" ? DEEP_DIVE_COST : 1))) {
    return Response.json(
      {
        error: `You've used all ${plan.dailyMessages} messages on the ${plan.name} plan today. Upgrade for more, or come back tomorrow.`,
        upgrade: true,
      },
      { status: 429 },
    );
  }

  await appendMessage(spaceId, conversationId, { role: "user", text, device });
  const history = (await getConversation(spaceId, conversationId))!.messages;
  const reply = (await appendMessage(spaceId, conversationId, {
    role: "assistant",
    text: "",
    streaming: true,
  }))!;

  const encoder = new TextEncoder();
  let cancelled = false;
  const stream = new ReadableStream({
    cancel() {
      cancelled = true;
    },
    async start(controller) {
      // If the sending device disconnects (the user walked out the door), keep generating:
      // the reply is still saved and the next device picks it up.
      let open = true;
      const send = (obj: unknown) => {
        if (!open || cancelled) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
        } catch {
          open = false;
        }
      };
      let full = "";
      const sources: Source[] = [];
      const panel: PanelEntry[] = [];
      let modelName: string | undefined;
      let lastSync = 0;
      const sync = (streaming: boolean) =>
        updateMessage(spaceId, conversationId, reply.id, { text: full, sources, panel, modelName, streaming });

      send({ type: "start", messageId: reply.id });
      try {
        for await (const ev of runAntares(history, mode, choice, surface)) {
          if (ev.type === "text") full += ev.text;
          if (ev.type === "source") sources.push(ev.source);
          if (ev.type === "panel") panel.push(ev.entry);
          if (ev.type === "model") modelName = ev.name;
          if (ev.type === "error") full += `\n\n_${ev.message}_`;
          send(ev);
          if (Date.now() - lastSync > 400) {
            lastSync = Date.now();
            await sync(true);
          }
        }
      } catch (err) {
        console.error("Rehua stream failed", err);
        full += "\n\n_Rehua hit an error while answering. Please try again._";
        send({ type: "error", message: "Rehua hit an error while answering." });
      }
      await sync(false);
      send({ type: "done" });
      // A Deep Dive can take a minute or two, so let the person's phone know when it's ready.
      // (The apps don't show the alert while Rehua is open on screen.)
      if (mode === "research") {
        const preview = full.replace(/[#*_`>\[\]]/g, "").trim().slice(0, 120);
        void notifyUser(user.id, "Your Deep Dive is ready", preview || "Tap to read the answer.", "/chat");
      }
      if (open) controller.close();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
