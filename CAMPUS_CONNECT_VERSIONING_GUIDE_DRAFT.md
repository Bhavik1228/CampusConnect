# Campus Connect Versioning Guide — Draft

## Initial convention

Campus Connect releases use:

`CC-MAJOR.MINOR.PATCH`

Example: `CC-1.0.0`.

- **MAJOR**: significant architectural change, major redesign, substantial product change or breaking change.
- **MINOR**: a new feature, module or substantial functionality without a breaking major change.
- **PATCH**: small improvement, minor fix or non-breaking correction.

The initial foundation release is `CC-1.0.0`.

## Release categories

- Major Update
- Minor Update
- Patch
- Hotfix
- Security Update

Hotfix and Security Update are metadata classifications. They do not replace the numeric MAJOR.MINOR.PATCH increment rules.

## Authoritative source

`app/src/config/campus-connect-version.ts` is the authoritative application version source for the current foundation. Update the constant and numeric metadata together when a release is prepared.

Do not duplicate the current version across unrelated UI files. Consumers import the authoritative source.

## Publication rules

- A version may be published once.
- A release record must have a unique version.
- Draft and scheduled records are not published releases.
- Publishing a release record does not imply application code was deployed.
- Deployment remains a controlled operation performed and verified separately.
- Scheduled release records do not automatically publish unless a working scheduled publisher exists.

## Time zone

The standard Friday release window is 15:00 GMT+03:00 (Africa/Dar_es_Salaam). Scheduled timestamps must be explicit timezone-aware values. Do not rely on a developer computer clock.

## Draft limitations

This guide is an initial draft. Future rules for prereleases, build metadata, deprecation, rollback, compatibility and automated deployment will be added after operational review.
