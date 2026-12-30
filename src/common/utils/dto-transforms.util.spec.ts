import { trimOrNull, trimString, emptyToUndefined } from '@/common/utils/dto-transforms.util';

describe('dto-transforms.util', () => {
  it('trimString trims strings and passes non-strings through', () => {
    expect(trimString({ value: '  hello  ' })).toBe('hello');
    expect(trimString({ value: '' })).toBe('');
    expect(trimString({ value: 42 })).toBe(42);
    expect(trimString({ value: null })).toBeNull();
  });

  it('emptyToUndefined converts whitespace-only strings to undefined', () => {
    expect(emptyToUndefined({ value: '' })).toBeUndefined();
    expect(emptyToUndefined({ value: '   ' })).toBeUndefined();
    expect(emptyToUndefined({ value: 'abc' })).toBe('abc');
    expect(emptyToUndefined({ value: ' abc ' })).toBe(' abc ');
    expect(emptyToUndefined({ value: null })).toBeNull();
  });

  it('trimOrNull trims strings, converts blank strings to null, and preserves null/undefined/non-strings', () => {
    expect(trimOrNull({ value: '  hello  ' })).toBe('hello');
    expect(trimOrNull({ value: '   ' })).toBeNull();
    expect(trimOrNull({ value: '' })).toBeNull();
    expect(trimOrNull({ value: null })).toBeNull();
    expect(trimOrNull({ value: undefined })).toBeUndefined();
    expect(trimOrNull({ value: 123 })).toBe(123);
  });
});
