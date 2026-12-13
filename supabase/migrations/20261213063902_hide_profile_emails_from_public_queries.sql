REVOKE SELECT ON public.profiles FROM PUBLIC, anon, authenticated;
REVOKE SELECT(email) ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT(id,username,theory_count,rank_name,is_admin,updated_at,total_likes,is_editor) ON public.profiles TO anon,authenticated;
NOTIFY pgrst,'reload schema';
