# Student Portal Account Provisioning

## Deployment

Apply migrations in timestamp order, including:

- `202612100001_student_role_workspace.sql`
- `202612100002_student_portal_provisioning.sql`

Deploy the `student-credential-setup` Edge Function and provide `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in the Supabase function environment. The function is authorized with the signed-in administrator's JWT and also verifies an active `school_admin` membership.

Deploy `student-temporary-password-change` as a separate Edge Function. It verifies the signed-in student's server-side temporary-password state and updates the password with the service role. The browser never asks for or sends the student's current password during the first-login change.

## Login identifiers

Identifiers use:

```text
s + normalized student number + normalized first name + @ + configured domain
```

The first name is stripped of punctuation and diacritics, converted to lowercase, and limited to ASCII letters and digits. If no usable ASCII name remains, `student` is used. The original first name remains unchanged in the student record. Duplicate normalized identifiers and existing profile or credential identifiers are shown as collisions or skipped accounts.

This identifier is presented as a login identifier, not an email address or mailbox. Supabase Auth requires an email-shaped identifier internally, and the system explicitly creates it with email confirmation enabled. The school must not imply that the identifier can receive or send email.

## Passwords and recovery

Provisioning uses Supabase Auth's service API to create or reset accounts. Temporary passwords are cryptographically generated and returned to the administrator in memory only. They are not stored in plaintext in application, audit, browser-storage or database records. Supabase Auth stores only its server-side password credential.

The credential record contains only the identifier, membership link, first-change flag and handover expiry. The handover expiry is configurable from 1 to 720 hours. A temporary-password handover PDF is limited to credentials still within that expiry window.

After sign-in, a student must update the password before workspace routes are available. `MfaGate` checks the server credential status and displays the password-change page until `mark_student_password_changed` confirms the change. A restrictive RLS helper also blocks core student records while the first-change flag is active.

Expired passwords or lost credentials must be handled with the administrator's **Reset password** action. The old password is not retrieved or regenerated. The school can assist recovery but must not send credentials to the login identifier.

## PDF delivery

The Student page and **Set up student portal accounts** page generate one PDF per student and an optional combined PDF. PDFs contain sensitive credentials and do not include passwords in file names, URLs or PDF metadata. Downloading is documented as a private handover. PDF generation creates an audit event without credential content.

School branding uses the school name, contact details, address, website and configured primary brand color. The PDF uses the actual Campus Connect sign-in route.

## Administrator workflow

1. Configure **School Settings → Portals & communication → Student login domain**.
2. Open **Students → Set up student portal accounts**.
3. Review creates, skips, missing IDs/names and collisions.
4. Confirm account creation.
5. Download individual PDFs or the bundle from the handover prompt.
6. Use **Reset password** for an existing account only if credentials are lost or expired.

Creating a new student record also attempts one-student provisioning. If the login domain is missing or provisioning fails, the student record remains valid and a retry can be made from the setup page.

## Testing

Run:

```text
npm run test:student-credentials
npm run build
```

The credential tests cover name and domain normalization, duplicate identifier detection, identifier format and temporary-password format.

Before production use, manually verify:

- Supabase Auth account creation, email confirmation and login with a login-only identifier.
- Temporary-password update and workspace lockout until the password is changed.
- Bulk setup preview, existing-account skip and retry after one partial failure.
- PDF branding, expiry, password absence from file names and URLs, and private handover.
- RLS denial for another student's records and restricted modules.
