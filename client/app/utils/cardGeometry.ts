/** CSS column-major homography, mapping the four normalized corners of a box.
 * Solve in unit coordinates to avoid unstable pivots for small/giant modules.
 * Folded/degenerate quadrilaterals cannot be projected without a horizon. */
export function cardPerspectiveMatrix(width: number, height: number, corners: readonly number[]): number[] {
  if (!(width > 0 && height > 0) || !Number.isFinite(width + height) || corners.length !== 8 || corners.some(value => !Number.isFinite(value))) {
    throw new Error('Perspective requires a positive box and four finite corners');
  }
  const points = Array.from({ length: 4 }, (_, i) => [corners[i * 2]!, corners[i * 2 + 1]!] as const);
  const crosses = points.map((a, i) => {
    const b = points[(i + 1) % 4]!; const c = points[(i + 2) % 4]!;
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  });
  if (crosses.some(value => Math.abs(value) < 1e-9 || Math.sign(value) !== Math.sign(crosses[0]!))) {
    throw new Error('Perspective corners must form an unfolded, nonzero quadrilateral');
  }
  const source = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const rows: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = source[i]!; const [u, v] = points[i]!;
    rows.push([x!, y!, 1, 0, 0, 0, -u * x!, -u * y!, u]);
    rows.push([0, 0, 0, x!, y!, 1, -v * x!, -v * y!, v]);
  }
  for (let column = 0; column < 8; column++) {
    let pivot = column;
    for (let row = column + 1; row < 8; row++) if (Math.abs(rows[row]![column]!) > Math.abs(rows[pivot]![column]!)) pivot = row;
    if (Math.abs(rows[pivot]![column]!) < 1e-12) throw new Error('Perspective is too close to a collapsed plane');
    [rows[column], rows[pivot]] = [rows[pivot]!, rows[column]!];
    const divisor = rows[column]![column]!;
    for (let j = column; j < 9; j++) rows[column]![j]! /= divisor;
    for (let row = 0; row < 8; row++) if (row !== column) {
      const factor = rows[row]![column]!;
      for (let j = column; j < 9; j++) rows[row]![j]! -= factor * rows[column]![j]!;
    }
  }
  const [a, b, c, d, e, f, g, h] = rows.map(row => row[8]!);
  if ([1, 1 + g!, 1 + g! + h!, 1 + h!].some(value => value <= 1e-9)) throw new Error('Perspective crosses the viewing horizon');
  return [a!, d! * height / width, 0, g! / width, b! * width / height, e!, 0, h! / height,
    0, 0, 1, 0, c! * width, f! * height, 0, 1];
}

/** A circular baseline, with positive angles arching above its endpoints. */
export function cardArcPath(width: number, baseline: number, degrees: number): string {
  if (!(width > 0) || !Number.isFinite(width + baseline + degrees) || Math.abs(degrees) > 180) throw new Error('Invalid text arc');
  if (Math.abs(degrees) < 0.001) return `M 0 ${baseline} L ${width} ${baseline}`;
  const radius = width / (2 * Math.sin(Math.abs(degrees) * Math.PI / 360));
  return `M 0 ${baseline} A ${radius} ${radius} 0 0 ${degrees > 0 ? 1 : 0} ${width} ${baseline}`;
}
