REVOKE EXECUTE ON FUNCTION public.get_app_feedback_replies(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_app_feedback_replies(text,text) TO service_role;
