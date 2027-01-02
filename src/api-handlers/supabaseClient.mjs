import { createClient } from '@supabase/supabase-js';

// ATENÇÃO: este helper NÃO usa mais SUPABASE_SERVICE_ROLE_KEY.
// Service role ignora o RLS — nunca deve ser usada em handler público.
// A segurança é garantida pelo RLS do Supabase (papel anon/authenticated)
// com o JWT do usuário repassado no header Authorization.
export function getSupabaseClient(request) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

  const authHeader = request?.headers?.authorization || request?.headers?.Authorization;

  if (authHeader) {
    return createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: {
          Authorization: authHeader
        }
      }
    });
  }

  return createClient(supabaseUrl, supabaseKey);
}

// Helper único de paginação (> 1.000 linhas no Supabase JS) — reutilizado por dashboard.mjs e muse.mjs
export async function fetchAllPaginated(queryFactory, pageSize = 1000) {
  const all = [];
  let from = 0;
  while (true) {
    const { data, error } = await queryFactory().range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}
