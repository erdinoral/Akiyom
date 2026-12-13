-- Applied to project yordlynldkqtfgewrtfg via Supabase MCP.
-- Preserve shared Enigma profile fields; block identity/privilege edits by API roles.
REVOKE UPDATE ON public.profiles FROM PUBLIC, anon, authenticated;
REVOKE UPDATE (id, email, is_admin, is_editor) ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT UPDATE (username, updated_at, theory_count, rank_name, total_likes) ON public.profiles TO authenticated;
REVOKE TRUNCATE ON public.profiles FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
