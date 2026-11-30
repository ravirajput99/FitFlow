-- Row-level security for attendance, leads and reminders (same policy as the *_rls migration).
-- Keep in sync with TENANT_MODELS in src/tenancy.ts.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['CheckIn', 'Lead', 'Reminder']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (app_rls_bypassed() OR "gymId" = app_current_gym_id())
         WITH CHECK (app_rls_bypassed() OR "gymId" = app_current_gym_id())',
      t
    );
  END LOOP;
END $$;
