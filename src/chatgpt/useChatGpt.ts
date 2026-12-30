/**
 * React hook for ChatGPT plugin connection management.
 *
 * Queries the mcp_connections table (via RLS) to check whether the user
 * has an active ChatGPT connection, and provides disconnect functionality.
 *
 * Automatically refreshes when the screen gains focus or the app returns
 * to the foreground. Opening the plugin URL never marks the account as
 * connected — status updates only after a verified refresh.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { AppState, Linking } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../analytics/supabaseClient';
import { track } from '../analytics/track';
import {
  CHATGPT_PLUGIN_URL,
  isNewlyVerifiedConnection,
} from './chatgptPlugin';

export { CHATGPT_PLUGIN_URL };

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
  /**
   * Open the official SplitCue plugin in ChatGPT or the browser.
   * Resolves true if the OS opened the URL.
   */
  openChatGpt: () => Promise<boolean>;
  /** Re-check connection status. */
  refresh: () => Promise<void>;
}

export function useChatGpt(): UseChatGptReturn {
  const { user } = useAuth();
  const [connection, setConnection] = useState<ChatGptConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [disconnecting, setDisconnecting] = useState(false);
  const mountedRef = useRef(true);
  /** Last successful verification result; null until the first successful check. */
  const verifiedRef = useRef<boolean | null>(null);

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
      } else {
        const nowConnected = Boolean(data && data.length > 0);
        if (isNewlyVerifiedConnection(verifiedRef.current, nowConnected)) {
          track('chatgpt_connected');
        }
        verifiedRef.current = nowConnected;

        if (nowConnected && data) {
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
        verifiedRef.current = false;
        setConnection(null);
        track('chatgpt_disconnected');
      }
    } catch (err) {
      console.warn('ChatGPT disconnect failed:', err);
    } finally {
      setDisconnecting(false);
    }
  }, [connection]);

  const openChatGpt = useCallback(async (): Promise<boolean> => {
    try {
      await Linking.openURL(CHATGPT_PLUGIN_URL);
      return true;
    } catch {
      return false;
    }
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
