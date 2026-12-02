export function safeUrl(value: string): string {
  try { const url = new URL(value); return `${url.origin}${url.pathname}`; }
  catch { return '[invalid URL]'; }
}

export function redact(value: unknown, limit = 4000): string {
  let text = typeof value === 'string' ? value : String(value ?? '');
  text = text
    .replace(/https?:\/\/[^\s<>"']+/gi, (url) => safeUrl(url))
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|token|authorization|cookie|set-cookie)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED JWT]')
    .replace(/\b(?:sk|ghp|github_pat|AKIA)[-_A-Za-z0-9]{16,}\b/g, '[REDACTED KEY]');
  return text.length > limit ? `${text.slice(0, limit)}…[truncated]` : text;
}
