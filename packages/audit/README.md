# @better-forge/audit

Audit log: write, read, entity-type registry and routes.

Status: skeleton. Depends on: `@better-forge/db`.

## Who acted, and how

`audit.actor(identity)` names the user. When the identity came from a personal token (`apiToken.kind === 'personal'`) the actor also carries `via` (`personal token "<name>" (#id)`), which `write` stores in `audit_log.via` and the read route returns; an API token keeps its own name as the actor and has no `via`.
