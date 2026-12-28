export const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;

/**
 * The room code in pasted text: a bare code such as "ab c123", or a link with
 * a `room` query parameter. Null when the text holds neither.
 */
export function roomCodeFromText(text: string): string | null {
  const trimmed = text.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const code = new URL(trimmed).searchParams.get('room')?.replace(/\s/g, '').toUpperCase();
      return code && ROOM_CODE_PATTERN.test(code) ? code : null;
    } catch {
      return null;
    }
  }
  const code = trimmed.replace(/\s/g, '').toUpperCase();
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}
