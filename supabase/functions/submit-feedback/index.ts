/**
 * submit-feedback — accepts in-app feedback, stores it, and emails the dev.
 *
 * Legacy POST body (older app versions):
 *   { category: 'bug' | 'idea' | 'other', message: string,
 *     email?: string, open_to_followup: boolean, ...diagnostics }
 *
 * Current POST body:
 *   { sentiment?: 'frustrated' | 'meh' | 'okay' | 'happy' | 'love' | null,
 *     message?: string | null, email?: string, open_to_followup: boolean,
 *     category?: 'bug' | 'idea' | 'other' | null, ...diagnostics }
 *
 * At least one of sentiment or message is required for current clients.
 *
 * Sends a notification email to the developer via Resend so they can read
 * (and reply to) feedback without opening a dashboard.
 *
 * Env vars:
 *   RESEND_API_KEY  — Resend API key
 *   FEEDBACK_TO     — developer email (defaults to brandon@getsurmount.com)
 */

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FEEDBACK_TO = Deno.env.get("FEEDBACK_TO") ?? "brandon@getsurmount.com";
const FEEDBACK_FROM = "SplitCue Feedback <feedback@splitcue.app>";

const CATEGORIES = ["bug", "idea", "other"] as const;
const SENTIMENTS = ["frustrated", "meh", "okay", "happy", "love"] as const;

const CATEGORY_LABELS: Record<string, string> = {
  bug: "🐛 Bug Report",
  idea: "💡 Feature Idea",
  other: "💬 Other Feedback",
};

const SENTIMENT_LABELS: Record<string, string> = {
  frustrated: "😤 Frustrated",
  meh: "😕 Meh",
  okay: "😐 It's okay",
  happy: "😊 Happy",
  love: "🤩 Love it",
};

const MAX_MESSAGE = 5000;
const MAX_EMAIL = 254;
const LEGACY_MIN_MESSAGE_LENGTH = 10;
const LEGACY_MIN_WORD_COUNT = 2;

type Category = (typeof CATEGORIES)[number];
type Sentiment = (typeof SENTIMENTS)[number];

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

function jsonResponse(
  origin: string | null,
  body: Record<string, unknown>,
  status: number,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

function isCategory(value: unknown): value is Category {
  return typeof value === "string" && (CATEGORIES as readonly string[]).includes(value);
}

function isSentiment(value: unknown): value is Sentiment {
  return typeof value === "string" && (SENTIMENTS as readonly string[]).includes(value);
}

function optionalTrimmedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders(origin) });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(origin, { error: "Invalid JSON" }, 400);
  }

  const legacy = body.sentiment === undefined && isCategory(body.category);
  const message = optionalTrimmedString(body.message);
  const email = optionalTrimmedString(body.email);
  const openToFollowup = Boolean(body.open_to_followup);
  const appVersion = typeof body.app_version === "string" ? body.app_version : null;
  const platform = typeof body.platform === "string" ? body.platform : null;
  const osVersion = typeof body.os_version === "string" ? body.os_version : null;
  const deviceModel = typeof body.device_model === "string" ? body.device_model : null;
  const screen = typeof body.screen === "string" ? body.screen : null;

  let category: Category | null = null;
  let sentiment: Sentiment | null = null;

  if (legacy) {
    category = body.category as Category;
    if (!message || message.length > MAX_MESSAGE) {
      return jsonResponse(origin, { error: "Message is required (max 5000 chars)" }, 400);
    }
    const words = message.split(/\s+/).filter((w: string) => w.length > 0);
    if (message.length < LEGACY_MIN_MESSAGE_LENGTH || words.length < LEGACY_MIN_WORD_COUNT) {
      return jsonResponse(
        origin,
        { error: "Please provide a bit more detail so we can help." },
        400,
      );
    }
  } else {
    if (body.category != null && body.category !== "" && !isCategory(body.category)) {
      return jsonResponse(origin, { error: "Invalid category" }, 400);
    }
    if (isCategory(body.category)) category = body.category;

    if (body.sentiment != null && body.sentiment !== "") {
      if (!isSentiment(body.sentiment)) {
        return jsonResponse(origin, { error: "Invalid sentiment" }, 400);
      }
      sentiment = body.sentiment;
    }

    if (message && message.length > MAX_MESSAGE) {
      return jsonResponse(origin, { error: "Message is too long (max 5000 chars)" }, 400);
    }
    if (!sentiment && !message) {
      return jsonResponse(origin, { error: "Add a sentiment or a short note before sending." }, 400);
    }
    if (email && !isValidEmail(email)) {
      return jsonResponse(origin, { error: "Enter a valid email so I can write back." }, 400);
    }
  }

  if (email && email.length > MAX_EMAIL) {
    return jsonResponse(origin, { error: "Email is too long" }, 400);
  }

  // Resolve the authenticated user, if any.
  const authHeader = req.headers.get("authorization") ?? "";
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  const userId = user?.id ?? null;

  // Insert into feedback table using service role so RLS doesn't block.
  const serviceClient = createClient(
    SUPABASE_URL,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Rate limit: max 3 submissions per user (or device fingerprint) in 24 hours.
  const RATE_LIMIT_WINDOW_HOURS = 24;
  const RATE_LIMIT_MAX = 3;
  const windowStart = new Date(
    Date.now() - RATE_LIMIT_WINDOW_HOURS * 60 * 60 * 1000,
  ).toISOString();

  // Build a filter — prefer user_id, fall back to device fingerprint.
  let rateLimitQuery = serviceClient
    .from("feedback")
    .select("id", { count: "exact", head: true })
    .gte("created_at", windowStart);

  if (userId) {
    rateLimitQuery = rateLimitQuery.eq("user_id", userId);
  } else if (deviceModel && platform && osVersion) {
    rateLimitQuery = rateLimitQuery
      .is("user_id", null)
      .eq("device_model", deviceModel)
      .eq("platform", platform)
      .eq("os_version", osVersion);
  }

  const { count: recentCount } = await rateLimitQuery;
  if (recentCount !== null && recentCount >= RATE_LIMIT_MAX) {
    return jsonResponse(
      origin,
      {
        error: "You've sent several messages recently — please wait a bit before sending more.",
      },
      429,
    );
  }

  const { error: insertError } = await serviceClient.from("feedback").insert({
    user_id: userId,
    category,
    sentiment,
    message,
    email,
    open_to_followup: openToFollowup,
    app_version: appVersion,
    platform,
    os_version: osVersion,
    device_model: deviceModel,
    screen,
  });

  if (insertError) {
    console.error("feedback insert error:", insertError);
    return jsonResponse(origin, { error: "Failed to save feedback" }, 500);
  }

  // Send email notification via Resend.
  if (RESEND_API_KEY) {
    try {
      const heading = [
        sentiment ? SENTIMENT_LABELS[sentiment] : null,
        category ? CATEGORY_LABELS[category] : null,
      ].filter(Boolean).join(" · ") || "💬 Feedback";
      const isValid = email ? isValidEmail(email) : false;
      const replyTo = isValid && openToFollowup ? email : undefined;
      const deviceInfo = [
        appVersion ? `App: SplitCue v${appVersion}` : null,
        platform ? `Platform: ${platform}` : null,
        osVersion ? `OS: ${osVersion}` : null,
        deviceModel ? `Device: ${deviceModel}` : null,
        screen ? `Screen: ${screen}` : null,
        userId ? `User ID: ${userId}` : null,
      ].filter(Boolean).join("\n");
      const note = message ?? "(No written note)";

      const textBody = [
        `${heading}`,
        "",
        note,
        "",
        openToFollowup && email ? `✅ Open to follow-up: ${email}${!isValid ? " (invalid email)" : ""}` : "❌ Not open to follow-up",
        "",
        "— Device Info —",
        deviceInfo || "(none)",
      ].join("\n");

      const htmlBody = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px;">
  <h2 style="color: #4ADE80; margin-bottom: 4px;">${heading}</h2>
  <p style="color: #666; font-size: 13px; margin-top: 0;">From SplitCue in-app feedback</p>
  <div style="background: #f5f5f5; padding: 16px; border-radius: 8px; margin: 16px 0;">
    <p style="margin: 0; white-space: pre-wrap;">${note.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>
  </div>
  ${openToFollowup && email
    ? `<p style="color: #22C55E;">✅ Open to follow-up — <strong>${email.replace(/</g, "&lt;")}</strong></p>${
        !isValid ? `\n       <p style="font-size: 13px; color: #E57373;">⚠️ Email looks invalid — can't reply directly.</p>` : ""
      }
       <p style="font-size: 13px; color: #888;">Just reply to this email to respond.</p>`
    : `<p style="color: #888;">❌ Not open to follow-up</p>`
  }
  <hr style="border: none; border-top: 1px solid #eee; margin: 16px 0;">
  <p style="font-size: 12px; color: #999; white-space: pre-line;">${deviceInfo.replace(/</g, "&lt;") || "(no device info)"}</p>
</div>`;

      const emailPayload = {
        from: FEEDBACK_FROM,
        to: [FEEDBACK_TO],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject: `${heading} — SplitCue Feedback`,
        text: textBody,
        html: htmlBody,
      };

      let res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(emailPayload),
      });

      // If Resend rejected due to reply_to, retry without it.
      if (!res.ok && replyTo) {
        const errText = await res.text();
        console.warn("Resend error (retrying without reply_to):", res.status, errText);
        const { reply_to: _, ...payloadWithoutReply } = emailPayload;
        res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payloadWithoutReply),
        });
      }

      if (!res.ok) {
        const errText = await res.text();
        console.error("Resend error:", res.status, errText);
      }
    } catch (err) {
      console.error("Email notification failed:", err);
    }
  } else {
    console.warn("RESEND_API_KEY not set — skipping email notification");
  }

  return jsonResponse(origin, { ok: true }, 200);
});
