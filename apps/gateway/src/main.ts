import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { loadConfig } from './config.js';
import { createGateway } from './app.js';

const configPath = process.env.GATEWAY_CONFIG ?? join(homedir(), '.config/chrome-mcp-bridge/gateway/config.json');
process.umask(0o077);
const config = loadConfig(configPath);
const gateway = createGateway(config, process.env.GATEWAY_DATABASE ?? join(dirname(configPath), 'gateway.sqlite'));
const port = Number(process.env.PORT ?? 8080);
gateway.server.listen(port, '0.0.0.0', () => console.error(`Chrome MCP gateway listening on ${port}`));
let closing = false;
async function shutdown() { if (closing) return; closing = true; await gateway.close(); }
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
