import { moderate, sitePolicySchema } from '@blua/services';
const policy = sitePolicySchema.parse({
  moderation: 'jev',
  reviewProbability: 0.45,
  spamProbability: 0.9,
});
describe('moderation provider contracts', () => {
  it('sends only the comment in a typed decision model request and applies both inclusive thresholds', async () => {
    for (const [score, status] of [
      [0, 'published'],
      [0.45, 'pending'],
      [0.9, 'spam'],
    ] as const) {
      const verdict = await moderate(
        'A reader comment',
        policy,
        { TYPESAFE_API_KEY: 'fixture' },
        (url, init) => {
          expect(url).toBe('https://api.typesafe.ai/v1/systemone');
          if (typeof init?.body !== 'string') throw new Error('Expected a JSON request');
          const body = JSON.parse(init.body) as {
            state: unknown;
            questions: { spam: { type: string } };
          };
          expect(body.state).toEqual({ comment: 'A reader comment' });
          expect(body.questions.spam.type).toBe('noul');
          return Promise.resolve(
            Response.json({ answers: { spam: { type: 'noul', noul: score } } }),
          );
        },
      );
      expect(verdict.status).toBe(status);
    }
  });
  it('holds malformed provider answers, outages and missing credentials for human review', async () => {
    for (const response of [
      Response.json({ answers: { spam: { type: 'noul', noul: 2 } } }),
      new Response(null, { status: 503 }),
    ]) {
      expect(
        (
          await moderate('Review', policy, { TYPESAFE_API_KEY: 'fixture' }, () =>
            Promise.resolve(response),
          )
        ).reason,
      ).toBe('jev/unavailable');
    }
    expect((await moderate('Review', policy, {})).status).toBe('pending');
  });
  it('handles structured webhook and chat-completions scores and normalizes local terms before egress', async () => {
    const webhook = sitePolicySchema.parse({ moderation: 'webhook', blockedTerms: ['SPAM'] });
    expect((await moderate('Ｓｐａｍ', webhook, {})).reason).toBe('term');
    expect(
      (
        await moderate('Review', webhook, { MODERATION_URL: 'https://provider.example' }, () =>
          Promise.resolve(Response.json({ spamProbability: 1 })),
        )
      ).status,
    ).toBe('spam');
    expect(
      (
        await moderate(
          'Review',
          sitePolicySchema.parse({ moderation: 'llm' }),
          { LLM_URL: 'https://provider.example', LLM_MODEL: 'test' },
          () =>
            Promise.resolve(
              Response.json({ choices: [{ message: { content: '{"spamProbability":0}' } }] }),
            ),
        )
      ).status,
    ).toBe('published');
  });
});
