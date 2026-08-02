// Minimal RFC 9562 UUIDv7 generator: 48-bit big-endian millisecond timestamp
// followed by random bits, with version (0b0111) and variant (0b10) set.
// IDs are time-ordered, which keeps `ORDER BY id` keyset tiebreaks meaningful.
export function uuidv7(nowMs: number = Date.now()): string {
  const timeBytes: number[] = [];
  let time = BigInt(nowMs);
  for (let index = 0; index < 6; index += 1) {
    timeBytes.unshift(Number(time & 0xffn));
    time >>= 8n;
  }

  const randomBytes = Array.from(crypto.getRandomValues(new Uint8Array(10)));
  randomBytes[0] = ((randomBytes[0] ?? 0) & 0x0f) | 0x70;
  randomBytes[2] = ((randomBytes[2] ?? 0) & 0x3f) | 0x80;

  const hex = [...timeBytes, ...randomBytes]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
