
-- Fix function search_path and execute permissions
ALTER FUNCTION public.update_updated_at() SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.award_trust_points() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_updated_at() FROM PUBLIC, anon, authenticated;
-- has_role must remain callable by authenticated for RLS, but block anon
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;

-- Restrict storage SELECT (no anonymous listing)
DROP POLICY IF EXISTS "Anyone reads evidence" ON storage.objects;
CREATE POLICY "Authenticated reads evidence"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'evidence');
