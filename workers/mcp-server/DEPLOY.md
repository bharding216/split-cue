# SplitCue MCP Server — Deployment Guide

## Prerequisites

1. Cloudflare account with `splitcue.app` zone
2. Supabase project with the migration applied
3. Secrets configured in Wrangler

## Step 1: Create the KV namespace

```bash
cd workers/mcp-server
npx wrangler kv namespace create MCP_AUTH_CODES
```

Update the `id` in `wrangler.jsonc` with the returned namespace ID.

## Step 2: Set secrets

```bash
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put JWT_SIGNING_SECRET
```

Generate a strong JWT signing secret:
```bash
node -e "console.log(require('crypto').randomBytes(64).toString('base64url'))"
```

## Step 3: Add DNS record

Add a CNAME record in Cloudflare DNS:
- Name: `mcp`
- Target: `splitcue-mcp.workers.dev` (or use the route in wrangler.jsonc)

## Step 4: Apply the Supabase migration

```bash
cd ../..
supabase db push
```

Or apply manually:
```bash
supabase migration up --file supabase/migrations/20261203190000_create_mcp_connections.sql
```

## Step 5: Deploy

```bash
cd workers/mcp-server
npx wrangler deploy
```

## Step 6: Verify deployment

```bash
curl https://mcp.splitcue.app/.well-known/oauth-protected-resource
curl https://mcp.splitcue.app/.well-known/oauth-authorization-server
curl https://mcp.splitcue.app/health
```

## Step 7: Connect to ChatGPT

1. Go to [ChatGPT Plugins](https://chatgpt.com/plugins)
2. Click the **+** button, then **Add custom MCP server**
3. Enter:
   - **Name:** SplitCue
   - **Description:** View your workouts and create new ones in SplitCue
   - **Server URL:** `https://mcp.splitcue.app/mcp`
4. Under **Authentication**, select **OAuth**
5. Under **Scopes**, enter: `workouts:read workouts:write`
6. Review the risk warning and confirm
7. Click **Create as a plugin**

## Step 8: Test the example prompts

After connecting and authenticating, test these prompts:

**Read tools:**
1. "How did my run go this morning?"
2. "Compare my last three interval workouts."
3. "Am I getting faster over the past month?"
4. "How consistently am I hitting my target pace?"
5. "How has my heart rate changed at similar running paces?"

**Write tools:**
6. "Create a 30-minute tempo run with warmup and cooldown."
7. "Build me a 6x800m interval workout with 400m recovery jogs."
8. "Based on my recent workouts, build me something for tomorrow."

## Validation checklist

- [ ] OAuth consent page renders with SplitCue branding
- [ ] Consent page shows write permissions when `workouts:write` is in scope
- [ ] OTP email is sent and verification works
- [ ] Token exchange returns access + refresh tokens
- [ ] `list_workouts` returns recent workouts
- [ ] `get_workout` returns full detail with splits
- [ ] `compare_workouts` shows trend analysis
- [ ] `get_training_summary` aggregates a date range
- [ ] `create_workout` saves a workout to cloud_workouts
- [ ] Created workout syncs to the app on next foreground
- [ ] `create_workout` is hidden when only `workouts:read` scope is granted
- [ ] Empty history returns friendly message
- [ ] Missing metrics show as null, not zero
- [ ] Another user's data is never accessible
- [ ] In-app ChatGPT card shows connection status
- [ ] In-app disconnect revokes the connection
- [ ] Revoking access stops tool calls
- [ ] Expired tokens trigger re-auth
