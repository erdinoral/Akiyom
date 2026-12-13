import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const PROJECT_TYPE_LABELS = {
  app: 'Uygulama',
  website: 'Web Sitesi',
  erp: 'ERP / Kurumsal Yazılım',
  widget: 'Widget',
  other: 'Diğer',
};

function getSupabaseAdmin() {
  const url =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    return null;
  }

  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getClientIp(req) {
  // Vercel overwrites this trusted header; do not trust client x-forwarded-for.
  return process.env.VERCEL
    ? String(req.headers['x-vercel-forwarded-for'] || 'unknown').split(',')[0].trim()
    : req.socket?.remoteAddress || 'unknown';
}

function sanitizeText(value, maxLength) {
  if (value == null) return '';
  return String(value).trim().slice(0, maxLength);
}

async function getUserIdFromAuthHeader(req, supabase) {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader || !String(authHeader).startsWith('Bearer ')) {
    return null;
  }

  const token = String(authHeader).slice(7).trim();
  if (!token) return null;

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user?.id) return null;
  return data.user.id;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { projectType, fullName, companyName, email, projectDescription, website } = req.body || {};

    if (website && String(website).trim()) {
      return res.status(200).json({
        success: true,
        message: 'Talebiniz alındı.',
      });
    }

    const cleanFullName = sanitizeText(fullName, 120);
    const cleanCompanyName = sanitizeText(companyName, 160);
    const cleanEmail = sanitizeText(email, 254);
    const cleanDescription = sanitizeText(projectDescription, 5000);
    const cleanProjectType = sanitizeText(projectType, 40);

    if (!cleanFullName || !cleanProjectType || !cleanDescription || !cleanEmail) {
      return res.status(400).json({ error: 'Zorunlu alanlar eksik' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Geçerli bir e-posta adresi girin' });
    }

    if (!Object.hasOwn(PROJECT_TYPE_LABELS, cleanProjectType)) {
      return res.status(400).json({ error: 'Geçersiz proje tipi' });
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      console.error('Supabase admin yapılandırması eksik');
      return res.status(500).json({ error: 'Sunucu yapılandırması eksik' });
    }

    const keyHash = createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY)
      .update(getClientIp(req)).digest('hex');
    const { data: allowed, error: limitError } = await supabase.rpc('consume_project_request_limit', { p_key_hash: keyHash });
    if (limitError) return res.status(503).json({ error: 'Talep �u anda al�nam�yor. L�tfen tekrar deneyin.' });
    if (!allowed) {
      res.setHeader('Retry-After', '300');
      return res.status(429).json({ error: '�ok fazla istek g�nderildi. L�tfen birka� dakika bekleyin.' });
    }

    const userId = await getUserIdFromAuthHeader(req, supabase);

    const { data, error } = await supabase
      .from('project_leads')
      .insert({
        project_type: cleanProjectType,
        full_name: cleanFullName,
        company_name: cleanCompanyName || null,
        email: cleanEmail,
        project_description: cleanDescription,
        status: 'new',
        user_id: userId,
      })
      .select('id')
      .single();

    if (error) {
      console.error('Supabase insert error:', error);
      return res.status(500).json({ error: 'Talep kaydedilemedi' });
    }

    return res.status(200).json({
      success: true,
      message: 'Talebiniz alındı',
      id: data.id,
    });
  } catch (error) {
    console.error('API error:', error);
    return res.status(500).json({ error: 'Sunucu hatası' });
  }
}
