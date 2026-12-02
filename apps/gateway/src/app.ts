import { createServer } from 'node:http';
import express from 'express';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createToolServer } from '@chrome-mcp-bridge/core';
import type { GatewayConfig } from './config.js';
import { openStore } from './storage.js';
import { createOAuth, MCP_SCOPE } from './oauth.js';
import { DeviceBridge } from './device.js';

const discoveryMethods = new Set(['server/discover', 'initialize', 'notifications/initialized', 'tools/list']);

export function createGateway(config: GatewayConfig, databasePath: string) {
  const app = express();
  app.disable('x-powered-by');
  // Only the bundled reverse proxy can reach the container's HTTP port.
  app.set('trust proxy', 1);
  const server = createServer(app);
  const store = openStore(databasePath);
  const oauth = createOAuth(config, store);
  const device = new DeviceBridge(server, config.deviceToken);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.path !== '/healthz' && req.get('host') !== new URL(config.publicOrigin).host) { res.status(421).send('Unexpected host'); return; }
    next();
  });
  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
  app.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (_req, res) => {
    res.json({ resource: oauth.resource, authorization_servers: [oauth.issuer], scopes_supported: [MCP_SCOPE], bearer_methods_supported: ['header'] });
  });
  app.use(['/interaction', '/admin'], express.urlencoded({ extended: false, limit: '8kb' }));
  oauth.mount(app, client => device.cancelPrincipal(`oauth:${client}:${config.owner.id}`));
  app.all('/mcp', express.json({ limit: '1mb' }), async (req, res, next) => {
    try {
      if (req.headers.origin && req.headers.origin !== config.publicOrigin) { res.status(403).json({ error: 'invalid_origin' }); return; }
      if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); res.status(405).end(); return; }
      const method = req.body?.method;
      if (Array.isArray(req.body) || typeof method !== 'string') { res.status(400).json({ error: 'invalid_request' }); return; }
      const auth = req.headers.authorization;
      // Public discovery describes tools and OAuth requirements; it never invokes Chrome.
      if (!discoveryMethods.has(method) || auth) {
        try { await oauth.authenticate(auth); } catch {
          res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${config.publicOrigin}/.well-known/oauth-protected-resource/mcp", scope="${MCP_SCOPE}", error="invalid_token"`);
          res.status(401).json({ jsonrpc: '2.0', id: req.body.id ?? null, error: { code: -32001, message: 'OAuth authorization is required' } });
          return;
        }
      }
      const handler = createMcpHandler(() => createToolServer(async (tool, args, signal) => {
        // The SDK can perform a follow-up call, so validate the live grant again at dispatch.
        const identity = await oauth.authenticate(auth);
        return device.dispatch(identity.principal, identity.label, tool, args, signal);
      }, MCP_SCOPE));
      await toNodeHandler(handler)(req, res, req.body);
    } catch (error) { next(error); }
  });
  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) { res.end(); return; }
    const status = error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' && error.status >= 400 && error.status < 500 ? error.status : 500;
    res.status(status).json({ error: status < 500 ? 'invalid_request' : 'internal_error' });
  });
  const cleanup = setInterval(() => store.purgeExpired(), 60_000);
  cleanup.unref();
  return { app, server, store, oauth, device,
    async close() {
      clearInterval(cleanup); device.close();
      await new Promise<void>((resolve, reject) => { if (!server.listening) resolve(); else server.close(error => error ? reject(error) : resolve()); });
      store.close();
    },
  };
}
