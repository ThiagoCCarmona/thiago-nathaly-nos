import { describe, expect, it } from 'vitest';
import { computeSquareCropRect } from './media';

describe('computeSquareCropRect', () => {
  it('centers and clamps landscape images at zoom 1 with zero blank margins', () => {
    const centered = computeSquareCropRect(1000, 500, 1, 0, 0);
    expect(centered).toEqual({ sx: 250, sy: 0, side: 500 });

    const shiftedRight = computeSquareCropRect(1000, 500, 1, 1, 1);
    expect(shiftedRight).toEqual({ sx: 0, sy: 0, side: 500 });

    const shiftedLeft = computeSquareCropRect(1000, 500, 1, -1, -1);
    expect(shiftedLeft).toEqual({ sx: 500, sy: 0, side: 500 });

    // Oversized pan values still stay clamped strictly within image bounds
    const overClamped = computeSquareCropRect(1000, 500, 1, 5, -5);
    expect(overClamped).toEqual({ sx: 0, sy: 0, side: 500 });
  });

  it('centers and clamps portrait images at zoom 1 and zoom 3', () => {
    const z1 = computeSquareCropRect(600, 1200, 1, 0, 0);
    expect(z1).toEqual({ sx: 0, sy: 300, side: 600 });

    const z1Bottom = computeSquareCropRect(600, 1200, 1, 0, -1);
    expect(z1Bottom).toEqual({ sx: 0, sy: 600, side: 600 });

    const z3Center = computeSquareCropRect(600, 1200, 3, 0, 0);
    expect(z3Center).toEqual({ sx: 200, sy: 500, side: 200 });

    const z3TopLeft = computeSquareCropRect(600, 1200, 3, 1, 1);
    expect(z3TopLeft).toEqual({ sx: 0, sy: 0, side: 200 });

    const z3BottomRight = computeSquareCropRect(600, 1200, 3, -1, -1);
    expect(z3BottomRight).toEqual({ sx: 400, sy: 1000, side: 200 });
  });

  it('supports zooming out down to 0.5x, clamps zoom to [0.5, 3], and handles degenerate dimensions safely', () => {
    const zoomedOutCentered = computeSquareCropRect(800, 800, 0.5, 0, 0);
    expect(zoomedOutCentered).toEqual({ sx: -400, sy: -400, side: 1600 });

    const zoomedOutPanned = computeSquareCropRect(800, 800, 0.5, 1, -1);
    expect(zoomedOutPanned).toEqual({ sx: -800, sy: 0, side: 1600 });

    const underZoom = computeSquareCropRect(800, 800, 0.2, 0, 0);
    expect(underZoom).toEqual({ sx: -400, sy: -400, side: 1600 });

    const overZoom = computeSquareCropRect(900, 900, 10, 0, 0);
    expect(overZoom).toEqual({ sx: 300, sy: 300, side: 300 });

    expect(computeSquareCropRect(0, 500, 1, 0, 0)).toEqual({
      sx: 0,
      sy: 0,
      side: 0,
    });
  });
});
