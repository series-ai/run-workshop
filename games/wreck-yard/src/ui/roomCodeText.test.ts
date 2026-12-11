import { describe, expect, it } from 'vitest';
import { roomCodeFromText } from './roomCodeText';

describe('roomCodeFromText', () => {
  it('reads a bare code in any case and spacing', () => {
    expect(roomCodeFromText('ylv79w')).toBe('YLV79W');
    expect(roomCodeFromText('  YLV 79W\n')).toBe('YLV79W');
  });

  it('reads the room parameter of a link', () => {
    expect(roomCodeFromText('https://w.run/panysaurusrex/wreck-yard?room=ylv79w')).toBe('YLV79W');
    expect(roomCodeFromText(' http://localhost:4398/?quality=low&room=YLV79W ')).toBe('YLV79W');
  });

  it('refuses text without a valid code', () => {
    expect(roomCodeFromText('')).toBeNull();
    expect(roomCodeFromText('hello there')).toBeNull();
    expect(roomCodeFromText('YLV79')).toBeNull();
    expect(roomCodeFromText('YLV79WX')).toBeNull();
    expect(roomCodeFromText('https://w.run/panysaurusrex/wreck-yard')).toBeNull();
    expect(roomCodeFromText('https://w.run/?room=bad!')).toBeNull();
    expect(roomCodeFromText('https://')).toBeNull();
  });
});
