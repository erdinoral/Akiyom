CREATE OR REPLACE FUNCTION public.get_visible_private_profiles()
RETURNS SETOF public.profiles LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
SELECT p.* FROM public.profiles p WHERE auth.uid() IS NOT NULL AND (p.id=auth.uid() OR public.is_akiyom_admin());
$$;
REVOKE ALL ON FUNCTION public.get_visible_private_profiles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_visible_private_profiles() TO authenticated;
CREATE TABLE public.project_request_limits (key_hash text PRIMARY KEY, window_start timestamptz NOT NULL, hits integer NOT NULL);
ALTER TABLE public.project_request_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_request_limits FROM PUBLIC, anon, authenticated;
CREATE INDEX project_request_limits_expiry ON public.project_request_limits(window_start);
CREATE FUNCTION public.consume_project_request_limit(p_key_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer; t timestamptz := clock_timestamp();
BEGIN
IF p_key_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid key'; END IF;
DELETE FROM public.project_request_limits WHERE window_start < t - interval '1 day';
INSERT INTO public.project_request_limits AS l VALUES(p_key_hash,t,1)
ON CONFLICT(key_hash) DO UPDATE SET
hits=CASE WHEN l.window_start <= t - interval '5 minutes' THEN 1 ELSE least(l.hits+1,4) END,
window_start=CASE WHEN l.window_start <= t - interval '5 minutes' THEN t ELSE l.window_start END RETURNING hits INTO n;
RETURN n <= 3;
END $$;
REVOKE ALL ON FUNCTION public.consume_project_request_limit(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_project_request_limit(text) TO service_role;
