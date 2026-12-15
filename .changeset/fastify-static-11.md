---
'@better-forge/runtime': minor
---

Require `@fastify/static` 11 (peer dependency `^11.0.0`). Version 10 depends on `glob` and `minimatch` releases with known vulnerabilities (GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g, GHSA-c859-jr93-m5j4); a product raises its own `@fastify/static` to 11 when it takes this release.
