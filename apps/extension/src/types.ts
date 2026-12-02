export interface Owner { id: string; label: string; remote?: boolean }
export interface Audit { time: string; action: string; status: string; owner?: string; tabId?: number }
export interface PublicTab { tabId: number; owner?: string; title: string; url: string }
export interface ExtensionState {
  connected: boolean;
  paired: boolean;
  paused: boolean;
  owners: Owner[];
  tabs: PublicTab[];
  audit: Audit[];
  developerOrigins: string[];
  remoteOrigins: string[];
  error?: string;
}
export interface Command {
  type: 'command'; id: string; owner: string; remote?: boolean;
  tool: string; args: Record<string, unknown>;
}
export class BridgeError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
