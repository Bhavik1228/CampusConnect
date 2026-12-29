# Campus Connect Release Management

## Purpose

Campus Connect uses a formal release-management foundation for release records, categories, scheduling, publishing, adoption and role/school-aware notifications.

## Release categories

- Major Update
- Minor Update
- Patch
- Hotfix
- Security Update

## Release lifecycle

1. Create a draft release record with a unique `CC-MAJOR.MINOR.PATCH` version.
2. Add readable release notes and a category.
3. Optionally schedule a timezone-aware release timestamp.
4. Publish the release record through the authorised System Owner action.
5. Publish relevant audience notifications.
6. Users view release history in Update Centre and can mark a release reviewed.

## Scheduling

The standard high-level release window is Friday at 15:00 GMT+03:00 (Africa/Dar_es_Salaam). Smaller updates can be released when ready. Critical fixes can be released immediately.

The current foundation stores scheduled timestamps. Scheduled release records remain scheduled until a System Owner explicitly publishes them or a separately verified publisher is added.

## Publishing and deployment

Publishing a release record means the release notes and metadata are available to relevant users. It does not deploy application code. Deployment remains a controlled operation.

The repository includes `.github/workflows/friday-release.yml` for the standard Friday 15:00 GMT+03:00 (Africa/Dar_es_Salaam) window. GitHub cron uses UTC, so the scheduled trigger is 12:00 UTC Friday. The workflow builds the app, applies Supabase migrations, deploys Supabase functions, deploys the production Vercel frontend, and verifies the production URL only when repository variable `ENABLE_FRIDAY_DEPLOYMENT` is `true`. Without that variable, the workflow performs the build only and does not deploy. Required secrets are `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, and `VERCEL_PRODUCTION_URL`. A successful workflow run proves the configured deployment commands completed; it does not prove a future release record was published automatically.

## Audiences

Release records can target:

- All roles or selected roles.
- All schools or selected schools.

Notifications can target a role and/or school. The Update Centre applies the active membership role and active school to the records returned by Supabase.

## Adoption

`release_adoptions` records first seen and reviewed/adopted timestamps per user, school and release. A user may mark a release reviewed in Update Centre.

## Existing update log

The existing `system_update_logs` and `user_dismissed_update_logs` functionality remains in place. Existing update-log RLS and System Owner update-log management remain unchanged.

## RLS

The migration preserves authenticated role/school membership checks, per-user notification reads and per-user adoption records. System Owner management uses the existing authorised `system-owner-admin` service-role Edge Function.
