import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
export function fileBucket(root: string) {
  function objectPath(key: string) {
    if (!/^(avatars|backups|erased|bodies|maintenance|profiles)\/[a-zA-Z0-9-]+$/.test(key))
      throw new Error('Invalid object key');
    return join(root, key);
  }
  const bucket = {
    async head(key: string) {
      try {
        return { key, size: (await stat(objectPath(key))).size };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
    async put(key: string, body: Uint8Array | string) {
      await mkdir(join(root, key.split('/')[0] ?? ''), { recursive: true, mode: 0o700 });
      const path = objectPath(key);
      const temp = path + '.' + crypto.randomUUID() + '.tmp';
      await writeFile(temp, body, { mode: 0o600 });
      await rename(temp, path);
    },
    async get(key: string) {
      try {
        const data = new Uint8Array(await readFile(objectPath(key)));
        return {
          size: data.byteLength,
          body: data,
          arrayBuffer: () => Promise.resolve(data.buffer),
          json: () => Promise.resolve(JSON.parse(new TextDecoder().decode(data)) as unknown),
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
    async delete(key: string) {
      await rm(objectPath(key), { force: true });
    },
    async list(options: { prefix: string; cursor?: string; limit?: number }) {
      const parts = options.prefix.split('/');
      const [folder, partial = ''] = parts;
      if (
        parts.length !== 2 ||
        !folder ||
        !['avatars', 'backups', 'erased', 'bodies', 'profiles'].includes(folder) ||
        !/^[a-zA-Z0-9-]*$/.test(partial)
      )
        throw new Error('Invalid prefix');
      const dir = join(root, folder);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const names = (await readdir(dir))
        .filter((f) => f.startsWith(partial) && !f.endsWith('.tmp') && f > (options.cursor ?? ''))
        .sort();
      const page = names.slice(0, options.limit ?? 1000);
      const entries = await Promise.all(
        page.map(async (name) => {
          try {
            const s = await stat(join(dir, name));
            return { key: folder + '/' + name, uploaded: s.mtime, size: s.size };
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
            throw error;
          }
        }),
      );
      const objects = entries.filter((entry) => entry !== null);
      return { objects, truncated: names.length > page.length, cursor: page.at(-1) };
    },
  };
  return bucket as unknown as R2Bucket;
}
