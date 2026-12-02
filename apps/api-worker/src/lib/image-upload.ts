import { COMMENT_IMAGE_SOURCE_BYTES } from '@blua/contracts/comment-media';
import { HTTPException } from 'hono/http-exception';

const COMMENT_METADATA_BYTES = 64 * 1024;
export const COMMENT_UPLOAD_BYTES = COMMENT_IMAGE_SOURCE_BYTES + COMMENT_METADATA_BYTES + 4096;

export interface CommentAttachment {
  file: File;
  description: string;
}

function invalidUpload() {
  return new HTTPException(400, { res: Response.json({ code: 'invalid_image' }, { status: 400 }) });
}

function tooLarge() {
  return new HTTPException(413, {
    res: Response.json({ code: 'payload_too_large' }, { status: 413 }),
  });
}

// multipart/mixed is a non-simple request. Cross-origin embeds retain the
// gateway's CSRF and preflight checks while sending the original binary file.
export async function readCommentUpload(request: Request, contentType: string) {
  if (Number(request.headers.get('Content-Length')) > COMMENT_UPLOAD_BYTES) throw tooLarge();
  if (!request.body) throw invalidUpload();
  let received = 0;
  const stream = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > COMMENT_UPLOAD_BYTES) throw tooLarge();
        controller.enqueue(chunk);
      },
    }),
  );
  let form: FormData;
  try {
    form = await new Response(stream, {
      headers: { 'Content-Type': contentType.replace(/^multipart\/mixed/i, 'multipart/form-data') },
    }).formData();
  } catch {
    if (received > COMMENT_UPLOAD_BYTES) throw tooLarge();
    throw invalidUpload();
  }
  const file = form.get('image'),
    description = form.get('description'),
    comment = form.get('comment');
  if (
    [...form.keys()].length !== 3 ||
    !file ||
    typeof file === 'string' ||
    !file.size ||
    typeof description !== 'string' ||
    !description.trim() ||
    description.trim().length > 160 ||
    typeof comment !== 'string'
  )
    throw invalidUpload();
  if (
    file.size > COMMENT_IMAGE_SOURCE_BYTES ||
    new TextEncoder().encode(comment).byteLength > COMMENT_METADATA_BYTES
  )
    throw tooLarge();

  const headers = new Headers(request.headers);
  headers.delete('Content-Length');
  headers.set('Content-Type', 'application/json');
  return {
    attachment: { file, description: description.trim() },
    request: new Request(request, {
      headers,
      body: comment,
    }),
  };
}
