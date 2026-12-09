/**
 * revenuecat-webhook — receives RevenueCat webhook events and syncs
 * the `subscriptions` table in Supabase.
 *
 * Handled event types:
 *   INITIAL_PURCHASE  → upsert subscription (tier: pro, status: active)
 *   RENEWAL           → update period dates, keep status active
 *   CANCELLATION      → set status: canceled, canceled_at
 *   EXPIRATION        → set status: expired
 *   UNCANCELLATION    → revert to status: active, clear canceled_at
 *   PRODUCT_CHANGE    → update product identifier + period
 *
 * Auth: validated via REVENUECAT_WEBHOOK_SECRET (set both here and
 * in RevenueCat dashboard → Integrations → Webhooks → Authorization).
 *
 * Env vars:
 *   REVENUECAT_WEBHOOK_SECRET — shared secret for webhook verification
 *   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY — standard Supabase env
 */

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("REVENUECAT_WEBHOOK_SECRET") ?? "";

const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
};

function mapStore(store?: string): "apple" | "google" | null {
  if (store === "APP_STORE") return "apple";
  if (store === "PLAY_STORE") return "google";
  return null;
}

interface RCWebhookEvent {
  type: string;
  app_user_id: string;
  original_app_user_id?: string;
  product_id: string;
  entitlement_ids?: string[];
  period_type?: string; // NORMAL, TRIAL, INTRO
  purchased_at_ms?: number;
  expiration_at_ms?: number;
  store?: string;
  environment?: string;
  cancel_reason?: string;
}

interface RCWebhookPayload {
  api_version: string;
  event: RCWebhookEvent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  // Verify webhook secret via Authorization header.
  // RevenueCat sends: Authorization: Bearer <secret>
  if (WEBHOOK_SECRET) {
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (token !== WEBHOOK_SECRET) {
      console.error("[revenuecat-webhook] Invalid webhook secret");
      return new Response("Unauthorized", { status: 401 });
    }
  } else {
    console.warn(
      "[revenuecat-webhook] REVENUECAT_WEBHOOK_SECRET not set — accepting all requests (insecure)",
    );
  }

  let payload: RCWebhookPayload;
  try {
    payload = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const event = payload.event;
  if (!event?.type || !event?.app_user_id) {
    console.error("[revenuecat-webhook] Missing event type or app_user_id");
    return new Response("Bad request", { status: 400 });
  }

  // RevenueCat may use an aliased ID; prefer original_app_user_id
  // which should be the Supabase user UUID we set via Purchases.logIn().
  const userId = event.original_app_user_id || event.app_user_id;

  // Skip sandbox events in production unless specifically testing
  if (event.environment === "SANDBOX") {
    console.log(`[revenuecat-webhook] Skipping sandbox event: ${event.type} for ${userId}`);
    return new Response(JSON.stringify({ ok: true, skipped: "sandbox" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const now = new Date().toISOString();
  const provider = mapStore(event.store);
  const periodStart = event.purchased_at_ms
    ? new Date(event.purchased_at_ms).toISOString()
    : now;
  const periodEnd = event.expiration_at_ms
    ? new Date(event.expiration_at_ms).toISOString()
    : null;

  console.log(
    `[revenuecat-webhook] ${event.type} | user=${userId} | product=${event.product_id} | store=${event.store}`,
  );

  switch (event.type) {
    case "NON_RENEWING_PURCHASE": {
      // Lifetime unlock — no expiration, never renews.
      const upsertData: Record<string, unknown> = {
        user_id: userId,
        tier: "pro",
        status: "active",
        provider,
        provider_subscription_id: event.product_id ?? null,
        purchase_type: "lifetime",
        current_period_start: periodStart,
        current_period_end: null,
        canceled_at: null,
        updated_at: now,
      };

      const { error } = await adminClient
        .from("subscriptions")
        .upsert(upsertData, { onConflict: "user_id" });

      if (error) {
        console.error("[revenuecat-webhook] Lifetime upsert failed:", error);
        return new Response(
          JSON.stringify({ error: "Database upsert failed" }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
      }

      console.log(`[revenuecat-webhook] Lifetime purchase synced for user ${userId}`);
      break;
    }

    case "INITIAL_PURCHASE":
    case "RENEWAL":
    case "UNCANCELLATION": {
      const isTrial = event.period_type === "TRIAL";
      const upsertData: Record<string, unknown> = {
        user_id: userId,
        tier: "pro",
        status: isTrial ? "trialing" : "active",
        provider,
        provider_subscription_id: event.product_id ?? null,
        purchase_type: "subscription",
        current_period_start: periodStart,
        current_period_end: periodEnd,
        updated_at: now,
      };

      if (isTrial) {
        upsertData.trial_started_at = periodStart;
        upsertData.trial_ends_at = periodEnd;
      }

      if (event.type === "UNCANCELLATION") {
        upsertData.canceled_at = null;
      }

      const { error } = await adminClient
        .from("subscriptions")
        .upsert(upsertData, { onConflict: "user_id" });

      if (error) {
        console.error(`[revenuecat-webhook] Upsert failed for ${event.type}:`, error);
        return new Response(
          JSON.stringify({ error: "Database upsert failed" }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
      }

      console.log(`[revenuecat-webhook] ${event.type} synced for user ${userId}`);
      break;
    }

    case "CANCELLATION": {
      const { error } = await adminClient
        .from("subscriptions")
        .update({
          status: "canceled",
          canceled_at: now,
          updated_at: now,
        })
        .eq("user_id", userId);

      if (error) {
        console.error("[revenuecat-webhook] Cancellation update failed:", error);
      } else {
        console.log(`[revenuecat-webhook] Cancellation recorded for user ${userId}`);
      }
      break;
    }

    case "EXPIRATION": {
      const { error } = await adminClient
        .from("subscriptions")
        .update({
          status: "expired",
          updated_at: now,
        })
        .eq("user_id", userId);

      if (error) {
        console.error("[revenuecat-webhook] Expiration update failed:", error);
      } else {
        console.log(`[revenuecat-webhook] Expiration recorded for user ${userId}`);
      }
      break;
    }

    case "PRODUCT_CHANGE": {
      const { error } = await adminClient
        .from("subscriptions")
        .update({
          provider_subscription_id: event.product_id ?? null,
          current_period_start: periodStart,
          current_period_end: periodEnd,
          updated_at: now,
        })
        .eq("user_id", userId);

      if (error) {
        console.error("[revenuecat-webhook] Product change update failed:", error);
      } else {
        console.log(`[revenuecat-webhook] Product change recorded for user ${userId}`);
      }
      break;
    }

    default:
      console.log(`[revenuecat-webhook] Unhandled event type: ${event.type}`);
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
