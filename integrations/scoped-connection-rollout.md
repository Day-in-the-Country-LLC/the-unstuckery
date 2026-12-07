# Scoped schoolwork connection

This change does not enable remote access by default. The Unstuckery backend is the enforcement point, not the MCP tool schema.

1. Deploy the reviewed backend in an isolated installation with fictional data. Configure the SHA-256 digest of a newly generated, uniformly random key (at least 32 random bytes, URL-safe encoding) as `UNSTUCKERY_DELEGATED_SCHOOLWORK_SHA256` in the backend's private service environment. Do not copy or expose the assistant, planner, manager, parent, or Google credentials. Remove the digest or replace it to revoke access.
2. Configure the intended TLS origin as `UNSTUCKERY_SCHOOLWORK_ORIGIN` and set the original random key as a secret Worker binding `UNSTUCKERY_SCHOOLWORK_KEY`. Never put the value in source, an MCP argument, logs, or a chat. The HTTPS transport rejects redirects.
3. Wire the host's verified owner and installation identity to the explicit schoolwork tool scope. Only advertise tools once the connection is configured; authorize every call independently. Use the client alongside the assignment adapter. The task routes return only an ID and reuse status; the read route returns minimal plan metadata for one date. Draft and publish use distinct operations; publication is limited to drafts from this connection. Do not expose generic fetch or an arbitrary URL.
4. Verify from the actual MCP client against the isolated installation: no key/wrong key denied, parent and attempt data inaccessible, no changes to existing work, safe retry, planned assignment visible, and a native guided exercise can be published and opened with an answer field. Then deploy reviewed versions and verify minimal access in production. If any check fails, disable the binding and retain the prior release.

No migration is required. This does not change school timer rules, bypass required review, replace submitted answers, or submit anything to a school.
