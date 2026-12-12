import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('stage-0 domain scaffold', () => {
  it('has domain/ports directories for pure core', () => {
    expect(fs.existsSync(path.resolve('src/domain'))).toBe(true);
    expect(fs.existsSync(path.resolve('src/ports'))).toBe(true);
  });

  it('loads fixed fixtures', () => {
    const topics = JSON.parse(fs.readFileSync(path.resolve('tests/fixtures/topics.json'), 'utf8'));
    expect(topics.find.mode).toBe('find');
    expect(topics.math.mode).toBe('math');
    expect(topics['static-order'].static).toBe(true);
  });
});
