-- MCP connection tracking for ChatGPT plugin integration.
-- Stores refresh token hashes for OAuth 2.1 token refresh and revocation.

create table if not exists mcp_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  refresh_token_hash text not null,
  client_id text not null,
  scopes text[] not null default '{workouts:read}',
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

alter table mcp_connections enable row level security;

-- Users can view their own connections (for in-app management UI)
create policy "Users read own connections"
  on mcp_connections for select
  using (auth.uid() = user_id);

-- Users can revoke their own connections
create policy "Users revoke own connections"
  on mcp_connections for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists idx_mcp_connections_user
  on mcp_connections(user_id);

create index if not exists idx_mcp_connections_refresh
  on mcp_connections(refresh_token_hash)
  where revoked_at is null;
