-- Keep the shared drum kit available only to Studio's existing member allowlist.
DO $$
DECLARE allowlist_expr text;
BEGIN
  SELECT qual INTO STRICT allowlist_expr FROM pg_policies
  WHERE schemaname='public' AND tablename='studio_catalog' AND policyname='studio_catalog_owner' AND cmd='SELECT';
  IF allowlist_expr IS NULL OR allowlist_expr NOT LIKE '%auth.uid()%' OR allowlist_expr NOT LIKE '%ANY (ARRAY%' THEN
    RAISE EXCEPTION 'Existing Studio allowlist was not recognized; no change made';
  END IF;
  EXECUTE format('ALTER POLICY shared_drums_read ON storage.objects USING (bucket_id = %L AND name = %L AND (%s) AND ((SELECT auth.jwt()->>%L) IS DISTINCT FROM %L))','studio-shared-drums','kit.bin',allowlist_expr,'is_anonymous','true');
END $$;
