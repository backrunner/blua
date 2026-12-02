const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64Char(value: number): string {
  return BASE64_ALPHABET.charAt(value);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let base64 = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const chunk = bytes.subarray(index, index + 3);
    const [a = 0, b = 0, c = 0] = chunk;
    base64 += base64Char(a >> 2);
    base64 += base64Char(((a & 0b11) << 4) | (b >> 4));
    base64 += chunk.length < 2 ? '=' : base64Char(((b & 0b1111) << 2) | (c >> 6));
    base64 += chunk.length < 3 ? '=' : base64Char(c & 0b111111);
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    return null;
  }
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = (4 - (base64.length % 4)) % 4;
  const last = BASE64_ALPHABET.indexOf(base64.charAt(base64.length - 1));
  // A final group needs at least two characters, with zero bits beyond the last byte.
  if (
    padding === 3 ||
    (padding === 2 && (last & 0b1111) !== 0) ||
    (padding === 1 && (last & 0b11) !== 0)
  ) {
    return null;
  }
  const padded = base64 + '='.repeat(padding);
  const bytes: number[] = [];
  for (let index = 0; index < padded.length; index += 4) {
    const chunk = padded.slice(index, index + 4);
    const codes = [...chunk].map((char) => (char === '=' ? 0 : BASE64_ALPHABET.indexOf(char)));
    if (codes.some((code) => code === -1)) {
      return null;
    }
    const [c0 = 0, c1 = 0, c2 = 0, c3 = 0] = codes;
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    bytes.push((triple >> 16) & 0xff);
    if (chunk[2] !== '=') {
      bytes.push((triple >> 8) & 0xff);
    }
    if (chunk[3] !== '=') {
      bytes.push(triple & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
