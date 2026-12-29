# Campus Connect 2027 Changelog

## Foundation — 2026-12-29

### Added

- Initial Campus Connect version source: `CC-1.0.0`.
- Supabase release foundation for categories, release records, scheduling, publishing, notifications, notification reads and release adoption.
- Update Centre for current version, relevant notifications and published release history.
- System Owner Update Management section for draft/scheduled release records, publishing records and audience notifications.
- Role-aware and school-aware release filtering.
- Initial release categories: Major Update, Minor Update, Patch, Hotfix and Security Update.
- Versioning and release-management draft documentation.

### Preserved

- Existing System Owner update-log management.
- Existing `system_update_logs` and `user_dismissed_update_logs`.
- Existing update-log RLS and login banner behavior.

### Explicitly not implemented

- Wrapped/readiness/productivity/seasonal experience.
- Automatic scheduled publishing.
- Deployment automation.
- Application-code deployment from release-record publishing.

Publishing a release record does not deploy code. Deployment remains a controlled operation.
