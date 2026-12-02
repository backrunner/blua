export const avatarHint = 'Artwork must be a PNG up to 512 × 512 and 256 KiB.';

export async function validateAvatarInput(input: HTMLInputElement, message: string) {
  const file = input.files?.[0];
  let valid = true;
  if (file) {
    valid = file.size >= 33 && file.size <= 256 * 1024;
    if (valid) {
      try {
        const buffer = await file.slice(0, 24).arrayBuffer();
        const bytes = new Uint8Array(buffer),
          view = new DataView(buffer);
        const width = view.getUint32(16),
          height = view.getUint32(20);
        valid =
          [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v) &&
          view.getUint32(12) === 0x49484452 &&
          width > 0 &&
          width <= 512 &&
          height > 0 &&
          height <= 512;
      } catch {
        valid = false;
      }
    }
  }
  if (file !== input.files?.[0]) return false;
  input.setCustomValidity(valid ? '' : message);
  input.setAttribute('aria-invalid', String(!valid));
  return valid;
}
