import { describe, expect, it, vi } from 'vitest';
import { neatGrid, pickMatrixCount, textFit } from '../../src/app/game/static-layout-calc';

describe('static-layout-calc', () => {
  it('textFit clamps between 0.6 and 1', () => {
    expect(textFit('hi', 20, 200, 0.6)).toBe(1);
    expect(textFit('verylongword', 40, 80, 0.8)).toBe(0.6);
    const mid = textFit('abcd', 20, 60, 0.8); // estimate 4*20*0.8=64 => 0.9375
    expect(mid).toBeCloseTo(0.9375, 4);
  });

  it('neatGrid picks an exact symmetric matrix when available', () => {
    const chooseGrid = vi.fn(() => ({ cols: 3, rows: 2, cellW: 100, cellH: 100, score: 100 }));
    const g = neatGrid(6, 300, 200, chooseGrid);
    expect(g.cols * g.rows).toBe(6);
    expect(g.cols).toBe(3);
    expect(g.rows).toBe(2);
    expect(chooseGrid).not.toHaveBeenCalled();
  });

  it('neatGrid falls back to chooseGrid for degenerate 1-row/1-col cases', () => {
    const chooseGrid = vi.fn(() => ({ cols: 2, rows: 2, cellW: 50, cellH: 50, score: 50 }));
    const g = neatGrid(5, 200, 100, chooseGrid);
    expect(chooseGrid).toHaveBeenCalledWith(5, 200, 100);
    expect(g.cols).toBe(2);
  });

  it('pickMatrixCount prefers fitting matrix nearest requested (ties prefer >= requested)', () => {
    const n = pickMatrixCount(7, { width: 400, height: 600 }, { minTouch: 44, findMin: 4, findMax: 12 });
    // distance tie between 6 and 8 -> prefers 8 because it is >= requested
    expect(n).toBe(8);
  });

  it('pickMatrixCount falls back to largest-size option when none fit', () => {
    const n = pickMatrixCount(12, { width: 80, height: 80 }, { minTouch: 44, findMin: 4, findMax: 12 });
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(4);
    expect(n).toBeLessThanOrEqual(12);
  });
});
