'use client';
import { supabase, supabaseConfigured } from './supabase-client';
// Transport only, never an identity assertion. The server verifies this token.
export async function aiAuthHeaders(): Promise<Record<string, string>> {
  if (!supabaseConfigured()) return {};
  try {
    const { data, error } = await supabase().auth.getSession();
    if (error || !data.session?.access_token) return {};
    return { Authorization: `Bearer ${data.session.access_token}` };
  } catch {
    return {};
  }
}
