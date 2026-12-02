import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ExtensionState } from './types';
import './style.css';

async function request(message: Record<string, unknown>): Promise<ExtensionState> {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) throw new Error(response?.error || 'The extension worker did not respond.');
  return response.state;
}

function App() {
  const [state, setState] = useState<ExtensionState>();
  const [setup, setSetup] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [owner, setOwner] = useState('');
  const [tabId, setTabId] = useState('');
  const [developerOrigins, setDeveloperOrigins] = useState('');
  const [remoteOrigins, setRemoteOrigins] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    const refresh = () => request({ type: 'get_state' }).then((value) => { if (alive) setState(value); }).catch((err) => { if (alive) setError(String(err.message)); });
    void request({ type: 'get_state' }).then((value) => {
      if (!alive) return;
      setState(value); setDeveloperOrigins(value.developerOrigins.join('\n')); setRemoteOrigins(value.remoteOrigins.join('\n'));
    }).catch((err) => setError(String(err.message)));
    const timer = setInterval(refresh, 1000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  async function act(message: Record<string, unknown>, success?: string) {
    setBusy(true); setError(''); setNotice('');
    try { setState(await request(message)); if (success) setNotice(success); }
    catch (err) { setError(err instanceof Error ? err.message : 'The request failed.'); }
    finally { setBusy(false); }
  }
  const selectedSession = owner ? state?.owners.find((item) => item.id === owner) : state?.owners[0];
  const selectedOwner = selectedSession?.id || '';
  const selectedTab = tabId || (state?.tabs[0]?.tabId ? String(state.tabs[0].tabId) : '');
  const revokedClientNotice = selectedSession?.remote
    ? 'Remote client access revoked for all its sessions. chrome-mcp-bridge setup --restore-remote restores every blocked remote client. Reconnecting OAuth alone does not restore access.'
    : 'Local client access revoked for all its sessions. Run chrome-mcp-bridge setup --client <id> for this client, then replace its saved MCP configuration. Use --scopes to restrict its capabilities.';
  return <main>
    <header><div className="mark">↔</div><div><h1>Chrome MCP Bridge</h1><p>Local connection and tab access</p></div><span data-testid="connection-status" className={`badge ${state?.connected ? 'online' : ''}`}>{state?.connected ? 'Connected' : 'Offline'}</span></header>
    <section className="controls">
      <button data-testid="pause-toggle" className={state?.paused ? 'primary' : 'danger'} disabled={busy} onClick={() => void act({ type: 'set_paused', paused: !state?.paused })}>{state?.paused ? 'Resume control' : 'Pause all control'}</button>
      <button data-testid="revoke-all" disabled={busy || !state?.connected} onClick={() => void act({ type: 'revoke' }, 'All client access revoked. Restore local clients individually with chrome-mcp-bridge setup --client <id>. chrome-mcp-bridge setup --restore-remote restores every blocked remote client.')}>Revoke all access</button>
    </section>
    {state?.paused && <p className="callout">Control is paused. After resuming, open a new session and assign the tabs you want to use.</p>}
    {(error || state?.error) && <p role="alert" className="error">{error || state?.error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
    <section>
      <h2>Connect this browser</h2>
      <p>Run the local bridge, then paste its JSON setup string. The token stays in this extension.</p>
      <label htmlFor="setup">Setup string</label>
      <textarea id="setup" data-testid="pairing-setup" value={setup} onChange={(event) => setSetup(event.target.value)} placeholder={'{"port": 17373, "token": "…"}'} rows={2} spellCheck={false} autoComplete="off" />
      <button data-testid="pair-button" className="primary" disabled={busy || !setup.trim()} onClick={() => void act({ type: 'pair', setup }, 'Pairing saved. Waiting for the local bridge…').then(() => setSetup(''))}>Pair browser</button>
    </section>
    <section>
      <h2>Assign an existing tab</h2>
      <p>AI-created tabs belong to that session automatically. Existing tabs need your assignment. Tabs share this Chrome profile’s sign-in state.</p>
      <label htmlFor="owner">Client session</label>
      <select id="owner" data-testid="owner-select" value={selectedOwner} onChange={(event) => setOwner(event.target.value)}>
        {!selectedOwner && <option value="">{state?.owners.length ? 'Choose an active session' : 'No active sessions'}</option>}
        {state?.owners.map((item) => <option key={item.id} value={item.id} title={item.id}>{item.label}{item.remote ? ' · remote' : ' · local'} · {item.id.slice(0, 8)}</option>)}
      </select>
      <label htmlFor="tab">Browser tab</label>
      <select id="tab" data-testid="tab-select" value={selectedTab} onChange={(event) => setTabId(event.target.value)}>
        {!state?.tabs.length && <option value="">No eligible tabs</option>}
        {state?.tabs.map((tab) => <option key={tab.tabId} value={tab.tabId}>{tab.owner ? '● ' : ''}{tab.title || tab.url}</option>)}
      </select>
      <div className="row"><button data-testid="assign-tab" className="primary" disabled={busy || !state?.connected || !selectedOwner || !selectedTab} onClick={() => void act({ type: 'assign_tab', owner: selectedOwner, tabId: Number(selectedTab) }, 'Tab assigned.')}>Assign selected tab</button><button disabled={busy || !state?.connected || !selectedOwner} onClick={() => void act({ type: 'revoke', owner: selectedOwner }, revokedClientNotice)}>Revoke client access</button></div>
      <p>Revocation removes access for every session of the selected client. To release only one session’s tabs, ask the AI to close that session. The tabs stay open.</p>
    </section>
    <details>
      <summary>Remote & developer permissions</summary>
      <label htmlFor="remote-origins">Remote allowed origins</label>
      <p>Remote clients can access only these exact origins. Include the port when needed; one origin per line. Empty means no remote browser access.</p>
      <textarea id="remote-origins" data-testid="remote-origins" value={remoteOrigins} onChange={(event) => setRemoteOrigins(event.target.value)} rows={3} placeholder={'https://example.com\nhttp://localhost:3000'} spellCheck={false} />
      <button disabled={busy} onClick={() => void act({ type: 'set_remote_origins', origins: remoteOrigins.split('\n') }, 'Remote origin permissions saved.')}>Save remote origins</button>
      <label htmlFor="developer-origins">Additional developer origins</label>
      <p>Console, network metadata and performance tools are enabled on localhost by default. Add only origins you want to debug. Headers, request bodies and object contents are never returned.</p>
      <textarea id="developer-origins" data-testid="developer-origins" value={developerOrigins} onChange={(event) => setDeveloperOrigins(event.target.value)} rows={3} placeholder="https://staging.example.com" spellCheck={false} />
      <button disabled={busy} onClick={() => void act({ type: 'set_developer_origins', origins: developerOrigins.split('\n') }, 'Developer origin permissions saved.')}>Save developer origins</button>
    </details>
    <section><h2>Recent activity</h2><p>Action names and outcomes only. Page contents and input text are not stored here.</p>
      <ul className="activity">{state?.audit.slice(0, 8).map((item, index) => <li key={`${item.time}-${index}`}><span>{item.action}</span><small>{item.status}</small></li>)}{!state?.audit.length && <li className="muted">No browser actions yet.</li>}</ul>
    </section>
    <footer>Browser restart or a lost connection releases tab assignments. Password, one-time-code and payment fields require manual entry.</footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
