const FNV_OFFSET_BASIS = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;
const HEX_RADIX = 16;
const HEX_DIGITS_IN_UINT32 = 8;

/**
 * 8-hex-digit FNV-1a change fingerprint over UTF-16 code units (not cryptographic).
 * Used instead of `crypto.subtle` SHA-256 because the panel is served over `http://`.
 */
export function fingerprint(text: string): string {
  let hash = FNV_OFFSET_BASIS;

  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), FNV_PRIME);
  }

  return (hash >>> 0).toString(HEX_RADIX).padStart(HEX_DIGITS_IN_UINT32, '0');
}
