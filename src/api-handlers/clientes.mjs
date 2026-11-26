import { createClient } from '@supabase/supabase-js';

// Cache em memória para o schema de colunas — evita 3-4 queries extras a cada requisição
let _schemaCache = null;

async function detectColumns(supabase) {
  if (_schemaCache) return _schemaCache;

  let docColumn = 'cpf_cnpj';
  let tipoField = 'tipo_pessoa';

  const checkColumn = async (col) => {
    const { error } = await supabase.from('clientes').select(col).limit(1);
    return !error;
  };

  if (!(await checkColumn('cpf_cnpj'))) {
    if (await checkColumn('cpf')) {
      docColumn = 'cpf';
    } else if (await checkColumn('documento')) {
      docColumn = 'documento';
    }
  }

  if (await checkColumn('tipo_pessoa')) {
    tipoField = 'tipo_pessoa';
  } else if (await checkColumn('tipo_documento')) {
    tipoField = 'tipo_documento';
  } else {
    tipoField = null;
  }

  _schemaCache = { docColumn, tipoField };
  return _schemaCache;
}

function normalizePayloadForSchema(body, { docColumn, tipoField }) {
  // Whitelist de campos (evita mass assignment: id, created_at etc. nunca
  // devem vir do corpo da requisição)
  const ALLOWED_FIELDS = new Set([
    'nome', 'celular', 'email', 'endereco', 'bairro', 'cidade', 'estado', 'cep',
    'observacoes', 'cpf_cnpj', 'cpf', 'documento', 'cnpj', 'tipo_pessoa', 'tipo_documento', 'user_id',
  ]);

  const payload = {};
  Object.keys(body || {}).forEach((key) => {
    if (ALLOWED_FIELDS.has(key)) payload[key] = body[key];
  });

  // Normalizar documento para apenas dígitos
  const rawDoc = (payload.cpf_cnpj || '').toString();
  const digitsDoc = rawDoc.replace(/\D/g, '');

  // Mapear documento
  if (docColumn === 'cpf') {
    payload.cpf = digitsDoc;
    delete payload.cpf_cnpj;
  } else if (docColumn === 'documento') {
    payload.documento = digitsDoc;
    delete payload.cpf_cnpj;
  } else {
    // cpf_cnpj na tabela: sobrescrever com dígitos para consistência
    payload.cpf_cnpj = digitsDoc;
  }

  // Mapear tipo
  if (tipoField === 'tipo_pessoa') {
    // já está no formato esperado
  } else if (tipoField === 'tipo_documento') {
    // converter 'pf'/'pj' -> 'cpf'/'cnpj'
    const map = { pf: 'cpf', pj: 'cnpj' };
    if (payload.tipo_pessoa) {
      payload.tipo_documento = map[payload.tipo_pessoa] || payload.tipo_documento;
      delete payload.tipo_pessoa;
    }
  } else {
    // não há coluna de tipo: remover do payload
    delete payload.tipo_pessoa;
  }

  return payload;
}

function mapRowToFrontend(row, { docColumn, tipoField }) {
  const mapped = { ...row };
  // Expor campo unificado cpf_cnpj no response para o frontend
  if (docColumn === 'documento') {
    mapped.cpf_cnpj = row.documento;
  } else if (docColumn === 'cpf') {
    mapped.cpf_cnpj = row.cpf;
  }
  const rawDoc = (mapped.cpf_cnpj || row.documento || row.cpf || '').toString().replace(/\D/g, '');
  const t = (row.tipo_documento || '').toString().toLowerCase();
  mapped.tipo_pessoa = row.tipo_pessoa || (t === 'cnpj' || rawDoc.length > 11 ? 'pj' : 'pf');
  return mapped;
}

export default async function handler(request, response) {
  // Set CORS headers

  if (request.method === 'OPTIONS') {
    response.status(200).end();
    return;
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return response.status(500).json({ success: false, error: 'Missing Supabase URL or Anon Key' });
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const { method } = request;
    const { search, id, limit } = request.query;

    const schema = await detectColumns(supabase);

    if (method === 'GET') {
      let query = supabase.from('clientes').select('*');
      if (search) {
        const docCol = schema.docColumn;
        const raw = String(search || '');
        const digits = raw.replace(/\D/g, '');
        const isDigits = digits.length > 0 && raw.replace(/\s/g, '') === digits;
        if (isDigits) {
          // Buscar por nome ou documento exato (sem máscara)
          query = query.or(`nome.ilike.%${raw}%,${docCol}.eq.${digits}`);
        } else {
          // Buscar apenas por nome para evitar ilike em colunas numéricas
          query = query.ilike('nome', `%${raw}%`);
        }
      }
      if (limit && /^\d+$/.test(String(limit))) {
        query = query.limit(parseInt(limit));
      }
      const { data, error } = await query.order('nome', { ascending: true });
      if (error) throw error;
      const dataMapped = (data || []).map(r => mapRowToFrontend(r, schema));
      return response.status(200).json({ success: true, data: dataMapped });
    }

    if (method === 'POST') {
      const { cpf_cnpj } = request.body;

      let existing = null;
      let existingError = null;
      if (schema.docColumn === 'cpf_cnpj') {
        ({ data: existing, error: existingError } = await supabase
          .from('clientes')
          .select('id')
          .eq('cpf_cnpj', cpf_cnpj)
          .single());
      } else if (schema.docColumn === 'cpf') {
        ({ data: existing, error: existingError } = await supabase
          .from('clientes')
          .select('id')
          .eq('cpf', cpf_cnpj)
          .single());
      } else if (schema.docColumn === 'documento') {
        ({ data: existing, error: existingError } = await supabase
          .from('clientes')
          .select('id')
          .eq('documento', cpf_cnpj)
          .single());
      }

      if (existingError && existingError.code !== 'PGRST116') throw existingError;
      if (existing) {
        return response.status(400).json({ success: false, error: "CPF/CNPJ já cadastrado" });
      }

      const payload = normalizePayloadForSchema(request.body, schema);

      const { data: newCliente, error } = await supabase
        .from('clientes')
        .insert([payload])
        .select()
        .single();

      if (error) throw error;
      return response.status(200).json({ success: true, data: mapRowToFrontend(newCliente, schema) });
    }

    if (method === 'PUT') {
      const urlObj = new URL(request.url, 'http://localhost');
      const pathParts = urlObj.pathname.split('/').filter(p => p);
      const lastPathPart = pathParts.length > 0 ? pathParts[pathParts.length - 1] : null;
      const updateId = id || lastPathPart;
      const finalUpdateId = updateId && /^\d+$/.test(updateId) ? updateId : null;

      if (!finalUpdateId) return response.status(400).json({ success: false, error: 'Missing ID' });

      // Verificar se o nome está presente no body
      if (!request.body.nome || request.body.nome.trim() === '') {
        return response.status(400).json({ success: false, error: 'Nome é obrigatório' });
      }

      const payload = normalizePayloadForSchema(request.body, schema);

      const { data: updatedCliente, error } = await supabase
        .from('clientes')
        .update(payload)
        .eq('id', finalUpdateId)
        .select()
        .single();

      if (error) throw error;
      return response.status(200).json({ success: true, data: mapRowToFrontend(updatedCliente, schema) });
    }

    if (method === 'DELETE') {
      const urlObj = new URL(request.url, 'http://localhost');
      const pathParts = urlObj.pathname.split('/').filter(p => p);
      const lastPathPart = pathParts.length > 0 ? pathParts[pathParts.length - 1] : null;
      const deleteId = id || lastPathPart;
      const finalDeleteId = deleteId && /^\d+$/.test(deleteId) ? deleteId : null;

      if (!finalDeleteId) return response.status(400).json({ success: false, error: 'Missing ID' });
      const { error } = await supabase.from('clientes').delete().eq('id', finalDeleteId);
      if (error) throw error;
      return response.status(200).json({ success: true });
    }

    response.setHeader('Allow', ['GET', 'POST', 'PUT', 'DELETE']);
    return response.status(405).json({ success: false, error: `Method ${method} Not Allowed` });

  } catch (error) {
    console.error("Erro na função clientes:", error);
    return response.status(500).json({ success: false, error: "Erro interno do servidor." });
  }
}
