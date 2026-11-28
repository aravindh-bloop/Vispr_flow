import { describe, expect, it } from 'vitest';
import { buildWisprBody } from '../src/stt/wispr-flow';

describe('Wispr Flow request body', () => {
  it('follows the documented schema', () => {
    const body = buildWisprBody(new Uint8Array([82, 73, 70, 70]), {
      languages: ['ta', 'en'],
      speakerName: 'Murugan',
      listenerName: 'Lakshmi',
      dictionary: ['Lakshmi', 'Metformin'],
      sessionId: 's1',
      messages: Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'human' : 'user', content: `m${i}` }) as const),
    });
    expect(body.audio).toBe('UklGRg==');
    expect(body.language).toEqual(['ta', 'en']);
    expect(body.context.app).toEqual({ name: 'Vispr Flow', type: 'other' });
    expect(body.context.dictionary_context).toEqual(['Lakshmi', 'Metformin']);
    expect(body.context.user_first_name).toBe('Murugan');
    expect(body.context.conversation?.participants).toEqual(['Murugan', 'Lakshmi']);
    expect(body.context.conversation?.messages).toHaveLength(6);
    expect(body.context.conversation?.messages[0].content).toBe('m2');
  });

  it('never omits language', () => {
    const body = buildWisprBody(new Uint8Array(), { languages: [], dictionary: [], messages: [] });
    expect(body.language).toEqual(['en']);
    expect(body.context).not.toHaveProperty('conversation');
  });
});
