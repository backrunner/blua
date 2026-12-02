import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';

export function configuredR2(env: NodeJS.ProcessEnv) {
  const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env;
  if (![R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY].some(Boolean)) return null;
  if (!R2_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY)
    throw new Error('Configure all four R2 object-store settings');
  const endpoint = new URL(R2_ENDPOINT);
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    (endpoint.protocol !== 'https:' &&
      !(
        endpoint.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
      ))
  )
    throw new Error('Use an HTTPS R2 endpoint or a loopback development endpoint');
  const client = new S3Client({
    endpoint: endpoint.href,
    region: 'auto',
    forcePathStyle: true,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const Bucket = R2_BUCKET;
  const store = {
    async head(Key: string) {
      try {
        const metadata = await client.send(new HeadObjectCommand({ Bucket, Key }));
        return { key: Key, size: metadata.ContentLength };
      } catch (error) {
        if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404)
          return null;
        throw error;
      }
    },
    async put(Key: string, body: Uint8Array | string, options?: R2PutOptions) {
      const metadata = options?.httpMetadata;
      const ContentType =
        metadata instanceof Headers
          ? (metadata.get('Content-Type') ?? undefined)
          : metadata?.contentType;
      await client.send(
        new PutObjectCommand({ Bucket, Key, Body: body, ...(ContentType ? { ContentType } : {}) }),
      );
    },
    async get(Key: string) {
      try {
        const { Body, ContentLength } = await client.send(new GetObjectCommand({ Bucket, Key }));
        if (!Body) throw new Error('Object response has no body');
        return {
          size: ContentLength,
          get body() {
            return Body.transformToWebStream();
          },
          arrayBuffer: async () => Uint8Array.from(await Body.transformToByteArray()).buffer,
          json: async () => JSON.parse(await Body.transformToString()) as unknown,
        };
      } catch (error) {
        if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404)
          return null;
        throw error;
      }
    },
    async delete(Key: string) {
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
    },
    async list({
      prefix: Prefix,
      cursor: ContinuationToken,
      limit: MaxKeys,
    }: {
      prefix: string;
      cursor?: string;
      limit?: number;
    }) {
      const page = await client.send(
        new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken, MaxKeys }),
      );
      if (page.IsTruncated && !page.NextContinuationToken)
        throw new Error('Missing storage continuation token');
      const objects = (page.Contents ?? []).map((o) => {
        if (!o.Key || !o.LastModified || o.Size === undefined)
          throw new Error('Invalid storage listing');
        return { key: o.Key, size: o.Size, uploaded: o.LastModified };
      });
      return { objects, truncated: Boolean(page.IsTruncated), cursor: page.NextContinuationToken };
    },
  };
  return store as unknown as R2Bucket;
}
