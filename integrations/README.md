# Add exercises from an existing MCP host

This module registers one dated exercise-writing tool on an existing Python FastMCP host. It does not start an HTTP server, implement OAuth, or change The Unstuckery's sign-in.

1. Enable the separately revocable **planner** access described in [Self-hosting](../SELF-HOSTING.md). Do not use a parent session or manager token.
2. Set the exact HTTPS origin and store the planner key in the MCP host's private secret store. Never commit the key or send it as a tool argument.
3. Give the intended private connection a dedicated exercise-write grant. Configure the host to deny every other caller. In a multi-user host, check the verified principal, installation binding, and dedicated scope on every call. Do not use a scope or identity claimed in tool input. Keep the tool out of shared/public registries, and do not expose a generic endpoint or any planner read operation.
4. Import and call `register_unstuckery_tools(mcp, origin=origin, planner_token=secret, authorize=authorized_current_caller)`. The callback must return literal `True` only for the approved connection and must use request-local host authorization; no default authorization is provided.
5. Verify with synthetic data that an unauthenticated or wrongly scoped caller cannot use the tool and the authorized connection can create exactly one test exercise when the same request is retried. Confirm tool discovery and access from the intended client while the operator's computer is offline. Revoke the grant and rotate the planner key if access is no longer needed.

The tool preserves the backend's daily limit and publication checks. It creates a dated practice task, not a reusable optional assignment. If the draft was saved but publication could not be confirmed, retry the identical inputs with the same request ID. Do not generate a new ID for a retry. The tool response contains IDs, date, and publication status only.
