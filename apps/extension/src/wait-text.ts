// Serialized into the main frame's isolated world as fixed code.
export function containsRenderedText(query: string) {
  if (!document.body || getComputedStyle(document.body).display === 'none') return false;
  const text = document.body.innerText.replace(/\s+/gu, ' ');
  return text.includes(query.replace(/\s+/gu, ' ').trim());
}
