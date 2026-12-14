# Self-hosted gateway

The gateway exposes the shared browser tools over MCP Streamable HTTP. It serves one owner and one paired local bridge. ChatGPT and Claude have separate OAuth principals and therefore separate browser sessions/tabs. Chrome stays on your computer; the gateway receives tool requests and forwards them over an authenticated outbound device connection.

## Docker setup

Use a Linux Docker host with a public DNS hostname and ports 80/443 available. The Compose stack contains the gateway and Caddy. It does not include a cloud account, a database service, or a public registration flow.

1. Copy `deploy/env.example` to a private file **outside this repository**. Set the hostname, an absolute data directory owned by your deployment UID/GID, and exact OAuth callback URLs from each client. Keep `GATEWAY_UID`/`GATEWAY_GID` aligned with that directory. The example uses ChatGPT's documented stable callback for eligible issuer-identification integrations, `https://chatgpt.com/connector_platform_oauth_redirect`. If the actual connector configuration shows `https://chatgpt.com/connector/oauth/<callback_id>`, copy that complete per-connection URL instead. [OpenAI callback requirements](https://developers.openai.com/plugins/build/auth#protect-callbacks-with-issuer-identification). No wildcard redirects are accepted.
2. From the repository root, build and generate the persistent configuration (replace `/private/gateway.env` with your file):

   ```sh
   docker compose --env-file /private/gateway.env -f apps/gateway/deploy/compose.yaml build
   docker compose --env-file /private/gateway.env -f apps/gateway/deploy/compose.yaml run --rm --no-deps gateway node apps/gateway/dist/setup.js
   docker compose --env-file /private/gateway.env -f apps/gateway/deploy/compose.yaml up -d
   ```

   Create the configured data directory before running setup, with mode `0700`. Setup refuses to overwrite existing `config.json`, writes it with mode `0600`, and prints the generated owner password, OAuth client secrets, device URL and device token once. Store these securely. Restarting containers must reuse this directory; regenerating the owner ID/keys changes identity and invalidates prior connections.
3. Set `CHROME_MCP_DEVICE_TOKEN` in your shell to the device token printed by setup. On the computer running Chrome, replace the example hostname and run `node "$HOME/.chrome-mcp-bridge-cli/bridge.mjs" setup --gateway https://bridge.example.com` for the v0.2 installer, or `chrome-mcp-bridge setup --gateway https://bridge.example.com` for a global install. The local helper connects to the gateway over WebSocket.
4. Add `https://<hostname>/mcp` as a custom MCP connector in each AI client. Choose OAuth with your own/pre-registered client credentials. Use client ID `chatgpt` or `claude` and the corresponding generated secret. Token endpoint authentication is `client_secret_post`. Sign in with the generated owner password and authorize browser access once. Both clients use authorization code with S256 PKCE.
5. Open `https://<hostname>/admin` to revoke a client. This requires the owner password. Revocation removes grants and tokens immediately and cancels that client's active requests. Other clients keep their authorization.

The local bridge's pairing/trust UI controls which operations reach Chrome. Gateway OAuth alone does not grant arbitrary tabs. Reconnects never replay requests; interrupted mutations return `outcome_unknown` and must be inspected before retrying.

## Native development

Use Node 24 LTS. After workspace installation and core build, run `pnpm --filter @chrome-mcp-bridge/gateway typecheck`, `test`, or `build`. `start` launches the compiled service. For configuration generation, set `GATEWAY_PUBLIC_ORIGIN`, `CHATGPT_REDIRECT_URIS`, `CLAUDE_REDIRECT_URIS`, and `GATEWAY_CONFIG` to an external path, then run `pnpm --filter @chrome-mcp-bridge/gateway setup`. Optional `GATEWAY_OWNER_PASSWORD` supplies your own password of 16–1024 characters instead of generating one.

Runtime variables: `GATEWAY_CONFIG` (native default `~/.config/chrome-mcp-bridge/gateway/config.json`; Docker sets `/data/config.json`), `GATEWAY_DATABASE` (default next to configuration), and `PORT` (default `8080`). Put the HTTP listener behind the bundled proxy; it trusts exactly one reverse-proxy hop. Compose does not publish the gateway's internal port.

## Interfaces and persistence

- `/mcp`: POST-only MCP; legacy and modern protocol clients use the official SDK. Only discovery (`initialize`, `server/discover`, `tools/list`, initialization notification) is public. Every tool invocation verifies the opaque token, audience, owner, platform client and still-active grant.
- `/.well-known/oauth-protected-resource/mcp`: MCP resource metadata. Issuer is `https://<hostname>/oauth`; discovery is available at `/oauth/.well-known/openid-configuration` and `/.well-known/oauth-authorization-server/oauth`.
- `/device`: authenticated WebSocket upgrade with `Authorization: Bearer <device token>`; at most 32 pending requests, 60-second timeout, 12 MiB message limit. A replacement connection fails all previous pending requests.
- `/healthz`: minimal public status only.
- SQLite persists sessions, authorization codes, grants and rotating refresh tokens. Token/code consumption and replay records use atomic SQL operations. The configuration stores password hashes, client secrets, cookie keys and signing keys; database and configuration both need private storage and backup.
- Access tokens last 5 minutes. Refresh tokens rotate with a 30-day rolling lifetime and a 1-year maximum chain lifetime. Revocation and refresh-token reuse invalidate the associated grant.

## Validation status

Automated tests exercise the real OAuth provider, discovery, authorization code and PKCE, two client identities, refresh/replay rejection, process restart persistence, immediate revocation, MCP authorization and device forwarding. Real ChatGPT/Claude account connections and public TLS deployment require the user's own hostname and accounts; automated tests do not claim those external integrations are already verified.
