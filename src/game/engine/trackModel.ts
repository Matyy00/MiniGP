import { TRACK_POINTS } from "../data/trackPoints";
import type { TrackDef } from "../data/tracks";
import { clamp, mod, smoothstep, wrapAngle } from "../core/math";

export interface Locate {
  i: number;
  s: number;
  lateral: number;
}

export interface TrackPose {
  x: number;
  y: number;
  z: number;
  heading: number;
}

const CELL = 32;

/** Geometria toru (czysta matematyka): próbki co ~2 m, wysokości, bandy, krawężniki, linia wyścigowa. */
export class TrackModel {
  readonly n: number;
  readonly ds: number;
  readonly length: number;
  readonly halfWidth: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly tx: Float32Array;
  readonly tz: Float32Array;
  readonly rx: Float32Array;
  readonly rz: Float32Array;
  readonly base: Float32Array;
  readonly lift: Float32Array;
  readonly curv: Float32Array; // dodatnia = zakręt w prawo
  readonly curvMax: Float32Array; // maksimum |curv| w okolicy
  readonly barL: Float32Array;
  readonly barR: Float32Array;
  readonly kerbL: Uint8Array;
  readonly kerbR: Uint8Array;
  readonly gravel: Int8Array;
  readonly racing: Float32Array;
  readonly bounds = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
  readonly water: [number, number][][];
  private grid = new Map<string, number[]>();

  constructor(public readonly def: TrackDef) {
    const flat = TRACK_POINTS[def.id];
    const ctrl: [number, number][] = [];
    for (let i = 0; i < flat.length; i += 2) ctrl.push([flat[i], flat[i + 1]]);
    const m = ctrl.length;
    // gęste próbkowanie Catmull-Rom, potem równy krok
    const dense: [number, number][] = [];
    for (let i = 0; i < m; i++) {
      const p0 = ctrl[(i - 1 + m) % m];
      const p1 = ctrl[i];
      const p2 = ctrl[(i + 1) % m];
      const p3 = ctrl[(i + 2) % m];
      for (let j = 0; j < 8; j++) {
        const t = j / 8;
        const t2 = t * t;
        const t3 = t2 * t;
        const f = (a: number, b: number, c: number, d: number) =>
          0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
      }
    }
    // Ciasne zakręty (promień mniejszy niż szerokość jezdni + zapas) zawijają
    // krawędź asfaltu, a banda na szczycie potrafi przeciąć tor. Wygładzamy
    // wyłącznie takie odcinki, aż promień osiągnie R_MIN. Kolejność i kierunek
    // zakrętów zostają bez zmian — zmienia się tylko geometria ciasnych szczytów.
    {
      const R_MIN = def.halfWidth + 5.5;
      const m2 = dense.length;
      const rad = new Float64Array(m2);
      const measure = () => {
        for (let i = 0; i < m2; i++) {
          const a = dense[(i - 1 + m2) % m2];
          const b = dense[i];
          const c = dense[(i + 1) % m2];
          const ab = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
          const ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
          const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
          rad[i] = area < 1e-7 ? Infinity : (ab * bc * ca) / (4 * area);
        }
      };
      measure();
      // pracujemy tylko w otoczeniu ciasnych zakrętów — reszta toru zostaje nietknięta
      const active = new Uint8Array(m2);
      let activeCount = 0;
      for (let i = 0; i < m2; i++) {
        if (rad[i] >= R_MIN) continue;
        for (let d = -55; d <= 55; d++) {
          const k = ((i + d) % m2 + m2) % m2;
          if (!active[k]) {
            active[k] = 1;
            activeCount++;
          }
        }
      }
      const tmp: [number, number][] = dense.map((p) => [p[0], p[1]]);
      let bestR = 0;
      let stalled = 0;
      for (let pass = 0; activeCount && pass < 2600; pass++) {
        let tight = 0;
        let minR = Infinity;
        for (let i = 0; i < m2; i++) {
          const b = dense[i];
          if (!active[i]) {
            tmp[i][0] = b[0];
            tmp[i][1] = b[1];
            continue;
          }
          const a = dense[(i - 1 + m2) % m2];
          const c = dense[(i + 1) % m2];
          const ab = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
          const ca = Math.hypot(a[0] - c[0], a[1] - c[1]);
          const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
          const R = area < 1e-7 ? Infinity : (ab * bc * ca) / (4 * area);
          rad[i] = R;
          minR = Math.min(minR, R);
          if (R >= R_MIN) {
            tmp[i][0] = b[0];
            tmp[i][1] = b[1];
            continue;
          }
          const w = Math.min(0.5, (R_MIN - R) / R_MIN + 0.12);
          tmp[i][0] = b[0] + ((a[0] + c[0]) / 2 - b[0]) * w;
          tmp[i][1] = b[1] + ((a[1] + c[1]) / 2 - b[1]) * w;
          tight++;
        }
        for (let i = 0; i < m2; i++) {
          if (!active[i]) continue;
          dense[i][0] = tmp[i][0];
          dense[i][1] = tmp[i][1];
        }
        if (!tight) break;
        // gdy promień przestaje rosnąć, dalsze przebiegi nic nie dają
        if (pass % 80 === 79) {
          if (minR > bestR + 0.02) {
            bestR = minR;
            stalled = 0;
          } else if (++stalled >= 2) break;
        }
      }
    }

    const acc = [0];
    for (let i = 1; i <= dense.length; i++) {
      const a = dense[i - 1];
      const b = dense[i % dense.length];
      acc.push(acc[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.length = acc[dense.length];
    const n = Math.round(this.length / 2);
    this.n = n;
    this.ds = this.length / n;
    this.halfWidth = def.halfWidth;
    const fa = () => new Float32Array(n);
    this.x = fa(); this.z = fa(); this.tx = fa(); this.tz = fa(); this.rx = fa(); this.rz = fa();
    this.base = fa(); this.lift = fa(); this.curv = fa(); this.barL = fa(); this.barR = fa(); this.racing = fa();
    this.kerbL = new Uint8Array(n);
    this.kerbR = new Uint8Array(n);
    this.gravel = new Int8Array(n);

    let k = 0;
    for (let i = 0; i < n; i++) {
      const s = i * this.ds;
      while (acc[k + 1] < s) k++;
      const a = dense[k % dense.length];
      const b = dense[(k + 1) % dense.length];
      const f = (s - acc[k]) / (acc[k + 1] - acc[k] || 1);
      this.x[i] = a[0] + (b[0] - a[0]) * f;
      this.z[i] = a[1] + (b[1] - a[1]) * f;
    }
    for (let i = 0; i < n; i++) {
      const a = mod(i - 1, n);
      const b = mod(i + 1, n);
      const dx = this.x[b] - this.x[a];
      const dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
      this.rx[i] = -dz / l;
      this.rz[i] = dx / l;
      this.bounds.minX = Math.min(this.bounds.minX, this.x[i]);
      this.bounds.maxX = Math.max(this.bounds.maxX, this.x[i]);
      this.bounds.minZ = Math.min(this.bounds.minZ, this.z[i]);
      this.bounds.maxZ = Math.max(this.bounds.maxZ, this.z[i]);
      const key = `${Math.floor(this.x[i] / CELL)},${Math.floor(this.z[i] / CELL)}`;
      let cell = this.grid.get(key);
      if (!cell) this.grid.set(key, (cell = []));
      cell.push(i);
    }
    const rawCurv = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = mod(i - 3, n);
      const b = mod(i + 3, n);
      rawCurv[i] = -wrapAngle(Math.atan2(this.tx[b], this.tz[b]) - Math.atan2(this.tx[a], this.tz[a])) / (6 * this.ds);
    }
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let d = -3; d <= 3; d++) sum += rawCurv[mod(i + d, n)];
      this.curv[i] = sum / 7;
    }
    // najostrzejszy zakręt w okolicy — banda musi zmieścić się w promieniu,
    // inaczej jej offset zawija się w stronę środka i tnie asfalt
    this.curvMax = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let d = -5; d <= 5; d++) m = Math.max(m, Math.abs(rawCurv[mod(i + d, n)]));
      this.curvMax[i] = m;
    }
    this.buildHeights();
    this.buildBarriers();
    this.buildKerbs();
    this.buildRacingLine();
    const { minX, maxX, minZ, maxZ } = this.bounds;
    this.water = (def.water ?? []).map((poly) =>
      poly.map(([u, v]) => [minX + u * (maxX - minX), minZ + v * (maxZ - minZ)] as [number, number]),
    );
  }

  private buildHeights() {
    const keys = [...this.def.elevation].sort((a, b) => a[0] - b[0]);
    const m = keys.length;
    for (let i = 0; i < this.n; i++) {
      const f = i / this.n;
      let j = 0;
      while (j < m && keys[j][0] <= f) j++;
      const i1 = mod(j - 1, m);
      const i2 = j % m;
      let span = keys[i2][0] - keys[i1][0];
      if (span <= 0) span += 1;
      let t = f - keys[i1][0];
      if (t < 0) t += 1;
      const u = m === 1 ? 0 : smoothstep(0, 1, t / span) * 0.7 + (t / span) * 0.3;
      this.base[i] = keys[i1][1] + (keys[i2][1] - keys[i1][1]) * u;
    }
    // dodatkowe wygładzenie
    for (let pass = 0; pass < 2; pass++) {
      const copy = this.base.slice();
      for (let i = 0; i < this.n; i++) {
        let sum = 0;
        for (let d = -8; d <= 8; d++) sum += copy[mod(i + d, this.n)];
        this.base[i] = sum / 17;
      }
    }
    // wiadukty: dekoracyjny most i ewentualne skrzyżowanie w ósemce.
    // Dwa różne odcinki toru nie mogą leżeć na tej samej wysokości —
    // jeden z nich musi przechodzić górą.
    for (const br of [this.def.bridge, this.def.crossover]) {
      if (!br) continue;
      const center = br.at * this.length;
      for (let i = 0; i < this.n; i++) {
        let d = Math.abs(i * this.ds - center);
        d = Math.min(d, this.length - d);
        this.lift[i] = Math.max(this.lift[i], br.height * (1 - smoothstep(16, 105, d)));
      }
    }
  }

  /** Indeksy próbek w promieniu (wg siatki). */
  private near(x: number, z: number, radius: number, fn: (j: number) => void) {
    const r = Math.ceil(radius / CELL);
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let a = cx - r; a <= cx + r; a++)
      for (let b = cz - r; b <= cz + r; b++) this.grid.get(`${a},${b}`)?.forEach(fn);
  }

  private buildBarriers() {
    const { n, halfWidth: hw } = this;
    const def = hw + this.def.runoff;
    const gap = Math.ceil(55 / this.ds);
    for (let i = 0; i < n; i++) {
      let l = def;
      let r = def;
      this.near(this.x[i], this.z[i], def * 2 + 4, (j) => {
        let sep = Math.abs(i - j);
        sep = Math.min(sep, n - sep);
        if (sep < gap) return;
        if (Math.abs(this.base[i] + this.lift[i] - this.base[j] - this.lift[j]) > 3.5) return;
        const dx = this.x[j] - this.x[i];
        const dz = this.z[j] - this.z[i];
        const dist = Math.hypot(dx, dz);
        if (dist > def * 2 + 2) return;
        const lim = Math.max(hw + 0.7, dist / 2 - 0.4);
        const along = Math.abs(dx * this.tx[i] + dz * this.tz[i]);
        if (along > dist * 0.85) return;
        if (dx * this.rx[i] + dz * this.rz[i] > 0) r = Math.min(r, lim);
        else l = Math.min(l, lim);
      });
      const c = this.curv[i];
      const cm = Math.max(Math.abs(c), this.curvMax[i]);
      if (cm > 0.001) {
        const local = Math.min(1 / Math.abs(c || cm), 1 / cm - 0.8);
        const inner = Math.max(hw + 0.74, local);
        if (c >= 0) r = Math.min(r, inner);
        else l = Math.min(l, inner);
      }
      // wąski pomost na moście
      if (this.lift[i] > 1.2) {
        l = Math.min(l, hw + 1.8);
        r = Math.min(r, hw + 1.8);
      }
      this.barL[i] = l;
      this.barR[i] = r;
    }
    this.clampBarriers();
    for (const arr of [this.barL, this.barR]) {
      const mins = arr.slice();
      for (let i = 0; i < n; i++) for (let d = -5; d <= 5; d++) mins[i] = Math.min(mins[i], arr[mod(i + d, n)]);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let d = -5; d <= 5; d++) sum += mins[mod(i + d, n)];
        arr[i] = sum / 11;
      }
    }
  }

  /**
   * Banda (razem ze swoją grubością) nie może wejść na asfalt.
   * W ciasnych zakrętach odsunięcie bandy potrafi przekroczyć promień zakrętu —
   * offset zawija się wtedy do środka i ściana tnie tor. Tutaj sprawdzamy
   * faktyczną geometrię (każdy punkt ściany rzutowany na osiową) i dosuwamy
   * bandy do krawędzi jezdni, dopóki nic nie leży na asfalcie.
   */
  private clampBarriers() {
    const { n, halfWidth: hw } = this;
    const need = hw + 0.35;
    const offsets = [-0.7, 0, 0.72];
    for (let pass = 0; pass < 8; pass++) {
      let worst = 0;
      for (const side of [1, -1] as const) {
        const arr = side > 0 ? this.barR : this.barL;
        const next = arr.slice();
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          for (const o of offsets) {
            const la = side * (arr[i] + o);
            const lb = side * (arr[j] + o);
            const ax = this.x[i] + this.rx[i] * la;
            const az = this.z[i] + this.rz[i] * la;
            const bx = this.x[j] + this.rx[j] * lb;
            const bz = this.z[j] + this.rz[j] * lb;
            for (const t of [0, 0.5, 1]) {
              const px = ax + (bx - ax) * t;
              const pz = az + (bz - az) * t;
              const gap = Math.abs(this.locate(px, pz, i).lateral);
              if (gap < need) {
                const shrink = need - gap;
                worst = Math.max(worst, shrink);
                const floor = hw + 0.74;
                const cut = Math.max(floor, arr[i] - shrink - 0.02);
                next[i] = Math.min(next[i], cut);
                if (t > 0) next[j] = Math.min(next[j], Math.max(floor, arr[j] - shrink - 0.02));
              }
            }
          }
        }
        arr.set(next);
      }
      if (worst < 0.01) break;
    }
  }

  private buildKerbs() {
    const { n, curv } = this;
    const mark = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (Math.abs(curv[i]) > 1 / 95) mark[i] = 1;
    for (let i = 0; i < n; i++) {
      if (!mark[i]) continue;
      const turnRight = curv[i] > 0;
      for (let d = -7; d <= 12; d++) {
        const j = mod(i + d, n);
        const inner = turnRight ? this.kerbR : this.kerbL;
        const outer = turnRight ? this.kerbL : this.kerbR;
        if (d <= 6) inner[j] = 1;
        if (d >= 2) outer[j] = 1;
      }
      if (this.def.theme.gravel && Math.abs(curv[i]) > 1 / 48)
        for (let d = -6; d <= 14; d++) this.gravel[mod(i + d, n)] = turnRight ? -1 : 1;
    }
    for (let i = 0; i < n; i++) {
      if (this.barR[i] < this.halfWidth + 1.8) this.kerbR[i] = 0;
      if (this.barL[i] < this.halfWidth + 1.8) this.kerbL[i] = 0;
    }
  }

  private buildRacingLine() {
    const { n } = this;
    const off = new Float32Array(n);
    const max = this.halfWidth - 2.3;
    for (const [k, iters] of [[18, 90], [9, 80], [4, 40]]) {
      for (let it = 0; it < iters; it++) {
        for (let i = 0; i < n; i++) {
          const a = mod(i - k, n);
          const b = mod(i + k, n);
          const mx = (this.x[a] + this.rx[a] * off[a] + this.x[b] + this.rx[b] * off[b]) / 2;
          const mz = (this.z[a] + this.rz[a] * off[a] + this.z[b] + this.rz[b] * off[b]) / 2;
          const target = (mx - this.x[i]) * this.rx[i] + (mz - this.z[i]) * this.rz[i];
          off[i] = clamp(off[i] + (target - off[i]) * 0.6, -max, max);
        }
      }
    }
    this.racing.set(off);
  }

  idx(s: number) {
    return mod(Math.floor(s / this.ds), this.n);
  }

  private sample(arr: Float32Array, s: number) {
    const f = mod(s / this.ds, this.n);
    const i = Math.floor(f);
    const t = f - i;
    return arr[i] + (arr[(i + 1) % this.n] - arr[i]) * t;
  }

  /** Wysokość nawierzchni (z mostem). */
  height(s: number) {
    return this.sample(this.base, s) + this.sample(this.lift, s);
  }

  pose(s: number, lateral = 0): TrackPose {
    const f = mod(s / this.ds, this.n);
    const i = Math.floor(f) % this.n;
    const j = (i + 1) % this.n;
    const t = f - Math.floor(f);
    const rx = this.rx[i] + (this.rx[j] - this.rx[i]) * t;
    const rz = this.rz[i] + (this.rz[j] - this.rz[i]) * t;
    return {
      x: this.x[i] + (this.x[j] - this.x[i]) * t + rx * lateral,
      y: this.height(s),
      z: this.z[i] + (this.z[j] - this.z[i]) * t + rz * lateral,
      heading: Math.atan2(this.tx[i] + (this.tx[j] - this.tx[i]) * t, this.tz[i] + (this.tz[j] - this.tz[i]) * t),
    };
  }

  /** Rzutuje punkt na tor, szukając w pobliżu poprzedniego indeksu (działa też na skrzyżowaniu). */
  locate(x: number, z: number, hint: number): Locate {
    let bestI = hint;
    let bestT = 0;
    let bestD = 1e18;
    const test = (i: number) => {
      const j = (i + 1) % this.n;
      const ax = this.x[i];
      const az = this.z[i];
      const dx = this.x[j] - ax;
      const dz = this.z[j] - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
      if (d < bestD) {
        bestD = d;
        bestI = i;
        bestT = t;
      }
    };
    for (let d = -14; d <= 14; d++) test(mod(hint + d, this.n));
    if (bestD > 30 * 30) for (let i = 0; i < this.n; i++) test(i);
    const lateral = (x - this.x[bestI]) * this.rx[bestI] + (z - this.z[bestI]) * this.rz[bestI];
    return { i: bestI, s: (bestI + bestT) * this.ds, lateral };
  }

  /** Odległość do najbliższej próbki (dla scenerii); zwraca też indeks. */
  distanceTo(x: number, z: number, radius = 96) {
    let best = -1;
    let bd = radius * radius;
    this.near(x, z, radius, (j) => {
      const d = (this.x[j] - x) ** 2 + (this.z[j] - z) ** 2;
      if (d < bd) {
        bd = d;
        best = j;
      }
    });
    return { i: best, dist: best < 0 ? Infinity : Math.sqrt(bd) };
  }

  /** Wolne miejsce: czy punkt leży dalej niż `margin` za bandami dowolnego odcinka toru. */
  clearOf(x: number, z: number, margin: number) {
    let ok = true;
    const reach = this.halfWidth + this.def.runoff + margin;
    this.near(x, z, reach, (j) => {
      if (!ok) return;
      const dx = x - this.x[j];
      const dz = z - this.z[j];
      const bar = dx * this.rx[j] + dz * this.rz[j] > 0 ? this.barR[j] : this.barL[j];
      if (dx * dx + dz * dz < (bar + margin) ** 2) ok = false;
    });
    return ok;
  }

  inWater(x: number, z: number) {
    return this.water.some((poly) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, zi] = poly[i];
        const [xj, zj] = poly[j];
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      }
      return inside;
    });
  }
}
