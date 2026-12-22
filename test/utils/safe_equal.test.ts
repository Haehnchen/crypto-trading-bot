import assert from 'assert';
import crypto from 'crypto';
import { safeEqual } from '../../src/utils/safe_equal';

describe('#safeEqual', () => {
  it('matches equal strings and rejects different ones, including different lengths', () => {
    assert.strictEqual(safeEqual('secret', 'secret'), true);
    assert.strictEqual(safeEqual('secret', 'secreT'), false);
    assert.strictEqual(safeEqual('secret', 'secret-and-more'), false);
    assert.strictEqual(safeEqual('', 'secret'), false);
  });

  it('compares with crypto.timingSafeEqual instead of ===', () => {
    const original = crypto.timingSafeEqual;
    let calls = 0;
    crypto.timingSafeEqual = ((a: any, b: any) => {
      calls++;
      return original(a, b);
    }) as typeof crypto.timingSafeEqual;
    try {
      safeEqual('secret', 'secret');
    } finally {
      crypto.timingSafeEqual = original;
    }
    assert.strictEqual(calls, 1);
  });
});
