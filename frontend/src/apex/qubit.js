// One qubit as two complex amplitudes [[re, im], [re, im]], as the server sends them.
// The browser only draws and animates; the server checks every solved task itself.
const R2 = Math.SQRT1_2;
const PI = Math.PI;

const MATRICES = {
  H: [[[R2, 0], [R2, 0]], [[R2, 0], [-R2, 0]]],
  X: [[[0, 0], [1, 0]], [[1, 0], [0, 0]]],
  Y: [[[0, 0], [0, -1]], [[0, 1], [0, 0]]],
  Z: [[[1, 0], [0, 0]], [[0, 0], [-1, 0]]],
  S: [[[1, 0], [0, 0]], [[0, 0], [0, 1]]],
  "S†": [[[1, 0], [0, 0]], [[0, 0], [0, -1]]],
  T: [[[1, 0], [0, 0]], [[0, 0], [R2, R2]]],
  "T†": [[[1, 0], [0, 0]], [[0, 0], [R2, -R2]]],
};

// How each gate turns the sphere: axis and angle.
export const TURNS = {
  H: [[R2, 0, R2], PI],
  X: [[1, 0, 0], PI],
  Y: [[0, 1, 0], PI],
  Z: [[0, 0, 1], PI],
  S: [[0, 0, 1], PI / 2],
  "S†": [[0, 0, 1], -PI / 2],
  T: [[0, 0, 1], PI / 4],
  "T†": [[0, 0, 1], -PI / 4],
};
export const GATES = Object.keys(MATRICES);

const multiply = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];

export function applyGates(gates, state) {
  return gates.reduce(
    (v, gate) => MATRICES[gate].map((row) => add(multiply(row[0], v[0]), multiply(row[1], v[1]))),
    state,
  );
}

export function bloch([a, b]) {
  const ab = multiply([a[0], -a[1]], b);
  return [2 * ab[0], 2 * ab[1], a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2];
}

export function isSameState(u, v) {
  const overlap = add(multiply([u[0][0], -u[0][1]], v[0]), multiply([u[1][0], -u[1][1]], v[1]));
  return overlap[0] ** 2 + overlap[1] ** 2 > 1 - 1e-6;
}

const percent = (p) => `${(Math.round(p * 1000) / 10).toFixed(1).replace(/\.0$/, "")}%`;

// What a participant reads: the two chances and the phase between the amplitudes.
export function describe([a, b]) {
  const chance = a[0] ** 2 + a[1] ** 2;
  let phase = "—";
  if (chance > 1e-6 && chance < 1 - 1e-6) {
    let degrees = ((Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0])) * 180) / PI;
    degrees = Math.round(((degrees % 360) + 360) % 360) % 360;
    phase = `${degrees}°`;
  }
  return { zero: percent(chance), one: percent(1 - chance), phase };
}

export function rotate(v, k, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  const cross = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
  return v.map((value, i) => value * c + cross[i] * s + k[i] * dot * (1 - c));
}
