-- Row-level security for the training tables (same policy as the *_rls migration).
-- Keep in sync with TENANT_MODELS in src/tenancy.ts.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Exercise', 'Program', 'Measurement']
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

-- Existing gyms keep the permissions stored on their roles: grant the Phase 2 ones to the
-- system roles, as SYSTEM_ROLES in @fitflow/shared does for new gyms. Role has forced RLS,
-- so this needs the bypass setting (session level: it must cover the whole script).
SELECT set_config('app.bypass_rls', 'on', false);

UPDATE "Role" SET "permissions" = ARRAY(
  SELECT DISTINCT unnest("permissions" || ARRAY['training.read', 'training.write', 'classes.read', 'classes.write'])
) WHERE "isSystem" AND "key" IN ('OWNER', 'MANAGER');

UPDATE "Role" SET "permissions" = ARRAY(
  SELECT DISTINCT unnest("permissions" || ARRAY['training.read', 'training.write', 'classes.read'])
) WHERE "isSystem" AND "key" = 'TRAINER';

UPDATE "Role" SET "permissions" = ARRAY(
  SELECT DISTINCT unnest("permissions" || ARRAY['classes.read', 'classes.write'])
) WHERE "isSystem" AND "key" = 'RECEPTIONIST';

SELECT set_config('app.bypass_rls', '', false);
