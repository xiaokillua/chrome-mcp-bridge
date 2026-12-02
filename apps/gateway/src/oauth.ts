import { createHmac } from 'node:crypto';
import Provider, { errors, type Configuration } from 'oidc-provider';
import type { Express, Request, Response } from 'express';
import { BridgeError } from '@chrome-mcp-bridge/core';
import { secureEqual, verifyPassword, type GatewayConfig } from './config.js';
import type { openStore } from './storage.js';

export const MCP_SCOPE = 'browser';
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
function html(res: Response, title: string, body: string) {
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title><style>body{max-width:42rem;margin:10vh auto;padding:1.5rem;font:16px system-ui;line-height:1.6}input,button{font:inherit;padding:.6rem;margin:.5rem 0;display:block}input{width:90%}button{cursor:pointer}code{overflow-wrap:anywhere}</style><h1>${escape(title)}</h1>${body}</html>`);
}

export function createOAuth(config: GatewayConfig, store: ReturnType<typeof openStore>) {
  const resource = `${config.publicOrigin}/mcp`;
  const issuer = `${config.publicOrigin}/oauth`;
  const configuration: Configuration = {
    adapter: store.Adapter,
    clientAuthMethods: ['client_secret_post'],
    responseTypes: ['code'],
    clients: config.clients.map(c => ({
      client_id: c.id, client_name: c.id === 'chatgpt' ? 'ChatGPT' : 'Claude', client_secret: c.secret,
      redirect_uris: c.redirects, response_types: ['code'], grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: 'client_secret_post', scope: `openid offline_access ${MCP_SCOPE}`,
    })),
    cookies: { keys: config.cookieKeys, long: { secure: true, sameSite: 'lax' }, short: { secure: true, sameSite: 'lax' } },
    jwks: config.jwks,
    scopes: ['openid', 'offline_access', MCP_SCOPE],
    claims: { openid: ['sub'] },
    clientBasedCORS: () => false,
    renderError(ctx) {
      ctx.type = 'html';
      ctx.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
      ctx.set('Cache-Control', 'no-store');
      ctx.body = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Authorization failed</title><h1>Authorization could not complete</h1><p>Check your connector URL and client configuration, then retry from the AI client.</p></html>';
    },
    pkce: { required: () => true },
    features: {
      devInteractions: { enabled: false },
      registration: { enabled: false },
      revocation: { enabled: true, allowedPolicy: (_ctx, client, token) => client.clientId === token.clientId },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => resource,
        useGrantedResource: () => true,
        getResourceServerInfo(_ctx, indicator) {
          if (indicator !== resource) throw new errors.InvalidTarget();
          return { scope: MCP_SCOPE, audience: resource, accessTokenTTL: 300, accessTokenFormat: 'opaque' };
        },
      },
    },
    interactions: { url: (_ctx, interaction) => `/interaction/${interaction.uid}` },
    findAccount: (_ctx, id) => id === config.owner.id ? { accountId: id, claims: async () => ({ sub: id }) } : undefined,
    issueRefreshToken: (_ctx, client) => client.grantTypeAllowed('refresh_token'),
    rotateRefreshToken: true,
    // Disconnecting a browser connector revokes its grant, including all tokens
    // and pending work. Apply the same policy to access-token and refresh-token revocation.
    revokeGrantPolicy: () => true,
    ttl: { AccessToken: 300, IdToken: 300, AuthorizationCode: 60, Interaction: 600, Session: 30 * 86400, Grant: 365 * 86400,
      RefreshToken: (_ctx, token) => Math.max(1, Math.min(30 * 86400, (token.iiat ?? token.iat ?? Math.floor(Date.now() / 1000)) + 365 * 86400 - Math.floor(Date.now() / 1000))) },
  };
  const provider = new Provider(issuer, configuration);
  provider.proxy = true;
  const sign = (value: string) => createHmac('sha256', config.cookieKeys[0]).update(value).digest('base64url');
  const csrf = (uid: string) => sign(`interaction:${uid}`);
  const failures = new Map<string, { count: number; until: number }>();
  function checkPassword(req: Request, password: unknown) {
    const ip = req.ip ?? 'unknown';
    const previous = failures.get(ip);
    if (previous && previous.until > Date.now() && previous.count >= 10) return false;
    if (typeof password === 'string' && verifyPassword(password, config.owner.passwordHash)) { failures.delete(ip); return true; }
    if (failures.size >= 1000) failures.clear();
    failures.set(ip, { count: previous && previous.until > Date.now() ? previous.count + 1 : 1, until: Date.now() + 15 * 60_000 });
    return false;
  }
  const originValid = (req: Request) => req.headers.origin === config.publicOrigin;
  function adminSession(req: Request): boolean {
    const cookie = (req.headers.cookie ?? '').split(';').map(s => s.trim()).find(s => s.startsWith('gateway_admin='))?.slice('gateway_admin='.length);
    if (!cookie) return false;
    const [expires, signature] = cookie.split('.');
    return Number(expires) > Date.now() && !!signature && secureEqual(signature, sign(`admin:${expires}`));
  }

  function mount(app: Express, onRevoke: (client: string) => void) {
    provider.on('grant.revoked', ctx => {
      const clientId = ctx.oidc.client?.clientId;
      if (config.clients.some(client => client.id === clientId)) onRevoke(clientId!);
    });
    app.get('/interaction/:uid', async (req, res, next) => {
      try {
        const interaction = await provider.interactionDetails(req, res);
        const clientName = config.clients.find(c => c.id === interaction.params.client_id)?.id;
        if (!clientName) { res.status(400).send('Unknown client'); return; }
        const hidden = `<input type="hidden" name="csrf" value="${csrf(interaction.uid)}">`;
        if (interaction.prompt.name === 'login') {
          html(res, 'Connect your Chrome bridge', `<p>Sign in as the owner to connect ${escape(clientName)}.</p><form method="post" action="/interaction/${escape(interaction.uid)}">${hidden}<label>Owner password<input type="password" name="password" required autocomplete="current-password" maxlength="1024"></label><button name="action" value="login">Sign in</button></form>`);
        } else if (interaction.prompt.name === 'consent') {
          html(res, 'Authorize browser access', `<p>${escape(clientName)} can use the browser tools exposed by this gateway, including actions and developer diagnostics. Access continues until you revoke it.</p><form method="post" action="/interaction/${escape(interaction.uid)}">${hidden}<button name="action" value="approve">Authorize this client</button><button name="action" value="deny">Cancel</button></form>`);
        } else res.status(400).send('Unsupported authorization prompt');
      } catch (error) { next(error); }
    });
    app.post('/interaction/:uid', async (req, res, next) => {
      try {
        const interaction = await provider.interactionDetails(req, res);
        if (!originValid(req) || typeof req.body?.csrf !== 'string' || !secureEqual(req.body.csrf, csrf(interaction.uid))) { res.status(403).send('Invalid request'); return; }
        if (req.body.action === 'deny') { await provider.interactionFinished(req, res, { error: 'access_denied' }, { mergeWithLastSubmission: false }); return; }
        if (interaction.prompt.name === 'login') {
          if (req.body.action !== 'login' || !checkPassword(req, req.body.password)) { res.status(401).send('Invalid credentials or too many attempts'); return; }
          await provider.interactionFinished(req, res, { login: { accountId: config.owner.id, remember: true } }, { mergeWithLastSubmission: false });
        } else if (interaction.prompt.name === 'consent' && req.body.action === 'approve') {
          if (interaction.session?.accountId !== config.owner.id) { res.status(401).send('Owner sign-in required'); return; }
          const clientId = String(interaction.params.client_id);
          if (!config.clients.some(c => c.id === clientId)) { res.status(403).end(); return; }
          const grant = interaction.grantId ? await provider.Grant.find(interaction.grantId) : new provider.Grant({ accountId: config.owner.id, clientId });
          if (!grant) { res.status(400).send('Authorization expired'); return; }
          const details = interaction.prompt.details as { missingOIDCScope?: string[]; missingOIDCClaims?: string[]; missingResourceScopes?: Record<string, string[]> };
          if (details.missingOIDCScope?.length) grant.addOIDCScope(details.missingOIDCScope.join(' '));
          if (details.missingOIDCClaims?.length) grant.addOIDCClaims(details.missingOIDCClaims);
          for (const [audience, scopes] of Object.entries(details.missingResourceScopes ?? {})) {
            if (audience !== resource) throw new errors.InvalidTarget();
            grant.addResourceScope(audience, scopes.join(' '));
          }
          await provider.interactionFinished(req, res, { consent: { grantId: await grant.save() } }, { mergeWithLastSubmission: true });
        } else res.status(400).send('Invalid authorization step');
      } catch (error) { next(error); }
    });
    app.get('/admin', (req, res) => {
      if (!adminSession(req)) { html(res, 'Gateway owner', '<form method="post" action="/admin/login"><label>Owner password<input type="password" name="password" required autocomplete="current-password"></label><button>Sign in</button></form>'); return; }
      const token = sign('admin-csrf');
      html(res, 'Connected AI clients', `<p>Revoking a client stops its active browser requests and removes its saved OAuth grants. Reconnect it to authorize again.</p>${config.clients.map(c => `<form method="post" action="/admin/revoke"><input type="hidden" name="csrf" value="${token}"><input type="hidden" name="client" value="${c.id}"><button>Revoke ${escape(c.id)}</button></form>`).join('')}<form method="post" action="/admin/logout"><input type="hidden" name="csrf" value="${token}"><button>Sign out</button></form>`);
    });
    app.post('/admin/login', (req, res) => {
      if (!originValid(req) || !checkPassword(req, req.body?.password)) { res.status(401).send('Invalid credentials or too many attempts'); return; }
      const expires = Date.now() + 30 * 60_000;
      res.cookie('gateway_admin', `${expires}.${sign(`admin:${expires}`)}`, { secure: true, httpOnly: true, sameSite: 'strict', path: '/admin', maxAge: 30 * 60_000 });
      res.redirect(303, '/admin');
    });
    app.post(['/admin/revoke', '/admin/logout'], (req, res) => {
      if (!originValid(req) || !adminSession(req) || typeof req.body?.csrf !== 'string' || !secureEqual(req.body.csrf, sign('admin-csrf'))) { res.status(403).send('Owner session required'); return; }
      if (req.path === '/admin/logout') res.clearCookie('gateway_admin', { path: '/admin', secure: true, httpOnly: true, sameSite: 'strict' });
      else {
        const client = req.body?.client;
        if (!config.clients.some(c => c.id === client)) { res.status(400).send('Unknown client'); return; }
        store.revokeClient(client); onRevoke(client);
      }
      res.redirect(303, '/admin');
    });
    app.get('/.well-known/oauth-authorization-server/oauth', (req, res) => {
      req.url = '/.well-known/openid-configuration';
      provider.callback()(req, res);
    });
    app.use('/oauth', provider.callback());
  }
  async function authenticate(header: string | undefined) {
    if (!header?.startsWith('Bearer ')) throw new BridgeError('UNAUTHORIZED', 'Connect this MCP server with OAuth first.');
    const token = await provider.AccessToken.find(header.slice(7));
    if (!token || token.accountId !== config.owner.id || token.aud !== resource || !token.scope?.split(' ').includes(MCP_SCOPE) || !token.grantId || !(await provider.Grant.find(token.grantId))) throw new BridgeError('UNAUTHORIZED', 'Access token is expired, revoked, or has the wrong audience.');
    const client = config.clients.find(c => c.id === token.clientId);
    if (!client) throw new BridgeError('UNAUTHORIZED', 'Unknown OAuth client.');
    return { principal: `oauth:${client.id}:${config.owner.id}`, label: client.id === 'chatgpt' ? 'ChatGPT' : 'Claude' };
  }
  return { provider, resource, issuer, mount, authenticate };
}
