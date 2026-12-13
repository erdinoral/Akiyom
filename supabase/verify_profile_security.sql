-- Non-mutating regression check: all UPDATE predicates match zero rows.
-- Run in SQL Editor. The transaction is always rolled back on success.
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    UPDATE public.profiles SET is_admin = true WHERE false;
    RAISE EXCEPTION 'FAIL: admin write allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.profiles SET is_editor = true WHERE false;
    RAISE EXCEPTION 'FAIL: editor write allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.profiles SET email = 'security-test@example.invalid' WHERE false;
    RAISE EXCEPTION 'FAIL: email write allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE public.profiles SET username = username WHERE false;
END $$;
ROLLBACK;
