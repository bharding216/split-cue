/**
 * React hook for ChatGPT MCP connection management.
 *
 * Queries the mcp_connections table (via RLS) to check whether the user
 * has an active ChatGPT connection, and provides disconnect functionality.
 *
 * Automatically refreshes when the screen gains focus or the app returns
 * to the foreground.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../analytics/supabaseClient';
import { isInternalBuild } from '../diagnostics/internalFlags';

const MCP_SERVER_URL = 'https://mcp.splitcue.app';

/**
 * Feature flag — controls whether the ChatGPT integration is visible.
 *
 * Production builds hide this until the official plugin listing is live.
 * Internal builds always see it for testing.
 */
export const CHATGPT_INTEGRATION_ENABLED = isInternalBuild;

/**
 * URL for connecting to SplitCue from within ChatGPT. Update this once
 * a verified public listing or direct-connect URL is available.
 * For now, falls back to the web setup guide.
 */
export const CHATGPT_CONNECT_URL = 'https://chatgpt.com';

export type ChatGptConnectionState =
  | 'disconnected'
  | 'connected'
  | 'loading';

export interface ChatGptConnection {
  id: string;
  clientId: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
}

export interface UseChatGptReturn {
  /** Overall connection state. */
  connectionState: ChatGptConnectionState;
  /** Whether the user has an active ChatGPT MCP connection. */
  isConnected: boolean;
  /** Details of the active connection, if any. */
  connection: ChatGptConnection | null;
  /** Whether we're loading the connection status. */
  loading: boolean;
  /** Whether a disconnect is in progress. */
  disconnecting: boolean;
  /** Revoke the active ChatGPT connection. */
  disconnect: () => Promise<void>;
  /** Open ChatGPT (connected users) or the setup guide (new users). */
  openChatGpt: () => void;
  /** Re-check connection status. */
  refresh: () => Promise<void>;
}

export function useChatGpt(): UseChatGptReturn {
  const { user } = useAuth();
  const [connection, setConnection] = useState<ChatGptConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [disconnecting, setDisconnecting] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchConnection = useCallback(async () => {
    if (!user) {
      setConnection(null);
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('mcp_connections')
        .select('id, client_id, scopes, created_at, last_used_at, expires_at')
        .eq('user_id', user.id)
        .is('revoked_at', null)
        .order('created_at', { ascending: false })
        .limit(1);

      if (!mountedRef.current) return;

      if (error) {
        console.warn('Failed to fetch ChatGPT connection:', error.message);
        setConnection(null);
      } else if (data && data.length > 0) {
        const row = data[0];
        setConnection({
          id: row.id,
          clientId: row.client_id,
          scopes: row.scopes,
          createdAt: row.created_at,
          lastUsedAt: row.last_used_at,
          expiresAt: row.expires_at,
        });
      } else {
        setConnection(null);
      }
    } catch (err) {
      console.warn('ChatGPT connection check failed:', err);
      if (mountedRef.current) setConnection(null);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [user]);

  // Initial fetch
  useEffect(() => {
    fetchConnection();
  }, [fetchConnection]);

  // Refresh when the screen gains focus (navigating back from ChatGPT, etc.)
  useFocusEffect(
    useCallback(() => {
      fetchConnection();
    }, [fetchConnection]),
  );

  // Refresh when the app returns to the foreground
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') fetchConnection();
    });
    return () => subscription.remove();
  }, [fetchConnection]);

  const disconnect = useCallback(async () => {
    if (!connection) return;
    setDisconnecting(true);

    try {
      const { error } = await supabase
        .from('mcp_connections')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', connection.id);

      if (error) {
        console.warn('Failed to revoke ChatGPT connection:', error.message);
      } else {
        setConnection(null);
      }
    } catch (err) {
      console.warn('ChatGPT disconnect failed:', err);
    } finally {
      setDisconnecting(false);
    }
  }, [connection]);

  const openChatGpt = useCallback(() => {
    Linking.openURL(CHATGPT_CONNECT_URL).catch(() => {
      // ChatGPT app not installed or URL not supported — the OS shows
      // its own "can't open" prompt, so we don't need to alert again.
    });
  }, []);

  // Derive connection state.
  // A non-revoked connection means the user granted access. ChatGPT manages
  // its own token lifecycle (refreshing, re-authorizing). The mobile app
  // only distinguishes "connected" (grant exists) from "disconnected".
  const connectionState: ChatGptConnectionState = (() => {
    if (loading) return 'loading';
    if (!connection) return 'disconnected';
    return 'connected';
  })();

  return {
    connectionState,
    isConnected: connectionState === 'connected',
    connection,
    loading,
    disconnecting,
    disconnect,
    openChatGpt,
    refresh: fetchConnection,
  };
}
