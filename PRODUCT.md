# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

School administrators, teachers, students, parents and guardians, and specialist staff use Campus Connect to complete work for their school community. Students may include minors.

## Product Purpose

Help schools coordinate administration, student information, learning, and communication in one school-scoped platform, with relevant workspaces for each role. Success means people can complete their school tasks reliably without exposing unrelated or private records.

## Positioning

Campus Connect brings school operations, student information, learning, and communication together across multiple schools and roles. No exclusive market or performance claim has been confirmed.

## Operating Context

People use school-specific workspaces for tasks such as managing enrollment and staff, teaching and learning, reviewing student information, and communicating with families. Access depends on school membership, role, enabled modules, and permissions. An Android companion app is separate from the web product.

## Capabilities and Constraints

- The web application is built with React, TypeScript, Vite, and React Router.
- Supabase provides authentication and PostgreSQL data with row-level security; Edge Functions handle selected privileged workflows.
- The application supports multiple schools, school memberships, active-school selection, and role-based workspaces.
- Student privacy and safeguarding are core constraints. Students should not access unrelated students' private records, unpublished results, medical records, safeguarding cases, or school administration tools.
- Official school records are managed through authorized school workflows rather than direct student edits.
- Schools can configure their own identity and branding. School data and permissions must remain scoped and enforced server-side.

## Brand Commitments

- Preserve the product name Campus Connect.
- Support school-level branding within the platform.

## Evidence on Hand

- The repository README documents the implemented school, learning, communication, and administration workflows.
- The web app source, Supabase migrations and Edge Functions, and Android companion app are the implementation evidence.
- No customer testimonials, adoption figures, or independently verified performance claims were provided; do not invent them.

## Product Principles

- Keep each person's workspace relevant to their school responsibilities.
- Enforce school and role boundaries on the server, not only in the interface.
- Protect student privacy and sensitive safeguarding information.
- Keep school workflows reliable and make access to records intentional.
