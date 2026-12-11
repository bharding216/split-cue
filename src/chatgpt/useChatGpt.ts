/**
 * React hook for ChatGPT MCP connection management.
 *
 * Queries the mcp_connections table (via RLS) to check whether the user
 * has an active ChatGPT connection, and provides disconnect functionality.
 */

import { useState, useCallback, useEffect } from 'react';
import { Linking } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../analytics/supabaseClient';

const MCP_SERVER_URL = 'https://mcp.splitcue.app';

export interface ChatGptConnection {
  id: string;
  clientId: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string;
}

export interface UseChatGptReturn {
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
  /** Open the ChatGPT setup instructions or docs. */
  openSetupGuide: () => void;
  /** Re-check connection status. */
  refresh: () => Promise<void>;
}

export function useChatGpt(): UseChatGptReturn {
  const { user } = useAuth();
  const [connection, setConnection] = useState<ChatGptConnection | null>(null);
  const [loading, setLoading] = useState(true);
  const [disconnecting, setDisconnecting] = useState(false);

  const fetchConnection = useCallback(async () => {
    if (!user) {
      setConnection(null);
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('mcp_connections')
        .select('id, client_id, scopes, created_at, last_used_at')
        .eq('user_id', user.id)
        .is('revoked_at', null)
        .order('created_at', { ascending: false })
        .limit(1);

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
        });
      } else {
        setConnection(null);
      }
    } catch (err) {
      console.warn('ChatGPT connection check failed:', err);
      setConnection(null);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchConnection();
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

  const openSetupGuide = useCallback(() => {
    Linking.openURL('https://splitcue.app/chatgpt');
  }, []);

  return {
    isConnected: connection !== null,
    connection,
    loading,
    disconnecting,
    disconnect,
    openSetupGuide,
    refresh: fetchConnection,
  };
}
