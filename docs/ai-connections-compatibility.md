# AI Connections compatibility checkpoint

December 16, 2026 · [Implementation plan](ai-connections-plan.md) · Local proof, hosted SDK, Claude Desktop, ChatGPT web and Codex app-server reads passed

## Client results

Three separate checks isolate client discovery, OAuth behavior and the cost of current SalesMora operations. No live CRM credentials or real lead records participated. Local CLI tests used temporary profiles. Hosted tests used signed-in accounts in fresh incognito and temporary chats. The separate hosted pilot below uses an isolated staging service. Application dependencies remain unchanged.

| Client | Observed behavior | Pending |
| --- | --- | --- |
| Codex CLI 0.177.1 | Discovered both metadata documents and registered as a public native client. Requested S256 PKCE, state, the MCP resource and `offline_access`. Callback host was `127.0.0.1`. Hosted CLI login and direct app-server tool invocation passed. | Desktop chat UI, client-driven renewal and multi-device identity |
| Claude Code 2.1.348, temporary CLI | Same discovery and PKCE flow. Used `localhost` and omitted scope with this fixture. | Real consent, renewal and tool invocation |
| Claude Desktop 19.28495.1 | Automatic registration, consent and a read in an incognito chat passed on Free via [remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp). | Client-driven renewal and multi-device identity |
| ChatGPT web | The tested Plus account could create a private cloud plugin and read data in Temporary Chat. [Availability](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) varies by account and workspace. | Client-driven renewal and multi-device identity |

The [discovery test](../scripts/ai-connections/discovery.mjs) uses disposable CLI profiles and stops at the authorization URL. The HTTP server only listens on loopback and does not accept credentials. These observations depend on the metadata advertised by the fixture.

## OAuth and MCP proof

The [in-memory probe](../scripts/ai-connections/probe.mjs) used Better Auth 1.7.7, its matching OAuth provider, and the MCP TypeScript SDK 1.32.2. The SDK client and server exchange Streamable HTTP requests in process. The provider handles requests in memory with a synthetic user, simulated consent and a fixed workspace reference.

- Verified registration, authorization code with S256 PKCE, state and callback, a signed 900-second access JWT, issuer, audience, workspace claim and rotated refresh token. Reuse of the spent refresh token failed.
- A role change from Office to Field appeared on refresh. The previous token retained the original fixture grant until expiration. Verification rejected a wrong audience and the original token at its expiration boundary.
- Discovered only `search_leads`. The fixture returned 25 rows by default, capped requests at 100, rejected 101 and restricted the renewed token to 60 assigned rows out of 120. The synthetic predicate does not exercise SalesMora's real authorization engine.
- Repeated the flow with both observed callback host and scope combinations. Both passed. Check actual hosted clients before relying on refresh behavior when scopes are omitted.
- The provider needs a registered resource linked to the client. The test uses open registration, automatic resource linkage and synthetic consent exclusively in memory. Do not publish this harness. The app currently lacks the separate provider package. Pin the matching core and utility versions to avoid npm peer resolution conflicts.

**Phase 2.4 update.** The installed Codex CLI sent a native public registration with one numeric loopback callback, an explicit port and a randomized path. The [discovery test](../scripts/ai-connections/discovery.mjs) checked both registration and authorization against the SalesMora policy. The member must confirm the local request in SalesMora. Two simulated installations shared one Codex slot and renewed separately. The real CLI discovery check stops before sign-in.

**Original pilot limitation.** Public native registration fields are self-declared. Neither a display name nor a callback hostname proves that two installations are the same application. Evaluate supported [OpenAI registration methods](https://developers.openai.com/plugins/build/auth/) and Claude registration options with real clients. Verify an application mapping across devices and distinguish ChatGPT from Codex before enforcing subscription counts. Do not infer identity from the observed differences.

## Native Leads query baseline

The [database rehearsal](../apps/web/src/server/leads/ai-connections.rehearsal.ts) used the local web database role, one synthetic Standard workspace, an Owner, a Field assignee and a single lead. It created and dropped its own PostgreSQL database. Counts are Knex query events per service call, excluding setup, HTTP sessions and OAuth. The CSV stream was fully consumed.

| Operation | Policy loads | Transaction and session control | Other SQL | Total |
| --- | ---: | ---: | ---: | ---: |
| Create and assign | 2 | 4 | 21 | 27 |
| List | 1 | 2 | 6 | 9 |
| Detail | 1 | 2 | 11 | 14 |
| Update | 1 | 2 | 7 | 10 |
| CSV export | 2 | 14 | 11 | 27 |

Policy loads count queries referencing `workspaceRolePolicies`. Control includes transaction boundaries, savepoints and local settings. These counts are neither network latency nor measured MCP savings. Even eliminating the list policy load leaves eight statements in this path. Profile which UI-related results a bounded tool actually needs before optimizing further. Preserve assignment checks and export authorization across stream boundaries.

## Reproduce locally

Use Node 22.23.3. The database command requires the local test database and web role from [development setup](DEV_SETUP.md). Run the discovery commands in a terminal with the corresponding CLI on PATH. Each stops before interactive login.

```sh
pnpm --filter @salesmora/data test:ai-connections:baseline
node scripts/ai-connections/discovery.mjs claude
node scripts/ai-connections/discovery.mjs codex
```

Keep probe dependencies outside the workspace.

```sh
probe_dir="$(mktemp -d)"
cp scripts/ai-connections/probe.mjs "$probe_dir/"
npm install --prefix "$probe_dir" --ignore-scripts --no-audit --no-fund \
  @better-auth/oauth-provider@1.7.7 better-auth@1.7.7 @better-auth/core@1.7.7 \
  @better-auth/utils@0.4.2 @modelcontextprotocol/sdk@1.32.2 jose@6.2.12 zod@4.6.7
node "$probe_dir/probe.mjs"
node "$probe_dir/probe.mjs" claude
node "$probe_dir/probe.mjs" codex
```

## Hosted pilot · December 16

A standalone Railway service in the staging environment exposed only `search_leads` over HTTPS. It had 120 generated records in memory, no database connection and no SalesMora account credentials. The service rejected unauthenticated MCP requests, disallowed callback origins and incorrect pilot codes. The SDK completed PKCE, consent, audience and signature checks, 900-second token issuance and refresh rotation. It retrieved three synthetic records before and after renewal and rejected a 101-row request.

The first browser test exposed a difference from the SDK. A strict no-referrer policy suppressed the origin needed by the approval form. Use a same-origin referrer policy and preserve the server origin check. The temporary provider holds registrations in memory. A restart requires fresh registration.

### Client walkthrough and observed results

- Claude Desktop · Plugins → Add → Add custom connector. Claude detected OAuth and automatic registration. After approval in Firefox, the desktop app listed `search_leads` as read-only. Claude requested permission to use the tool. The test granted it once.
- ChatGPT web · Plugins → Add → Add custom MCP server. The private SalesMora Pilot plugin used OAuth. Try in chat retained the selected plugin in Temporary Chat. No workspace publication was needed.
- Codex CLI 0.177.1 · Used a disposable profile with file-based OAuth storage and `codex mcp login salesmora_pilot --no-browser`. The test harness submitted pilot consent and returned the matching loopback callback to the CLI. In an ephemeral read-only thread, `mcpServerStatus/list` reported OAuth and `search_leads`. The installed Codex app server executed `mcpServer/tool/call` directly. This did not test model selection or the desktop chat UI. The temporary profile was removed.

All three clients returned the same three rows from page 1 with a limit of 3 and a total of 120.

| Name | Stage |
| --- | --- |
| Demo lead 1 | New |
| Demo lead 2 | Contacted |
| Demo lead 3 | Won |

Railway request status checks showed successful registration, consent redirects, token exchanges and MCP requests. Some initial MCP requests returned HTTP 400 before successful retries. The cause remains unverified. The clients also probed unsupported OpenID discovery URLs and proceeded using OAuth metadata. Investigate protocol negotiation with sanitized diagnostics before release.

### Remaining work

The pilot tested a synthetic user and single read tool. It did not validate live workspace permissions, writes, client-driven refresh after idle expiry, disconnection behavior, or reliable application grouping across devices. The SDK tested explicit refresh independently. The installed Claude client used a Claude-hosted callback while Claude Code used loopback. Test a verified mapping before combining their grants. Keep the persistence checkpoint pending review.

### Pilot lifecycle

The temporary Railway service `mcp-pilot-1216` was deleted from staging on December 16, 2026. Its health endpoint returned HTTP 404 and staging web remained online. The provider kept grants in memory. Any saved client entries now point at a retired endpoint. No permanent access was granted. See the [progress tracker](ai-connections-progress.md) for the next steps.

### Phase 2.5 · December 16, 2026

The installed Codex CLI completed discovery, registration, PKCE login, renewal, tool discovery and a read-only `fixture_status` call on loopback HTTPS. The test used an isolated Codex profile, a synthetic member, simulated browser consent and the SalesMora OAuth adapter. The verifier accepted a signed JWT one second before expiry and rejected it at 900 seconds. It rejected a changed signature and the wrong audience. Disconnect released the connection.

The adapter initially rejected registration with HTTP 400. Codex used `/callback` with issuer identification advertised and `/callback/<nonce>` in the earlier discovery test. Both paths now work with numeric IPv4 loopback and explicit confirmation. The successful run challenged unauthenticated discovery with HTTP 401 and negotiated MCP 2025-06-18. The earlier pilot's MCP 400 responses remain unexplained.

The temporary Railway service `ai-verify-qlhesspm` ran the bundled adapter with disposable PostgreSQL, one synthetic Premium workspace and one read-only status tool. Installed Codex completed login and the tool call over public HTTPS. Scripted tests for the exact Claude and ChatGPT redirect URIs rejected an incorrect test key, approved consent, verified state and issuer, exchanged the code, rotated refresh credentials and called the tool. The scripts inspected redirects locally. Live Claude Desktop and ChatGPT checks with this adapter remain pending. The pilot results above apply only to the retired pilot.

The temporary HTTP wrapper returned 401 for a missing bearer token and 400 for malformed credentials. Verify a 401 challenge for invalid or expired credentials in the actual MCP handler during phase 4. Review Better Auth's IP handling before release. The local storage suite reached the provider's token request limit at request 21. It now advances the rate-limit window between independent scenarios in its disposable database. Runtime limits are unchanged.

Railway deleted the temporary service on December 16, 2026. Its health endpoint returned 404, staging web returned 200 and the local Railway link was restored to staging web. The temporary bundle and test key were removed.

### Phase 4 · December 17, 2026

Installed Codex completed OAuth, renewal, discovery, `search_leads` and disconnection using a temporary profile and a synthetic workspace on loopback HTTPS. The handler returned HTTP 401 with a discovery challenge for missing, malformed and expired credentials in automated tests. Claude Desktop and ChatGPT still need live verification against these tools.

Run `pnpm --filter @salesmora/data test:ai-connections:baseline` with a configured local test database and web role. The rehearsal creates and removes its own database. Across 27 synthetic leads, web and MCP first-page IDs, ordering and totals matched for all four roles. Separate checks covered pagination, filtering, notes, assignees, scoped stage counts, reassignment, suspension and workspace isolation.

| Operation | Policy | Transaction control | Other SQL | Total |
| --- | ---: | ---: | ---: | ---: |
| Web list | 1 | 2 | 6 | 9 |
| MCP search | 0 | 2 | 3 | 5 |
| Web detail | 1 | 2 | 11 | 14 |
| MCP detail | 0 | 2 | 2 | 4 |
| MCP pipeline | 0 | 2 | 2 | 4 |
| MCP notes | 0 | 2 | 4 | 6 |
| MCP assignees | 0 | 2 | 3 | 5 |

Counts measure Knex statements per operation. They exclude OAuth issuance and public key loading. Each MCP read checks the account and workspace together and scopes records using current data. No per-call policy, connection, slot or usage query was observed. Web responses include additional UI data. MCP retrieves notes and assignees separately, so totals depend on which tools the client calls.

### Phase 5 · December 17, 2026

Installed Codex used loopback HTTPS to create a synthetic lead, retry the same submission without a duplicate, edit one field and fetch the changed record. The PostgreSQL rehearsal exercised all six changes, including conflicts, access after reassignment, invalid targets, workspace isolation, archive and restore, and a retry after reaching capacity.

| Operation | Policy | Transaction control | Other SQL | Total |
| --- | ---: | ---: | ---: | ---: |
| Web create with assignment | 2 | 4 | 21 | 27 |
| MCP create with assignment | 1 | 4 | 17 | 22 |
| Web update | 1 | 2 | 7 | 10 |
| MCP partial update | 1 | 2 | 7 | 10 |
| MCP assign | 1 | 2 | 8 | 11 |
| MCP change stage | 1 | 2 | 6 | 9 |
| MCP archive or restore | 1 | 2 | 6 | 9 |

Each write uses the current workspace membership and policy under the existing write lock. Creation reuses this authority during assignment. An assigned token whose scope becomes broader in SalesMora must refresh before writing under the new scope. The 15-minute window still applies to connection revocation. Counts measure statements, not latency.

The export tool constructs the Leads page URL locally after authorization. It issues no business SQL and accepts no filters. Actual CSV generation stays in the signed-in web workflow, which used 27 statements for the one-row rehearsal. The link itself grants no access.

### Phase 6 · December 17, 2026

The web production build and 605 focused tests passed. The disposable database suites confirmed prior SQL counts, permission changes, refresh rotation, replay rejection, capacity and disconnection. Installed Codex exercised discovery, OAuth renewal, search, creation, duplicate retry, editing and readback locally.

A loopback TLS reverse proxy exposed an integration issue. Next.js constructed request URLs from its internal listening address. The adapter now validates the incoming Host against the configured HTTPS origin and builds provider requests with that origin. A mismatched host is rejected. The rehearsal keeps OAuth client cookies separate from the SalesMora browser session.

Chrome exercised the compiled sign-in and consent screens. For Claude, ChatGPT and Codex, Playwright intercepted each redirect before it reached the client. Each flow exchanged its code, searched Leads, rotated credentials, disconnected through the management API and failed to refresh after disconnect. Codex required the local confirmation checkbox. The test found no planted account email, password, auth secret, authorization code, PKCE verifier, state or token values in the captured Next.js process output. Restarting with both switches off closed discovery, token issuance and MCP with HTTP 404.

These checks cover local application behavior. Hosted logging, trusted ingress, real Claude Desktop and ChatGPT interaction and renewal after idle expiry remain open. No service was created or deployed. See the [release checklist](ai-connections-release.md).

## Using a connected app

The setup flyouts follow the providers' usage guidance: [Claude](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities) enables connectors in the conversation; [ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) selects a plugin with @ and reselects it for new actions; [Codex](https://learn.chatgpt.com/docs/extend/mcp) uses /mcp to view connected servers. Users can describe the requested task in natural language. Codex desktop chat tool selection against SalesMora has not been live-tested. Available actions depend on SalesMora permissions.

## Temporary recording demo · December 17

At the user's request, a separate `claude-recording-demo-1217` service was created in Railway staging for a read-only Claude recording. Its connector URL is `https://claude-recording-demo-1217-staging.up.railway.app/api/mcp`. It contains 12 fictional home-service leads in memory and exposes only `search_leads`, with text search, stage filtering and bounded pagination. It has no database, real account credentials or access to the existing SalesMora application. No existing application flags or services were changed.

Connection approval requires a separate demo access code and permits only the exact Claude-hosted callback. The plaintext code remains outside the deployment directory; only its hash is configured on the service. OAuth uses S256 PKCE, 15-minute access tokens and rotating refresh credentials. Restarting this standalone service clears its demo identity and grants.

Node 22 tests verified invalid callback rejection, explicit consent, incorrect-code and CSRF rejection, token exchange, refresh replay rejection and read-only tool discovery. Hosted Chrome exercised the approval form, and the MCP SDK searched synthetic leads and renewed access. The browser check intercepted the final callback before leaving the demo. This does not certify real Claude Desktop interaction or the application's production OAuth implementation.

After the user confirmed recording was finished on December 17, Railway service `39a84f24-a0de-4366-86c2-84c899d21c58` was deleted from staging and the local demo access code was removed. Its health and MCP endpoints returned HTTP 404; the existing staging web application returned HTTP 200. Any saved Claude connector now points to a retired endpoint and can be removed in Claude.
