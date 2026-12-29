# Campus Connect 2027 Product Review — Stage 1 Discovery

Audit date: 2026-12-29 (current_datetime supplied by user).  
Scope: entire repository under `C:\Users\Real\Desktop\Campus Connect`, with special emphasis on `app/src`, `app/supabase/migrations`, `app/supabase/functions`, `app/supabase/config.toml`, `app/package.json`, `app/README.md`, navigation and routes.  
Method: repository inspection only; no implementation. Evidence is from current files. Unknowns are explicitly marked unknown.

## 1. Evidence baseline

- Git root: `C:\Users\Real\Desktop\Campus Connect`; HEAD at audit start: `4b3ec12 feat: enhance communications management for school administrators`.
- Repository has a root product/design/task documentation set (`PRODUCT.md`, `DESIGN.md`, `FRONTEND-AUDIT.md`, `TASK_LIST.md`, `README.md`) plus `app/` and workflows/scripts.
- `app/package.json`: React 19.1.1, React DOM 19.1.1, React Router DOM 7.8.2, Supabase JS 2.58.0, Vite 7.1.5, TypeScript 5.9.2, Lucide, jsPDF, QRCode, Firebase Admin. Scripts: dev/build/preview/typecheck, student credential test, authorized paper import.
- `app/README.md` is 69.4 KB and contains setup/product documentation, but it is too large to treat as a runtime source of truth. The current code and migrations are the evidence source.
- `app/src` contains 99 page files, 15 component files, 20 lib files, 2 contexts, 1 orchestration types file, 1 database types file, `main.tsx`, and `vite-env.d.ts`.
- `app/supabase/migrations` contains 122 SQL files, dated 20261009–20261216. The migration sequence includes initial schema, repairs, revamps, removals and hardening.
- `app/supabase/functions` contains 14 actual function folders/files: `_shared/student-login.ts`, `_shared/teacher-login.ts`, `support-bot`, `system-owner-admin`, `learning-material-storage`, `staff-invite`, `teacher-temporary-password-change`, `student-temporary-password-change`, `teacher-credential-setup`, `curriculum-ai`, `student-credential-setup`, `past-paper-pipeline`, `login-alert`, `parent-invite`.
- `app/supabase/config.toml` declares 12 function entries: login-alert, staff-invite, learning-material-storage, system-owner-admin, support-bot, past-paper-pipeline, student-behaviour-email, student-credential-setup, student-temporary-password-change, teacher-credential-setup, teacher-temporary-password-change. It also declares `student-behaviour-email`, but no actual `app/supabase/functions/student-behaviour-email` folder was found. `curriculum-ai` and `parent-invite` exist but are not declared in config.toml. This is evidence of deployment/config drift, not proof the functions are undeployed.
- `app/supabase/config.toml` sets `verify_jwt=false` for every declared function. JWT verification is therefore delegated to function code or external secrets; actual code evidence is needed per function.
- `app/src/main.tsx` uses `BrowserRouter`, `AppErrorBoundary`, `AuthProvider`, `ProtectedApp`.
- `app/src/components/ProtectedApp.tsx` owns route tree, system-owner gate, school-workspace gate, MFA gate, school setup gate, role gates, redirects and public routes.
- `app/src/components/AppShell.tsx` owns school workspace navigation, role navigation transformations, module settings, permission summary, limited-role paths, maintenance banner, command palette, performance route logging, and sidebar.
- `app/src/contexts/AuthContext.tsx` loads auth session and `school_memberships` joined to active schools; active school is localStorage-selected; membership role drives UI.
- `app/src/types/database.ts` defines 26 roles in `AppRole` (system_admin plus 25 school roles). Initial migration enum only had system_admin/school_admin/teacher/student/parent; later migrations expanded roles. Runtime role evidence is therefore migration-driven.
- `app/src/components/SystemOwnerShell.tsx` owns platform-owner navigation.
- `app/src/components/MfaGate.tsx` enforces a school MFA policy through RPC.
- `app/src/components/AppErrorBoundary.tsx` provides top-level error boundary.
- `app/src/components/Feedback.tsx` provides loading/error states.
- `app/src/components/SchoolSetup.tsx` creates initial school through `create_initial_school`.
- `app/src/components/AuthScreen.tsx` handles sign-in/sign-up/recovery UI.
- `app/src/lib/supabase.ts` owns Supabase client configuration.
- `app/src/lib/recoverable-drafts.ts` owns quality-of-life draft persistence/recovery.
- `app/src/lib/prerequisite-records.ts` owns prerequisite quick-create.
- `app/src/lib/official-documents.ts` owns report/document RPC preparation/finalization.
- `app/src/lib/*-pdf.ts` owns client-side PDF generation.

## 2. Existing route/navigation architecture

Public routes: `/`, `/login`, `/administrator-password`, `/mobile/install`, `/verify/document/:token`, `/book/:slug/:barcode`, `/school/:slug/library/:barcode`, `/school/:slug`.

System-owner routes: `/system-owner`, search, schools, settings, maintenance, errors, errors/incidents, performance, api-health, usage-analytics, releases, accessibility, support, administrators, update-log.

School workspace routes evidenced by `ProtectedApp.tsx`: `/account-security`, `/support`, `/dashboard`, `/my-profile`, `/change-temporary-password`, `/behaviour/my`, `/announcements`, `/timetable`, `/attendance`, `/courses-lessons`, `/learning-materials`, `/library`, `/assignments`, `/grades-results`, `/calendar`, `/messaging`, `/permissions`, `/setup-health`, `/academic-planning`, `/student-credentials`, `/staff-credentials`, `/communications`, `/behaviour/report/:recordId`, `/students`, `/guardian-contact-verification`, `/parent-access`, `/admissions`, `/admissions/scheduling`, `/teachers` redirect to `/staff?teachers=1`, `/staff`, `/website-management`, `/admin-workflows`, `/reports`, `/transport`, `/facilities`, `/procurement`, `/safeguarding`, `/it-support`, `/compliance`, `/classes`, `/subjects`, `/academic-calendar` redirect to `/calendar`, `/learning`, `/curriculum-intelligence`, `/past-paper-pipeline`, `/health`, `/health/report/:visitId`, `/behaviour`, `/visitors`, `/visitors/verify/:visitId`, `/prerequisite-demo`, `/draft-recovery-demo`, `/settings`, `/finance`, `/accounting-staff` redirect to `/staff`, `/family-communications`, `/school-data`, `/audit-log`.

Navigation evidence:
- `AppShell.tsx` has 9 main groups: Academics, People, Finance, Learning & Library, Student Life, School Operations, Website & Communication, Administration. It also creates student navigation and teacher navigation transformations.
- Student navigation is a separate 4-group structure: My day, Learning, My school, Services.
- Teacher navigation is a filtered/transformed copy of the general navigation with path/label/group title overrides.
- Limited roles have hard-coded `limitedRolePaths`; auditor, librarian, accounts payable, website roles, admissions, HR, transport, facilities, IT, safeguarding, procurement and compliance are explicitly limited.
- `AppShell.tsx` also has role-specific path redirects, module toggles, permission summary denial, and settings access restrictions.
- `/announcements`, `/guardian-contact-verification`, `/family-communications` are redirected to `/communications?tab=...` only for school_admin.
- `/teachers` redirects to `/staff?teachers=1`; `/accounting-staff` redirects to `/staff`; `/academic-calendar` redirects to `/calendar`.
- `AppShell.tsx` maps module settings and permission modules to paths, but the mapping is duplicated in `AppShell` and route gates.
- `ProtectedApp.tsx` route gate uses membership count to decide SchoolSetup. `SchoolWorkspaceGate` calls `system-owner-admin` for every authenticated user, then routes platform owners/administrators to `/system-owner`, password setup to `/administrator-password`, or school workspace.
- `SystemOwnerGate` separately calls `system-owner-admin` and denies or redirects.
- `AcademicLeadGate` allows only school_admin or academic_coordinator to past-paper pipeline.
- `StudentManagementGate` redirects student away from management routes.
- `SchoolAdminCommunicationRedirect` redirects school_admin only.

Navigation issues evidenced:
- General navigation includes `/staff` for finance accounting specialist staff, while `/accounting-staff` is redirect-only.
- `/teachers` is a redirect route but `pageNames` includes `/teachers`; navigation uses `/staff`.
- `/settings` is not in general `navigation` items but is separately rendered in sidebar for eligible roles. It is also a route.
- `/support` is route and support item but support item is separately injected.
- `/draft-recovery-demo` is separately injected for non-students and is a demo route.
- `/prerequisite-demo` is routed but not in main navigation.
- `/student-credentials` is routed but not in general navigation; staff credentials is.
- `/parent-access`, `/guardian-contact-verification`, `/communications`, `/family-communications` are route/navigation relationships with redirects and tab state.
- `pageNames` is a manually maintained route-to-title map, separate from route declarations and navigation items.
- `AppShell.tsx` `modulePath` and `permissionModuleForPath` mappings are manual; route changes can drift.
- `MfaGate` wraps all school workspace routes after `SchoolWorkspaceGate`, but it is a single gate around AppShell routes. MFA policy failure behavior should be inspected per code.

## 3. Internal inventory and classification

Classification meanings: KEPT = evidence shows current responsibility remains; IMPROVED = code evidence shows revamp/hardening/repair; MERGED = consolidated with another system; REMOVED = explicit migration removal or route removal; REBUILT = dedicated revamp/rewrite evidence; NEW = new feature/system evidence. “Current/future release” appears in proposal tables.

| Major system | Classification | Evidence and responsibility |
|---|---|---|
| Auth/session/multi-school membership | KEPT + IMPROVED | `AuthContext.tsx` session, membership loading, active school localStorage, sign-in/up/recovery/sign-out/create school. Initial auth trigger and later credential/temporary-password flows. |
| School creation/setup | KEPT | `create_initial_school` RPC, `SchoolSetup`, membership count gate. |
| Platform owner/system owner | REBUILT + IMPROVED | Dedicated `SystemOwnerShell`, 15 owner routes, `system-owner-admin` function, owner schools/settings/maintenance/errors/performance/api health/usage/releases/accessibility/support/admin/update log. |
| System owner authorization | IMPROVED | `system-owner-admin` function check; frontend gate calls function; password setup pending/administrator distinction. |
| MFA | NEW + KEPT | `authenticator_mfa` migration, `MfaAuthenticator`, `MfaGate`, `get_school_mfa_policy`. |
| Role/permission management | REBUILT + IMPROVED | `school_permissions_management` migration custom roles, overrides, scopes, delegations, audit. `PermissionsManagementPage`, `get_school_permission_summary`, AppShell permission denial. |
| School workspace navigation | IMPROVED | AppShell role/student/teacher navigation, module settings, limited roles, permission summary, command palette, performance logging. |
| Command palette | NEW | `global_command_palette` migration, `CommandPalette`, favourites, search events/no-result terms, search RPC. |
| Dashboard/overview | KEPT + IMPROVED | `DashboardPage`, school data dashboard and leadership dashboard migrations. |
| Students/profile/history | IMPROVED | Students page, profile correction requests, record history/workflows, student portal provisioning, profile correction migration. |
| Student portal | NEW + IMPROVED | Student role workspace, portal provisioning, credential setup, temporary password change, student dashboard/profile/timetable. |
| Parent/guardian access | NEW + IMPROVED | Parent invitation/student linking, guardian contact verification, parent access, family communications. |
| Admissions/enrolment | IMPROVED | Admissions page, interview scheduling, public admission submission hardening, offer/deposit tracking, document queue sync. |
| Academic structure/classes/subjects | IMPROVED | Class structure, subjects workspace revamp, class capacity/grade levels, houses/registration groups. |
| Academic planning/calendar | REBUILT | Academic planning revamp migration, calendar module revamp, academic calendar/bell schedules. |
| Timetable | REBUILT + IMPROVED | Timetable dashboard, manager, generation, class generation, readiness wizard, readiness ambiguity fixes. |
| Attendance | IMPROVED | Attendance core, sessions, automation, followup, leave, booklets/form tutors, absence reminders. |
| Learning/test maker | IMPROVED | TestMaker page, learning assessments/questions, blueprint controls. |
| Curriculum intelligence | NEW + IMPROVED | Curriculum core, AI BYOK, templates/versions, lesson plans, assessment alignment, coverage integrity, CurriculumIntelligencePage. |
| Past papers | IMPROVED | Authorized past papers, pipeline migration, R2 storage, import workflows, past-paper worker, pipeline page/function. |
| Courses/lessons/materials | KEPT + IMPROVED | CoursesLessons, LearningMaterials, storage connections/assignments, learning material storage function. |
| Assignments/submissions | IMPROVED | Assignments page, prerequisite validation, quick create. |
| Grades/results/reports | IMPROVED | Grades results, academic report workflows, report PDFs, school reports. |
| Finance/accounting | IMPROVED | Finance page, accounting roles, fee discount/sibling rules, fee run preview/issue, payment allocation/reconciliation, arrears plans/reminders. |
| Staff/HR/payroll | IMPROVED | Staff management, credentials, responsibilities, leave/substitute availability, offboarding, payroll, expiry reminders. |
| Communications/messaging | MERGED + IMPROVED | Communications page, family communications, messaging, internal messaging/audit, communications workflow hardening, inbox refresh. |
| Announcements | KEPT + MERGED | Announcements page; school_admin redirects to Communications tab announcements. |
| Family communications | MERGED + IMPROVED | FamilyCommunicationsPage; school_admin redirects to Communications tab family. |
| Guardian contact verification | MERGED + IMPROVED | Dedicated page; school_admin redirects to Communications tab guardian-contacts. |
| Website/public school website | KEPT + IMPROVED | Website management, public website, public results, public library book route. |
| Library | REBUILT + IMPROVED | Library module revamp, checkouts, return RPC discovery/hash fixes, publication settings RPC, public book routes/PDF. |
| Health | IMPROVED | Health module, student roster access, medical readiness, health reports. |
| Safeguarding | NEW + IMPROVED | Safeguarding escalation workflow, safeguarding page. |
| Behaviour | REBUILT + IMPROVED | Behaviour management revamp, family page, record workflow, email workflows/scheduler/manual emails, report PDF. |
| Visitors | NEW | Visitor management, badge QR, verification route. |
| Transport/facilities/procurement/IT/compliance | KEPT | Dedicated pages and administrative workflows; evidence of current responsibilities. |
| Administrative workflows | KEPT + IMPROVED | Dedicated page and `school_administrative_work_items` migration. |
| Reports/settings | KEPT + IMPROVED | Reports page, school settings extended, settings page, report PDFs. |
| Audit log | REBUILT | Audit log redesign migration/page. |
| Setup/data health | NEW + IMPROVED | Setup health migration/page, setup health return banner. |
| Support bot/helpdesk | NEW + IMPROVED | SupportBot Edge Function, SupportPage, diagnostic errors, ITHelpdeskPage. |
| System owner observability | NEW + IMPROVED | Errors, incidents, performance, API health, usage analytics, uptime history, release history, update logs. |
| Notifications | IMPROVED | Auth login alerts, attendance notifications, behaviour email workflows/scheduler, staff reminders, update log banner. |
| Scheduled jobs | IMPROVED | pg_cron attendance register/followup, staff expiry reminders, behaviour email queue/reminders/delivery; explicit remove-school-automations migration. |
| Draft recovery | NEW | Quality-of-life drafts, recoverable-drafts lib, DraftRecoveryControls/demo. |
| Prerequisite quick create | NEW | Prerequisite quick create migration/lib/component/demo. |
| Official documents | NEW + IMPROVED | Official documents migration/lib, report document RPCs, verification route. |
| Mobile install | NEW | MobileInstallPage and Android app access migration. |
| Public admission submission | IMPROVED | Public admission submission hardening migration. |
| Public library book | NEW + IMPROVED | Public library book route, publication settings RPC, library revamp. |
| Platform branding | KEPT | PlatformBrandingContext, public branding RPC, school branding fields. |
| Error/loading/responsive/accessibility | MIXED/UNKNOWN | Error boundary/Feedback, loading states, responsive CSS evidence; accessibility tracker owner page and system owner accessibility. Actual accessibility compliance and responsive coverage are unknown. |

## 4. Duplicated functionality and architectural weaknesses

### Duplicated functionality evidenced
1. **Communications consolidation with redirects** — `CommunicationsPage` has tabs; school_admin announcements/guardian/family routes redirect to it. Dedicated pages remain for non-school-admin or direct links. This is partial merge, not full removal.
2. **Staff/accounting navigation** — `/staff` serves staff/teachers and accounting specialist staff navigation, while `/accounting-staff` redirects to `/staff`.
3. **Teacher route** — `/teachers` redirects to `/staff?teachers=1`; `StaffManagementPage` must interpret query.
4. **Academic calendar route** — `/academic-calendar` redirects to `/calendar`; `CalendarPage` owns calendar.
5. **Attendance registers** — core attendance, attendance automation, attendance booklet/form tutor migrations and page/panels. Multiple attendance entry surfaces are evidenced.
6. **Calendar/academic planning** — academic calendar, academic planning, timetable date overrides, bell schedules, calendar revamp. Overlapping date/term/week concepts.
7. **Reports** — `ReportsPage`, `GradesResultsPage`, `SchoolDataDashboardPage`, `official-documents`, `school-report-pdf`, `finance-pdf`, `calendar-pdf`, `library-pdf`, `behaviour-pdf`. Report generation responsibilities are distributed.
8. **PDF generation** — several `lib/*-pdf.ts` files and `jspdf` dependency; each has own printable/format logic.
9. **Student profile correction** — dedicated panel/page plus student record history/workflows/profile correction migration.
10. **Messaging/family communications** — MessagingPage, FamilyCommunicationsPage, CommunicationsPage, internal messaging migration, family communications migration.
11. **School settings** — `SchoolSettingsPage`, `school_settings_extended`, module settings, communication settings, security settings, integration settings, platform settings panel, system-owner settings.
12. **Permission enforcement** — frontend AppShell manual role/module/permission maps plus database RLS/functions plus page-level RPCs. Multiple enforcement layers are necessary, but drift risk is high.
13. **Role navigation** — general navigation, student navigation, teacher transformation, limitedRolePaths, route gates, page-level role checks. Role logic is distributed.
14. **Authentication/credential setup** — AuthContext sign-in, student/teacher credential setup functions/pages, temporary password change functions/pages, staff credentials. Multiple credential flows.
15. **Error handling** — top-level boundary, Feedback states, page-level console errors, diagnostic errors, system owner error dashboard. No evidence of a single error taxonomy or correlation ID.

### Architectural weaknesses evidenced
- **Manual route/navigation/permission maps**: AppShell route titles, module mappings, permission mappings, limited role paths, teacher path overrides, and ProtectedApp route declarations are independent.
- **Role logic spread across frontend and database**: AppRole enum, AppShell role arrays, ProtectedApp gates, page-level checks, RLS, permission RPCs. Database is authority; frontend is UX only, but frontend must not be trusted.
- **Large monolithic pages/panels**: 99 page files include very large pages (`FinancePage`, `AttendancePage`, `StaffManagementPage`, `CurriculumIntelligencePage`, `TestMakerPage`, `CalendarPage`, `StudentsPage`). Actual complexity is evidence by file size; maintainability unknown.
- **Partial migrations/revamps**: 122 migrations include explicit fixes and revamps. Migration sequence is long and repair-heavy; fresh-install correctness vs incremental upgrade correctness is unknown.
- **Config drift**: config declares student-behaviour-email but folder missing; curriculum-ai and parent-invite folders exist but config entries missing.
- **RLS/permission layering**: `school_permissions_management` defines custom roles/scopes/delegations, but AppShell permission summary only maps selected modules. Actual database enforcement coverage per table is unknown.
- **Public routes**: public school website, public library book, document verification, public admission submission. Security relies on dedicated RPC/RLS. Actual public exposure per table is unknown.
- **Scheduled jobs**: cron jobs directly call security definer functions or net.http_post. Secret handling uses vault; function JWT verification disabled. Job execution authorization depends on function code/secrets.
- **Edge Function verification**: config sets verify_jwt=false for all declared functions. Some functions parse Authorization and verify user; some use secrets. Actual behavior varies and must be inspected per function.
- **Data types**: `database.ts` is a hand-maintained subset, not generated Supabase schema. It may drift.
- **No evidence of centralized API layer**: pages/components call Supabase directly and RPC directly.
- **No evidence of centralized notification service**: login alerts, attendance notifications, behaviour email, staff reminders, update logs are separate.
- **No evidence of centralized report service**: report PDFs and official documents are separate.
- **No evidence of centralized error telemetry**: system owner errors dashboard exists but frontend error correlation is unknown.
- **No evidence of centralized feature flag/service module registry**: module settings table and AppShell manual map.
- **Responsive/accessibility compliance unknown**: CSS and accessibility tracker exist, but actual WCAG/device coverage not proven.
- **Performance unknown**: AppShell logs route-render/performance metrics, but performance budgets, indexes, query plans and bundle analysis are unknown.
- **Fresh deployment unknown**: migration history, config drift and workflow scripts do not prove fresh deployment or all Edge Functions deploy.

## 5. Security/RLS boundaries and role dependencies

### Evidence
- Initial migration `is_school_member` and `has_school_role` are security definer SQL functions using `auth.uid()` and `school_memberships`.
- Initial migration creates `profiles`, `schools`, `school_memberships`, core academic/student/teacher/classes/messages/audit tables.
- Initial migration `handle_new_user` trigger inserts profile after auth user creation.
- `school_permissions_management` creates custom roles, role overrides, custom role permissions, membership scopes, permission delegations, permission audit events.
- Permission tables RLS: school admins manage custom roles/overrides/scopes/delegations; school admins read permission audit.
- `school_permission_module_for_table` maps table names to module keys.
- `school_permission_summary` RPC is used by AppShell.
- `MfaGate` calls `get_school_mfa_policy`.
- `SchoolWorkspaceGate` calls `system-owner-admin` check for every authenticated user.
- `SystemOwnerGate` calls `system-owner-admin`; owner/admin/password setup distinction.
- `AuthContext` membership query filters `school.platform_status = active`.
- `AppShell` role navigation and limited role paths are frontend UX.
- `ProtectedApp` gates are frontend UX and route redirects.
- RLS policies are broad and table-specific across 122 migrations; actual coverage is not proven by a simple count.
- Public website/library/document/admission routes rely on dedicated public RPCs/policies. Actual public table exposure is unknown.
- Edge Functions use service role key for privileged operations. `system-owner-admin`, `staff-invite`, credential setup, learning storage, past paper, support bot, curriculum AI, parent invite and login alert parse Authorization or use service clients.
- `verify_jwt=false` for config-declared functions means JWT verification is not Supabase gateway verification. Function code must perform authorization. Evidence varies.
- `student-behaviour-email` config entry has no actual folder; scheduler migration posts to this function URL. Deployment/config drift is a blocker to proving scheduled email delivery.
- `curriculum-ai` actual folder is not in config.toml. `curriculum-ai` likely invoked by frontend? Search evidence: frontend `CurriculumIntelligencePage`/panels calls `functions.invoke('curriculum-ai')`? `rg` count says functions invoke across source. Actual invocation should be verified. Unknown if config omission affects deploy.
- `parent-invite` actual folder not config. Parent invite frontend likely invokes. Unknown.
- `system-owner-admin` function uses service role and system owner authorization. Actual owner table and privilege checks must be inspected per code.
- Credential setup functions use service role to create/update auth users. Authorization and password handling must be inspected per function.

### Role/permission dependencies evidenced
- Roles in `database.ts`: system_admin, school_admin, academic_coordinator, teacher, student, parent, finance_manager, accountant, bursar, cashier, accounts_payable_officer, auditor, librarian, website_editor, website_publisher, admissions_officer, hr_staff_administrator, transport_manager, facilities_manager, it_support_technician, safeguarding_officer, procurement_officer, compliance_audit_officer, nurse, doctor, secretary.
- `AppShell` role navigation: school_admin sees general navigation; student gets student navigation; teacher gets filtered general navigation; limited roles get hard-coded paths.
- `ProtectedApp` AcademicLeadGate: school_admin or academic_coordinator.
- `StudentManagementGate`: student redirected.
- `SchoolAdminCommunicationRedirect`: school_admin redirected to Communications tabs.
- `AppShell` settings access excludes restricted, limited, accounting roles and teacher.
- `AppShell` finance navigation roles: finance_manager, accountant, bursar, cashier, auditor.
- Health navigation roles: nurse/doctor.
- Behaviour roles: school_admin, academic_coordinator, teacher, librarian, secretary, hr_staff_administrator, safeguarding_officer.
- School operations roles: transport, facilities, IT, safeguarding, procurement, compliance.
- Website roles: website_editor/publisher.
- Admissions roles: school_admin/admissions_officer.
- Staff navigation: school_admin/academic_coordinator/teacher/hr_staff_administrator.
- Parent access: school_admin.
- Audit: school_admin/auditor/compliance_audit_officer.
- Database permission module keys: students, academics, attendance, timetable, learning, assignments, assessment_results, finance, library, health, visitors, staff, admissions, website, messaging, audit, administrative_workflows.
- Custom role base roles exclude system_admin/school_admin.
- Scopes support class/department only.
- Delegations support module/action and time window.

## 6. Backend functions/triggers/Edge Functions/scheduled jobs

### Database triggers/functions evidenced
- Initial migration: `set_updated_at`, `handle_new_user`, `is_school_member`, `has_school_role`, `create_initial_school`, `log_school_record_change`, `apply_updated_at_triggers`, conversation functions, parent/class functions.
- Later migrations add validation, audit, transition, generation, scheduling, permissions, document, reporting, behaviour, curriculum, provisioning, attendance, library, finance, staff, admissions, safeguarding and system owner functions.
- `apply_updated_at_triggers` dynamically creates updated_at triggers for tables; later migrations use explicit `set_updated_at` triggers.
- Audit triggers are dynamically applied in initial migration and explicit later migrations.
- Many migrations create `create or replace function` and `create trigger` with repair/fix names. Exact full function inventory is 830 create/function/trigger matches across 114 migration files. A complete per-function inventory is not safely inferable from grep alone.
- `202612130003_remove_school_automations.sql` unschedules cron jobs; evidence of explicit removal of school automations.
- `202612150006_behaviour_module_revamp.sql` unschedules behavior email job(s), then later schedule migrations recreate.

### Edge Functions actual
- `login-alert`: login failure/success alerts; Mailjet/Resend/Postmark providers; user client + service client; Authorization parsing.
- `staff-invite`: staff invitation; user client/admin client/service role.
- `learning-material-storage`: storage operations; user/service clients.
- `system-owner-admin`: platform owner check/admin actions/health/maintenance/releases/support; service role and external API health.
- `support-bot`: support bot; user/service clients.
- `past-paper-pipeline`: authorized paper pipeline; service and user clients.
- `student-credential-setup`: student auth account setup; service role.
- `student-temporary-password-change`: temporary password change; service role.
- `teacher-credential-setup`: teacher auth account setup; service role.
- `teacher-temporary-password-change`: temporary password change; service role.
- `curriculum-ai`: BYOK AI calls; user/service clients, external endpoint.
- `parent-invite`: parent invitation; user/service clients.
- `_shared/student-login.ts`, `_shared/teacher-login.ts`: shared login logic.
- `student-behaviour-email`: configured in config but folder missing.
- `student-behaviour-email` scheduler migration posts to `.../functions/v1/student-behaviour-email` with x-behaviour-cron-secret.

### Scheduled jobs evidenced
- Attendance registers: `campus-connect-attendance-registers`, every 15 minutes, calls `run_attendance_daily_register_generation`.
- Attendance followup: `campus-connect-attendance-followup`, `15 4 * * *`, calls daily followup and leave reminder scan.
- Staff expiry reminders: `campus-connect-staff-expiry-reminders`, `0 6 * * *`, calls `run_staff_expiry_reminder_scan`.
- Behaviour email reminders: `campus-connect-behaviour-email-reminders`, every 15 minutes, calls `queue_due_student_behaviour_emails_job`.
- Behaviour email delivery: `campus-connect-behaviour-email-delivery`, every 15 minutes, net.http_post to `student-behaviour-email` with vault secret.
- `202612130003_remove_school_automations.sql` unschedules jobs by name; exact removed jobs should be read from migration.
- GitHub workflows: `curriculum-worker.yml`, `import-authorized-paper.yml`, `past-paper-worker.yml`, `system-health-monitor.yml`. These are scheduled/triggered external jobs; exact schedules/triggers unknown from this audit.

### Notifications
- Login alerts: `auth-alerts.ts`, login-alert function, auth security alert migration.
- Attendance notifications: attendance notification history/delivery migrations.
- Behaviour email: workflows, queue, scheduler, manual email, delivery.
- Staff expiry reminders.
- Update log banner: system update logs/user dismissed update logs.
- Support/diagnostics.
- Push/SMS settings exist in `SchoolCommunicationSettings` and `school_communication_settings`, but actual provider implementation is unknown.
- Firebase Admin dependency exists; actual push implementation is unknown.

## 7. Reports/settings/error/loading/responsive/accessibility/performance concerns

### Reports
- `ReportsPage`, `GradesResultsPage`, `SchoolDataDashboardPage`, `SchoolDataDashboardPage` and `official-documents` are distinct report surfaces.
- `school-report-pdf`, `finance-pdf`, `calendar-pdf`, `library-pdf`, `behaviour-pdf`, `student-login-pdf`, `teacher-login-pdf`, `student-login-pdf-archive`, `teacher-login-pdf-archive` are separate PDF paths.
- Report workflows migration and report document RPCs exist.
- Report export correctness, PDF accessibility, print layout, locale/timezone, and large data export limits are unknown.

### Settings
- `SchoolSettingsPage`, `SchoolSettings` types, `school_academic_policies`, `school_communication_settings`, `school_module_settings`, `school_security_settings`, `school_integration_settings`, `school_notification_templates`, platform settings panel, system owner settings.
- Settings responsibilities are distributed across school, platform, module, communication, security and integration.
- Setting validation and cross-setting dependencies are unknown.

### Error/loading
- `AppErrorBoundary`, `Feedback`, `LoadingState`, `ErrorState`, route gate loading states.
- Page-level `console.error`, error messages and retry buttons exist.
- `SystemOwnerErrorsPage`, `SystemOwnerIncidentsPage`, diagnostic errors.
- Central error taxonomy/correlation ID/telemetry is unknown.
- Async loading/loading skeleton coverage is unknown.

### Responsive
- `styles.css` is a large global stylesheet. Responsive breakpoints are likely present; exact device coverage unknown.
- Dedicated mobile install page and Android app access migration.
- Mobile navigation in AppShell exists.
- Actual mobile/tablet usability tests are unknown.

### Accessibility
- `SystemOwnerAccessibilityPage`, accessibility tracker migration.
- `aria-*`, labels and alt text evidence exists in pages/components.
- Actual WCAG level, keyboard path, focus management, screen reader, contrast and reduced motion compliance unknown.
- Command palette has keyboard behavior; actual focus trap/announcement coverage unknown.

### Performance
- AppShell logs performance route/render metrics to `platform_performance_metrics` RPC/insert.
- `SystemOwnerPerformancePage`, platform performance metrics migration.
- Route normalization hides UUID segments.
- Bundle analysis, code splitting, query index plan, N+1 query review, PDF/report large dataset behavior, and mobile performance budgets unknown.
- Many direct Supabase queries and large pages can increase bundle/runtime work, but actual measurement is unknown.

## 8. Independently brainstormed proposals

Fields for every proposal: name; purpose; problem; intended users; how it should work; dependencies; complexity; priority; current/future release. Current/future release format: Current = current code evidence; Future = proposed 2027 release. “No current code” is explicit.

### 8.1 New features (30 minimum)

| Name | Purpose | Problem | Intended users | How it should work | Dependencies | Complexity | Priority | Current / future release |
|---|---|---|---|---|---|---|---|---|
| Unified activity feed | Cross-module activity timeline | Users jump across audit, messages, reports and workflows | School admins, staff, parents | School-scoped event stream with filters, links and permissions | Audit events, RLS, event schema | High | P1 | Current: separate audit/notification surfaces; Future: 2027 R2 |
| School-wide search v2 | Find people, records, documents and actions | Command palette is limited to selected records/actions | All authenticated users | Federated search with permission-aware results and ranking | Command palette, search RPC, indexes | High | P1 | Current: command palette/global command palette; Future: 2027 R1 |
| Cross-module workflow inbox | One approval/action queue | Approvals are dispersed across admissions, finance, safeguarding, leave | Admins, managers, staff | Unified queue with SLA, assignee, action, context, history | Workflow tables/RPCs, permissions | High | P1 | Current: separate workflow pages; Future: 2027 R2 |
| Parent self-service portal v2 | Improve family experience | Parent access and family communications are fragmented | Parents/guardians | Single family dashboard for students, attendance, fees, behaviour, messages | Parent linking, student portal, RLS | High | P1 | Current: parent access/family communications; Future: 2027 R1 |
| Student wellbeing dashboard | Consolidate wellbeing signals | Health, behaviour, attendance and safeguarding are separate | Students, counsellors, admins | Permissioned summary with trends and escalation links | Health/behaviour/attendance RLS | High | P1 | Current: separate modules; Future: 2027 R3 |
| Staff leave self-service | Request/approve leave in one flow | Staff leave exists, but navigation/UX may be dispersed | Staff, HR, managers | Calendar-based request, balance, substitute, approvals | Staff HR/payroll, leave tables | Medium | P1 | Current: staff leave migration; Future: 2027 R1 |
| Substitute coverage marketplace | Match substitute availability | Substitute availability exists but not a unified matching workflow | HR, managers, substitutes | Recommend/assign substitutes with conflicts and confirmation | Staff leave/substitute availability | High | P1 | Current: substitute availability migration; Future: 2027 R2 |
| Timetable conflict simulator | Preview proposed timetable changes | Generation/conflict validation is complex | Academic coordinators | What-if scenario with conflict heatmap and rollback | Timetable generation, schedules | High | P1 | Current: timetable manager/generation; Future: 2027 R2 |
| Attendance anomaly detection | Detect unusual attendance patterns | Attendance followup is rule-based | Admins, teachers, safeguarding | Anomaly flags for streaks, class patterns, missing registers | Attendance history, analytics | High | P2 | Current: followup/leave scans; Future: 2027 R3 |
| Smart absence follow-up | Prioritize follow-up actions | Absence reminders and followup tasks are separate | Teachers, admins, parents | SLA queue, communication templates, outcome tracking | Attendance followup/reminders | Medium | P1 | Current: attendance automation; Future: 2027 R1 |
| Fee payment plan self-service | Allow families to propose plans | Arrears plans exist but family interaction unknown | Parents, bursar | View arrears, propose plan, approval, payment schedule | Finance arrears/payment plans | High | P1 | Current: arrears payment plans migration; Future: 2027 R2 |
| Fee receipt wallet | Store/download payment receipts | PDF/receipt behavior unknown | Parents, finance | Receipt list, download, email, tax/invoice references | Finance payments/PDF | Medium | P1 | Current: finance/PDF evidence; Future: 2027 R1 |
| Procurement approval cockpit | End-to-end purchasing | Procurement page/workflows may be fragmented | Procurement, finance, admins | Requisition, quotes, PO, invoice, receipt, budget check | Procurement/admin workflows/finance | High | P1 | Current: procurement/admin workflow pages; Future: 2027 R2 |
| Asset lifecycle register | Track school assets | Facilities/procurement may not share asset records | Facilities, procurement, IT | Asset ID, location, custodian, warranty, maintenance, disposal | Facilities/procurement/IT tables | High | P2 | Current: separate pages; Future: 2027 R3 |
| Incident command center | Coordinate incidents across modules | Incidents are platform owner and safeguarding separate | School admins, safeguarding, system owner | Incident record, severity, responders, timeline, postmortem | Safeguarding, system owner incidents | High | P1 | Current: system owner incidents/safeguarding; Future: 2027 R2 |
| Safeguarding case collaboration | Secure case notes and actions | Safeguarding escalation workflow exists | Safeguarding officers, admins | Restricted case, tasks, chronology, disclosure controls | Safeguarding workflow/RLS | High | P1 | Current: safeguarding escalation migration; Future: 2027 R1 |
| Visitor pre-registration | Invite visitors before arrival | Visitor management exists, but pre-registration unknown | Secretary, hosts, visitors | Host creates invite, QR, expected arrival, badge | Visitor management/QR | Medium | P1 | Current: visitor management/QR; Future: 2027 R1 |
| Visitor watchlist/expiry | Improve visitor safety | Watchlist/expiry behavior unknown | Secretary, safeguarding | Configurable deny/review lists and badge expiry | Visitor tables/RLS | Medium | P2 | Current: visitor management; Future: 2027 R2 |
| Student profile change request v2 | Unified correction workflow | Profile correction requests and record history are separate | Students/parents, admins | Request fields, evidence, approval, audit, version diff | Profile correction/history | Medium | P1 | Current: profile correction panel/history; Future: 2027 R1 |
| Guardian consent hub | Centralize guardian consents | Guardian verification and parent linking are separate | Parents, admins | Consent records, expiry, revocation, audit | Guardian verification/parent linking | High | P1 | Current: guardian verification/parent invite; Future: 2027 R2 |
| Admissions applicant portal v2 | Better applicant experience | Public submission hardening exists, but UX unknown | Applicants, parents, admissions | Save/resume, document checklist, interview, offer/deposit | Admissions portal/document queue | High | P1 | Current: public admissions/admission workflows; Future: 2027 R1 |
| Interview scheduling self-service | Applicants choose slots | Interview scheduling page exists | Applicants, admissions | Available slots, confirmation, reschedule, reminders | Interview scheduling/notifications | Medium | P1 | Current: interview scheduling; Future: 2027 R1 |
| Curriculum map planner | Map curriculum across terms | Curriculum intelligence exists, but plan UX unknown | Academic coordinators, teachers | Term map, standards, lessons, assessments, coverage gaps | Curriculum core/plans/coverage | High | P1 | Current: curriculum intelligence/plans; Future: 2027 R1 |
| AI curriculum copilot with review | Assist plan generation | Curriculum AI BYOK exists | Teachers, coordinators | Draft plans/questions, citations, review, approval, cost limits | curriculum-ai, BYOK, RLS | High | P1 | Current: curriculum-ai/BYOK; Future: 2027 R1 |
| Learning material recommendation | Suggest relevant materials | Materials and curriculum alignment are separate | Students, teachers | Recommend by subject, term, assessment, learner needs | Curriculum/learning materials | High | P2 | Current: materials/curriculum modules; Future: 2027 R3 |
| Assignment rubric builder | Standardize marking | Assignments/submissions exist, but rubric unknown | Teachers, students | Rubric criteria, levels, scoring, feedback | Assignments/submissions | Medium | P1 | Current: assignments; Future: 2027 R1 |
| Assignment plagiarism/originality check | Detect copied work | Originality checking unknown | Teachers, admins | Optional provider check, review, no auto-grade | Assignments, external provider | High | P2 | Current: no evidence; Future: 2027 R3 |
| Standards-based report cards | Generate standards reports | Report workflows exist, but standard alignment unknown | Teachers, parents, admins | Standards, attainment, comments, report card PDF | Curriculum alignment/report workflows | High | P1 | Current: report workflows/curriculum alignment; Future: 2027 R2 |
| School calendar subscription | Subscribe to calendar | Calendar is in-app only | Students, parents, staff | ICS feed per audience, timezone, exclusions | Calendar/events RLS | Medium | P1 | Current: calendar/events; Future: 2027 R1 |
| Emergency broadcast mode | Rapid multi-channel notice | Announcements/communications separate | School admins, all users | One emergency message to push/SMS/email/site | Communications, providers, RLS | High | P1 | Current: communications/settings; Future: 2027 R2 |
| Offline-first mobile workspace | Work with intermittent connectivity | Mobile install exists, but offline behavior unknown | Staff, students | Local queue, sync, conflict resolution | PWA/mobile app, Supabase | High | P2 | Current: mobile install/Android access; Future: 2027 R3 |
| Data export/retention center | Manage export and deletion | Settings/retention behavior unknown | Admins, auditors, system owner | Policy, export, deletion, legal hold, audit | Settings, audit, RLS | High | P1 | Current: retention settings partly; Future: 2027 R2 |
| School onboarding checklist | Guided setup | Setup health exists, but guided completion unknown | New school admins | Checklist, dependency validation, sample data, completion | Setup health, school settings | Medium | P1 | Current: setup health; Future: 2027 R1 |
| Release readiness dashboard | Control releases | System owner releases/update logs exist | System owner, support | Health gates, migration/config/function checks, rollback | System owner releases, workflows | High | P1 | Current: releases/update log; Future: 2027 R1 |
| In-app guided tours | Teach new workflows | No evidence of guided tours | All users | Role-aware tours, versioned steps, dismiss | Navigation/routes | Medium | P2 | Current: no evidence; Future: 2027 R2 |

### 8.2 Improvements (15 minimum)

| Name | Purpose | Problem | Intended users | How it should work | Dependencies | Complexity | Priority | Current / future release |
|---|---|---|---|---|---|---|---|---|
| Central route registry | One route source of truth | Route declarations, titles, navigation and permission maps drift | Developers | Typed route registry with path, title, roles, module, permission | React Router, navigation | High | P1 | Current: manual maps; Future: 2027 R1 |
| Central permission policy | Unify role/module/action policy | Frontend role arrays and database RLS are separate | Developers, admins | Policy DSL consumed by frontend and SQL/RPC generation | Permission migration/RLS | High | P1 | Current: AppShell/RLS/permissions; Future: 2027 R2 |
| Generated database types | Remove type drift | database.ts hand-maintained subset | Developers | Generate types from live schema in CI | Supabase CLI/schema | Medium | P1 | Current: hand types; Future: 2027 R1 |
| Supabase direct-call service layer | Centralize queries/RPC | Pages call Supabase directly | Developers | Typed repository/service modules with error mapping | Supabase client/types | High | P1 | Current: direct calls; Future: 2027 R2 |
| Error telemetry and correlation | Trace failures | Console/page errors and owner errors are disconnected | Support, developers | Correlation IDs, structured error, source, retry, telemetry | System owner errors, logging | High | P1 | Current: separate error surfaces; Future: 2027 R1 |
| Loading/skeleton standard | Consistent async UX | Loading states vary | All users | Shared skeletons, suspense, retry, stale data | Feedback components | Medium | P1 | Current: Feedback/loading states; Future: 2027 R1 |
| Accessibility baseline | Enforce accessibility | Tracker exists, compliance unknown | All users | Automated axe + keyboard/manual audit + WCAG gates | Accessibility tracker/CSS | High | P1 | Current: tracker/page; Future: 2027 R1 |
| Responsive test matrix | Validate mobile/tablet | Responsive coverage unknown | All users | Device matrix, visual regression, touch/zoom checks | Playwright/browser tools | Medium | P1 | Current: CSS/mobile page; Future: 2027 R1 |
| Query performance budget | Prevent slow queries | Performance metrics exist, budgets unknown | Developers, owners | Query plan, p95 route, bundle and API budgets | Performance metrics | High | P1 | Current: performance logging; Future: 2027 R1 |
| Fresh migration validation | Prove clean install | 122 repair-heavy migrations | Developers, owners | CI fresh database, migrate, seed, smoke test | Supabase CLI | High | P1 | Current: migration history; Future: 2027 R1 |
| Edge Function deployment manifest | Prevent config drift | config missing/extra functions | Developers, owners | Manifest generated from function folders; CI deploy/check | config.toml/functions | Medium | P1 | Current: drift evidence; Future: 2027 R1 |
| Function authorization standard | Consistent JWT/secrets | verify_jwt=false all declared functions | Developers, security | Shared auth helper, explicit role checks, secret rotation | Edge Functions/shared login | High | P1 | Current: verify_jwt=false; Future: 2027 R1 |
| Notification service abstraction | Unify providers/templates | Login, attendance, behaviour, staff reminders separate | Admins, users | Provider adapter, templates, delivery status, retry | Email/SMS/push settings | High | P1 | Current: separate flows; Future: 2027 R2 |
| Report/document service | Unify PDF/export | Many PDF libs and report surfaces | Staff, parents, admins | Typed report templates, locale, pagination, accessibility | PDF libs/official documents | High | P1 | Current: separate PDF files; Future: 2027 R2 |
| Scheduled job observability | See job health | Cron jobs exist, failure visibility unknown | Owners, developers | Job run table, status, retry, alert, dead-letter | pg_cron/net/vault | High | P1 | Current: cron jobs; Future: 2027 R1 |
| School settings validation | Prevent invalid combinations | Settings distributed | Admins | Cross-setting validation, dependency preview, rollback | Settings tables | Medium | P1 | Current: settings tables/pages; Future: 2027 R1 |

### 8.3 Mergers/consolidations (10 minimum)

| Name | Purpose | Problem | Intended users | How it should work | Dependencies | Complexity | Priority | Current / future release |
|---|---|---|---|---|---|---|---|---|
| Communications hub | Merge announcements/family/guardian | Dedicated pages plus tab redirects | School admins, parents, staff | Canonical Communications hub with tabs and shared audience/templates | Communications/family/guardian pages | Medium | P1 | Current: partial merge; Future: 2027 R1 |
| Staff + accounting staff | Merge specialist staff management | `/staff` and `/accounting-staff` split | School admins, finance | Staff page with people type/filter and finance role | Staff management/finance roles | Medium | P1 | Current: redirect + staff nav; Future: 2027 R1 |
| Calendar + academic planning | Merge date planning | Academic planning/calendar/timetable date concepts overlap | Coordinators, admins | One term/calendar planning workspace with linked views | Academic planning/calendar/timetable | High | P1 | Current: separate pages; Future: 2027 R2 |
| Attendance register + booklet | Merge attendance entry surfaces | Core attendance and booklet/form tutor surfaces overlap | Teachers, admins | Register entry with booklet snapshot/export mode | Attendance core/booklets | High | P1 | Current: separate attendance/booklet; Future: 2027 R2 |
| Reports + official documents | Merge report output | Reports, report workflows, PDFs, official docs separate | Admins, teachers, parents | Template registry, generation queue, document verification | Report workflows/PDF/docs | High | P1 | Current: separate surfaces; Future: 2027 R2 |
| Student profile + correction history | Merge correction flow | Profile correction panel and history separate | Students, parents, admins | Profile page with request/version/audit tab | Profile correction/history | Medium | P1 | Current: separate panel/page; Future: 2027 R1 |
| Parent access + guardian verification | Merge family identity | Parent linking and guardian verification separate | Parents, admins | Unified guardian identity/consent/verification workspace | Parent invite/guardian verification | High | P1 | Current: separate pages/functions; Future: 2027 R2 |
| Health + behaviour wellbeing | Merge wellbeing view | Health/behaviour/safeguarding separate | Safeguarding, admins, nurses | Permissioned wellbeing case summary and linked records | Health/behaviour/safeguarding RLS | High | P1 | Current: separate modules; Future: 2027 R2 |
| System owner observability | Merge errors/incidents/performance/API health | Owner observability routes separate | System owner | One observability dashboard with tabs/correlation | Owner error/performance/API health | Medium | P1 | Current: separate routes; Future: 2027 R1 |
| Credential setup + temporary password | Merge account activation | Student/teacher setup/change flows duplicated | Admins, students, teachers | Shared activation/temporary password workflow by account type | Credential functions/pages | High | P1 | Current: separate functions/pages; Future: 2027 R1 |

### 8.4 Justified removals (10 minimum)

| Name | Purpose | Problem | Intended users | How it should work | Dependencies | Complexity | Priority | Current / future release |
|---|---|---|---|---|---|---|---|---|
| `/accounting-staff` route | Remove redirect-only route | Redirect to `/staff` adds no functionality | Developers, users | Replace links with `/staff` and remove route | Navigation/links | Low | P1 | Current: redirect route; Future: 2027 R1 |
| `/teachers` route | Remove redirect-only route | Redirect to `/staff?teachers=1` duplicates staff route | Developers, users | Replace links with `/staff?teachers=1`, remove route | Navigation/links | Low | P1 | Current: redirect route; Future: 2027 R1 |
| `/academic-calendar` route | Remove redirect-only route | Calendar owns the feature | Developers, users | Replace links with `/calendar`, remove route | Navigation/links | Low | P1 | Current: redirect route; Future: 2027 R1 |
| Draft recovery demo route | Remove demo from production nav | Demo is not a user product feature | Developers | Keep dev-only demo behind environment flag or remove | Draft recovery lib/demo | Low | P2 | Current: routed/injected demo; Future: 2027 R1 |
| Prerequisite demo route | Remove demo from production | Demo route has no navigation, likely QA/demo | Developers | Keep dev-only or remove after tests | Prerequisite quick create | Low | P2 | Current: routed demo; Future: 2027 R1 |
| Legacy `/teachers` pageNames entry | Remove stale title mapping | Page no longer renders; redirect only | Developers | Remove stale map entry | pageNames | Low | P1 | Current: map entry; Future: 2027 R1 |
| Legacy `module_*` settings mapping duplication | Remove duplicate module map | AppShell manual mapping can drift | Developers | Use central registry/generated config | Module settings/AppShell | Medium | P1 | Current: manual map; Future: 2027 R2 |
| Dedicated announcements/family/guardian pages for school_admin | Remove duplicate school_admin surfaces | School_admin redirects to Communications tabs | School admins | Canonical Communications hub only; keep dedicated pages for non-admin only if needed | Communications redirect | Medium | P1 | Current: partial merge; Future: 2027 R2 |
| Legacy school automations | Remove obsolete cron automations | Explicit remove-school-automations migration exists | Owners, developers | Confirm job names, remove old schedules/functions, keep audit | Cron migration/functions | Medium | P1 | Current: explicit removal migration; Future: 2027 R1 |
| Hand-maintained database types | Remove duplicate schema type source | database.ts can drift | Developers | Generated types as sole source | Supabase CLI/CI | Medium | P1 | Current: hand types; Future: 2027 R1 |

## 9. Current 2027 release recommendations

### 2027 R1 — Foundation and high-risk cleanup
- Central route registry and generated database types.
- Edge Function deployment manifest and authorization standard.
- Fresh migration CI.
- Scheduled job observability.
- Error telemetry/correlation.
- Accessibility/responsive baseline.
- Communications hub partial merge.
- Remove redirect-only routes and stale demo routes.
- Onboarding checklist and release readiness dashboard.
- Parent self-service v2 and admissions applicant portal v2 where current RLS supports them.

### 2027 R2 — Consolidation and workflow depth
- Unified workflow inbox.
- Central permission policy.
- Supabase service layer.
- Notification/report/document services.
- Calendar/academic planning merge.
- Attendance register/booklet merge.
- Parent/guardian identity merge.
- Procurement approval cockpit.
- Safeguarding case collaboration.
- Fee payment plan self-service.

### 2027 R3 — Advanced/experimental
- Wellbeing dashboard.
- Attendance anomaly detection.
- Learning material recommendations.
- Assignment originality.
- Offline-first mobile.
- Asset lifecycle.
- Advanced AI curriculum copilot governance.

## 10. Blockers / unknowns

- **Function deployment drift**: config declares student-behaviour-email but folder missing; curriculum-ai/parent-invite folders exist but config entries missing. Deployment state is unknown.
- **RLS coverage**: 122 migrations contain many policies, but exact table policy coverage and public exposure are not proven by grep.
- **Fresh migration correctness**: 122 repair-heavy migrations; clean database apply and rollback behavior unknown.
- **Workflow schedules**: GitHub workflow exact schedules/triggers and current enabled status unknown.
- **Provider implementations**: SMS/push settings exist, Firebase Admin dependency exists, but provider implementation/usage is unknown.
- **Current feature usage**: no analytics evidence proves which routes/features are actively used.
- **Actual accessibility/WCAG compliance**: tracker exists, but compliance is unknown.
- **Actual responsive coverage**: CSS/mobile page exists, but device test evidence is unknown.
- **Performance budgets**: route metrics exist, but p95 budgets and query plans unknown.
- **Fresh-install vs incremental migration**: unknown.
- **Full function inventory**: 830 create/function/trigger grep matches across 114 migration files; a complete per-function inventory requires a schema/database introspection, not file grep.
- **System owner authorization details**: function code evidence exists, but per-action authorization matrix was not fully inspected.
- **Public RPC exposure**: public routes exist; exact public table exposure and RPC grants are unknown.
- **Current/future release values**: proposals use 2027 release bands; actual product calendar is unknown.

## 11. Stage 1 completion

Stage 1 discovery is complete. This document is the internal inventory and proposal audit. No code was implemented. No unrelated document was overwritten.
