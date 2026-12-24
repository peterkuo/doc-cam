'use strict';

// Pure-JS document imaging engine: corner detection, 4-corner homography,
// 4-edge curved Coons-patch mesh warp, local shadow removal, and JPEG EXIF tagging.
const DocImaging = (() => {
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const clampByte = v => (v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);

  function defaultQuad() {
    return {
      tl: { x: 0.1, y: 0.1 },
      tr: { x: 0.9, y: 0.1 },
      br: { x: 0.9, y: 0.9 },
      bl: { x: 0.1, y: 0.9 }
    };
  }

  function defaultCurveMidpoints(q) {
    return {
      top: { x: (q.tl.x + q.tr.x) / 2, y: (q.tl.y + q.tr.y) / 2 },
      right: { x: (q.tr.x + q.br.x) / 2, y: (q.tr.y + q.br.y) / 2 },
      bottom: { x: (q.bl.x + q.br.x) / 2, y: (q.bl.y + q.br.y) / 2 },
      left: { x: (q.tl.x + q.bl.x) / 2, y: (q.tl.y + q.bl.y) / 2 }
    };
  }

  function quadArea(q) {
    const pts = [q.tl, q.tr, q.br, q.bl];
    let s = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) & 3];
      s += a.x * b.y - b.x * a.y;
    }
    return Math.abs(s) * 0.5;
  }

  function isConvexQuad(q) {
    const pts = [q.tl, q.tr, q.br, q.bl];
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) & 3], c = pts[(i + 2) & 3];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < 1e-6) return false;
      const s = cross > 0 ? 1 : -1;
      if (!sign) sign = s;
      else if (s !== sign) return false;
    }
    return true;
  }

  function pointInQuad(px, py, q) {
    const pts = [q.tl, q.tr, q.br, q.bl];
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) & 3];
      const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
      if (Math.abs(cross) < 1e-6) continue;
      const s = cross > 0 ? 1 : -1;
      if (!sign) sign = s;
      else if (s !== sign) return false;
    }
    return true;
  }

  // Physical document sanity guard:
  // 1) Roughly rectangular perspective (interior angles 48°..132°, opposite edge ratios 0.42..2.4)
  // 2) Large enough and centered near the viewfinder center (contains (0.5, 0.5), area 14%..98%)
  function isPlausibleDocumentQuad(q) {
    if (!q || !q.tl || !q.tr || !q.br || !q.bl) return false;
    const pts = [q.tl, q.tr, q.br, q.bl];
    for (const p of pts) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
      if (p.x < -0.02 || p.x > 1.02 || p.y < -0.02 || p.y > 1.02) return false;
    }
    if (!isConvexQuad(q)) return false;
    const area = quadArea(q);
    if (area < 0.14 || area > 0.98) return false;

    // Centroid near center + viewfinder center (0.5, 0.5) inside the document
    const cx = (q.tl.x + q.tr.x + q.br.x + q.bl.x) * 0.25;
    const cy = (q.tl.y + q.tr.y + q.br.y + q.bl.y) * 0.25;
    if (cx < 0.20 || cx > 0.80 || cy < 0.20 || cy > 0.80) return false;
    if (!pointInQuad(0.5, 0.5, q)) return false;

    // Edge lengths & opposite-side ratio (tightened for realistic document perspective)
    const len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
    const eTop = len(q.tl, q.tr);
    const eRight = len(q.tr, q.br);
    const eBot = len(q.br, q.bl);
    const eLeft = len(q.bl, q.tl);
    if (Math.min(eTop, eRight, eBot, eLeft) < 0.18) return false;
    const hRatio = eTop / eBot;
    const vRatio = eLeft / eRight;
    if (hRatio < 0.62 || hRatio > 1.60 || vRatio < 0.62 || vRatio > 1.60) return false;

    // Interior angles roughly rectangular (62° to 118° => |cos(theta)| <= 0.47)
    for (let i = 0; i < 4; i++) {
      const prev = pts[(i + 3) & 3], cur = pts[i], next = pts[(i + 1) & 3];
      const v1x = prev.x - cur.x, v1y = prev.y - cur.y;
      const v2x = next.x - cur.x, v2y = next.y - cur.y;
      const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (l1 < 1e-6 || l2 < 1e-6) return false;
      const cos = (v1x * v2x + v1y * v2y) / (l1 * l2);
      if (Math.abs(cos) > 0.47) return false;
    }
    return true;
  }

  function orderQuad(pts) {
    // Sort 4 points into consistent [tl, tr, br, bl] order.
    const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
    const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
    const sorted = pts.slice().sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    // Find top-left (minimum x + y) and rotate array so it starts at tl.
    let best = 0, bestSum = Infinity;
    for (let i = 0; i < 4; i++) {
      const s = sorted[i].x + sorted[i].y;
      if (s < bestSum) { bestSum = s; best = i; }
    }
    const rot = [0, 1, 2, 3].map(i => sorted[(best + i) & 3]);
    return { tl: rot[0], tr: rot[1], br: rot[2], bl: rot[3] };
  }

  function convexHull(points) {
    if (points.length <= 3) return points.slice();
    const pts = points.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  // Fit line ax + by + c = 0 (a^2 + b^2 = 1) to a set of 2D points using total least squares (PCA).
  function fitLine(pts) {
    if (pts.length < 2) return null;
    let mx = 0, my = 0;
    for (const p of pts) { mx += p.x; my += p.y; }
    mx /= pts.length; my /= pts.length;
    let sxx = 0, sxy = 0, syy = 0;
    for (const p of pts) {
      const dx = p.x - mx, dy = p.y - my;
      sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
    }
    // Normal vector is eigenvector of smallest eigenvalue of covariance matrix.
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const a = -Math.sin(theta);
    const b = Math.cos(theta);
    const c = -(a * mx + b * my);
    return { a, b, c };
  }

  function intersectLines(l1, l2) {
    if (!l1 || !l2) return null;
    const det = l1.a * l2.b - l2.a * l1.b;
    if (Math.abs(det) < 1e-6) return null;
    return {
      x: (l1.b * l2.c - l2.b * l1.c) / det,
      y: (l2.a * l1.c - l1.a * l2.c) / det
    };
  }

  function distPointToSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  function fitQuadFromMask(mask, w, h) {
    const boundary = [];
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        if (!mask[i]) continue;
        if (!mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]) {
          boundary.push({ x: x / w, y: y / h });
        }
      }
    }
    if (boundary.length < 24) return null;

    const hull = convexHull(boundary);
    if (hull.length < 4) return null;

    // Simplify hull to at most 48 vertices if dense, then find maximum-area inscribed quadrilateral.
    let verts = hull;
    if (verts.length > 48) {
      const step = verts.length / 48;
      verts = [];
      for (let i = 0; i < 48; i++) verts.push(hull[Math.floor(i * step)]);
    }
    const m = verts.length;
    const triArea = (a, b, c) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * 0.5;

    let bestArea = 0;
    let best4 = null;
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        // Best k in (i, j) and best l in (j, m)
        let bestK = -1, maxA1 = 0;
        for (let k = i + 1; k < j; k++) {
          const a1 = triArea(verts[i], verts[k], verts[j]);
          if (a1 > maxA1) { maxA1 = a1; bestK = k; }
        }
        if (bestK < 0) continue;
        let bestL = -1, maxA2 = 0;
        for (let l = j + 1; l < m; l++) {
          const a2 = triArea(verts[j], verts[l], verts[i]);
          if (a2 > maxA2) { maxA2 = a2; bestL = l; }
        }
        if (bestL < 0) continue;
        const area = maxA1 + maxA2;
        if (area > bestArea) {
          bestArea = area;
          best4 = [verts[i], verts[bestK], verts[j], verts[bestL]];
        }
      }
    }
    if (!best4 || bestArea < 0.12) return null;

    const rough = orderQuad(best4);
    const corners = [rough.tl, rough.tr, rough.br, rough.bl];

    // Refine each of the 4 sides by fitting a straight line to nearby boundary pixels (ignoring rounded corners/fingers).
    const sideBuckets = [[], [], [], []];
    for (const p of boundary) {
      let bestSide = 0, bestD = Infinity;
      for (let s = 0; s < 4; s++) {
        const d = distPointToSegment(p, corners[s], corners[(s + 1) & 3]);
        if (d < bestD) { bestD = d; bestSide = s; }
      }
      if (bestD < 0.045) sideBuckets[bestSide].push(p);
    }

    const lines = sideBuckets.map((pts, s) =>
      pts.length >= 6 ? fitLine(pts) : fitLine([corners[s], corners[(s + 1) & 3]])
    );
    const refined = [
      intersectLines(lines[3], lines[0]),
      intersectLines(lines[0], lines[1]),
      intersectLines(lines[1], lines[2]),
      intersectLines(lines[2], lines[3])
    ];
    if (refined.every(p => p && p.x >= -0.05 && p.x <= 1.05 && p.y >= -0.05 && p.y <= 1.05)) {
      const clamped = refined.map(p => ({ x: clamp(p.x, 0.01, 0.99), y: clamp(p.y, 0.01, 0.99) }));
      const q = orderQuad(clamped);
      if (isPlausibleDocumentQuad(q)) return q;
    }
    return isPlausibleDocumentQuad(rough) ? rough : null;
  }

  // Document corner detector leveraging center-prior paper color consistency:
  // 1) Downscale RGB & morphologically close to erase dark ink/text inside the page.
  // 2) Sample the paper's true RGB tone from the central region (ignoring dark text/photos).
  // 3) Flood-fill connected paper region from center + fill internal holes (e.g. embedded photos).
  // 4) Fit 4 straight lines to the paper mask's outer boundary & intersect for crisp corners.
  // 5) Fallback to RGB color-gradient extreme detection if desk color matches paper identically.
  function detectDocumentCorners(srcWidth, srcHeight, rgba) {
    if (!srcWidth || !srcHeight || !rgba || rgba.length < srcWidth * srcHeight * 4) {
      return defaultQuad();
    }
    const maxDim = 220;
    const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
    const w = Math.max(24, Math.round(srcWidth * scale));
    const h = Math.max(24, Math.round(srcHeight * scale));
    const n = w * h;

    let rBuf = new Uint8Array(n);
    let gBuf = new Uint8Array(n);
    let bBuf = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(srcHeight - 1, Math.floor((y + 0.5) / scale));
      const rowOff = sy * srcWidth;
      for (let x = 0; x < w; x++) {
        const sx = Math.min(srcWidth - 1, Math.floor((x + 0.5) / scale));
        const idx = (rowOff + sx) * 4;
        const o = y * w + x;
        rBuf[o] = rgba[idx];
        gBuf[o] = rgba[idx + 1];
        bBuf[o] = rgba[idx + 2];
      }
    }

    // 3x3 morphological dilate / erode on a single channel to erase printed text while keeping page edges crisp.
    const morph3x3 = (src, isMax) => {
      const out = new Uint8Array(n);
      out.set(src);
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const i = row + x;
          let v = src[i];
          const nb = [
            src[i - w - 1], src[i - w], src[i - w + 1],
            src[i - 1], src[i + 1],
            src[i + w - 1], src[i + w], src[i + w + 1]
          ];
          if (isMax) {
            for (let k = 0; k < 8; k++) if (nb[k] > v) v = nb[k];
          } else {
            for (let k = 0; k < 8; k++) if (nb[k] < v) v = nb[k];
          }
          out[i] = v;
        }
      }
      return out;
    };
    const closeChannel = ch => morph3x3(morph3x3(morph3x3(morph3x3(ch, true), true), false), false);
    const cr = closeChannel(rBuf);
    const cg = closeChannel(gBuf);
    const cb = closeChannel(bBuf);

    // Sample central region (middle 50% x 50%) and pick the 65th–90th luminance percentile as true paper tone.
    const centerSamples = [];
    const x0 = Math.floor(w * 0.25), x1 = Math.ceil(w * 0.75);
    const y0 = Math.floor(h * 0.25), y1 = Math.ceil(h * 0.75);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * w + x;
        const l = 0.299 * cr[i] + 0.587 * cg[i] + 0.114 * cb[i];
        centerSamples.push({ i, l });
      }
    }
    centerSamples.sort((a, b) => a.l - b.l);
    const loIdx = Math.floor(centerSamples.length * 0.60);
    const hiIdx = Math.max(loIdx + 1, Math.floor(centerSamples.length * 0.90));
    let pr = 0, pg = 0, pb = 0;
    for (let k = loIdx; k < hiIdx; k++) {
      const i = centerSamples[k].i;
      pr += cr[i]; pg += cg[i]; pb += cb[i];
    }
    const pCount = hiIdx - loIdx;
    pr /= pCount; pg /= pCount; pb /= pCount;
    const pLum = 0.299 * pr + 0.587 * pg + 0.114 * pb;

    // Color distance helper: strict on hue/chroma shifts (desk vs paper), gentler on luminance shading.
    const paperDist = i => {
      const r = cr[i], g = cg[i], b = cb[i];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const dLum = Math.abs(lum - pLum);
      const dRG = Math.abs((r - g) - (pr - pg));
      const dGB = Math.abs((g - b) - (pg - pb));
      const dRB = Math.abs((r - b) - (pr - pb));
      const dChroma = (dRG + dGB + dRB) / 3;
      return dLum * 0.72 + dChroma * 1.65;
    };

    // Measure distance of outer frame border pixels from paper tone to set an adaptive threshold.
    const borderDists = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x < 3 || x >= w - 3 || y < 3 || y >= h - 3) {
          borderDists.push(paperDist(y * w + x));
        }
      }
    }
    borderDists.sort((a, b) => a - b);
    const borderMed = borderDists[Math.floor(borderDists.length * 0.5)] || 45;

    // Try paper-color region growing if there is meaningful color/luminance separation from the border.
    if (borderMed > 14) {
      const thresh = clamp(borderMed * 0.52, 20, 56);
      const mask = new Uint8Array(n);
      const queue = new Int32Array(n);
      let head = 0, tail = 0;

      // Seed BFS from center pixels close to the sampled paper tone.
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = y * w + x;
          if (!mask[i] && paperDist(i) <= thresh * 0.8) {
            mask[i] = 1;
            queue[tail++] = i;
          }
        }
      }
      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w, cy = (cur / w) | 0;
        const nbs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1
        ];
        for (let k = 0; k < 4; k++) {
          const nb = nbs[k];
          if (nb >= 0 && !mask[nb] && paperDist(nb) <= thresh) {
            mask[nb] = 1;
            queue[tail++] = nb;
          }
        }
      }

      // Hole fill: flood-fill background from the 4 outer edges so dark photos/illustrations inside the page are filled in.
      const bg = new Uint8Array(n);
      head = 0; tail = 0;
      const pushBg = idx => { if (!mask[idx] && !bg[idx]) { bg[idx] = 1; queue[tail++] = idx; } };
      for (let x = 0; x < w; x++) { pushBg(x); pushBg((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { pushBg(y * w); pushBg(y * w + (w - 1)); }
      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w, cy = (cur / w) | 0;
        if (cx > 0) pushBg(cur - 1);
        if (cx + 1 < w) pushBg(cur + 1);
        if (cy > 0) pushBg(cur - w);
        if (cy + 1 < h) pushBg(cur + w);
      }

      let paperPixels = 0;
      for (let i = 0; i < n; i++) {
        if (!bg[i]) { mask[i] = 1; paperPixels++; }
      }
      const coverage = paperPixels / n;
      if (coverage >= 0.14 && coverage <= 0.94) {
        const fitted = fitQuadFromMask(mask, w, h);
        if (fitted) return fitted;
      }
    }

    // Fallback: RGB color-gradient edge detection (for white paper on an identical white table).
    const grad = new Float32Array(n);
    let maxGrad = 0;
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        const gCh = ch => {
          const gx = -ch[i - w - 1] + ch[i - w + 1] - 2 * ch[i - 1] + 2 * ch[i + 1] - ch[i + w - 1] + ch[i + w + 1];
          const gy = -ch[i - w - 1] - 2 * ch[i - w] - ch[i - w + 1] + ch[i + w - 1] + 2 * ch[i + w] + ch[i + w + 1];
          return Math.hypot(gx, gy);
        };
        const mag = Math.max(gCh(cr), gCh(cg), gCh(cb));
        grad[i] = mag;
        if (mag > maxGrad) maxGrad = mag;
      }
    }
    if (maxGrad < 25) return defaultQuad();

    const edgeCut = maxGrad * 0.28;
    const pts = [];
    for (let y = 3; y < h - 3; y++) {
      for (let x = 3; x < w - 3; x++) {
        if (grad[y * w + x] >= edgeCut) pts.push({ x: x / w, y: y / h });
      }
    }
    if (pts.length < 24) return defaultQuad();

    const hull = convexHull(pts);
    if (hull.length >= 4) {
      const score = fn => {
        const arr = hull.map(p => ({ p, s: fn(p.x, p.y) }));
        arr.sort((a, b) => a.s - b.s);
        return arr[0].p;
      };
      const candidate = {
        tl: { x: clamp(score((x, y) => x + y).x, 0.02, 0.98), y: clamp(score((x, y) => x + y).y, 0.02, 0.98) },
        tr: { x: clamp(score((x, y) => (1 - x) + y).x, 0.02, 0.98), y: clamp(score((x, y) => (1 - x) + y).y, 0.02, 0.98) },
        br: { x: clamp(score((x, y) => (1 - x) + (1 - y)).x, 0.02, 0.98), y: clamp(score((x, y) => (1 - x) + (1 - y)).y, 0.02, 0.98) },
        bl: { x: clamp(score((x, y) => x + (1 - y)).x, 0.02, 0.98), y: clamp(score((x, y) => x + (1 - y)).y, 0.02, 0.98) }
      };
      if (isPlausibleDocumentQuad(candidate)) return candidate;
    }
    return defaultQuad();
  }

  // Solve 8x8 linear system for homography mapping unit square [0,1]^2 -> source pixels.
  function solveHomography(dstPts) {
    // dstPts = [tl, tr, br, bl] in source pixel coordinates
    const unit = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = unit[i];
      const { x, y } = dstPts[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
      b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
      b.push(y);
    }
    // Gaussian elimination with partial pivoting
    const n = 8;
    for (let col = 0; col < n; col++) {
      let pivot = col;
      for (let row = col + 1; row < n; row++) {
        if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
      }
      [A[col], A[pivot]] = [A[pivot], A[col]];
      [b[col], b[pivot]] = [b[pivot], b[col]];
      const diag = A[col][col] || 1e-12;
      for (let j = col; j < n; j++) A[col][j] /= diag;
      b[col] /= diag;
      for (let row = 0; row < n; row++) {
        if (row === col) continue;
        const f = A[row][col];
        for (let j = col; j < n; j++) A[row][j] -= f * A[col][j];
        b[row] -= f * b[col];
      }
    }
    return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
  }

  function quadBezierArcLength(p0, ctrl, p2) {
    let len = 0;
    let px = p0.x, py = p0.y;
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const x = mt * mt * p0.x + 2 * mt * t * ctrl.x + t * t * p2.x;
      const y = mt * mt * p0.y + 2 * mt * t * ctrl.y + t * t * p2.y;
      len += Math.hypot(x - px, y - py);
      px = x; py = y;
    }
    return len;
  }

  function estimateOutputSize(srcWidth, srcHeight, quad, curveMidpoints, maxLongEdge = 2000) {
    const px = p => ({ x: p.x * srcWidth, y: p.y * srcHeight });
    const tl = px(quad.tl), tr = px(quad.tr), br = px(quad.br), bl = px(quad.bl);
    let topLen, botLen, leftLen, rightLen;
    if (curveMidpoints) {
      const mT = px(curveMidpoints.top), mR = px(curveMidpoints.right);
      const mB = px(curveMidpoints.bottom), mL = px(curveMidpoints.left);
      const cT = { x: 2 * mT.x - 0.5 * (tl.x + tr.x), y: 2 * mT.y - 0.5 * (tl.y + tr.y) };
      const cR = { x: 2 * mR.x - 0.5 * (tr.x + br.x), y: 2 * mR.y - 0.5 * (tr.y + br.y) };
      const cB = { x: 2 * mB.x - 0.5 * (bl.x + br.x), y: 2 * mB.y - 0.5 * (bl.y + br.y) };
      const cL = { x: 2 * mL.x - 0.5 * (tl.x + bl.x), y: 2 * mL.y - 0.5 * (tl.y + bl.y) };
      topLen = quadBezierArcLength(tl, cT, tr);
      botLen = quadBezierArcLength(bl, cB, br);
      leftLen = quadBezierArcLength(tl, cL, bl);
      rightLen = quadBezierArcLength(tr, cR, br);
    } else {
      topLen = Math.hypot(tr.x - tl.x, tr.y - tl.y);
      botLen = Math.hypot(br.x - bl.x, br.y - bl.y);
      leftLen = Math.hypot(bl.x - tl.x, bl.y - tl.y);
      rightLen = Math.hypot(br.x - tr.x, br.y - tr.y);
    }
    let outW = Math.max(64, Math.round(Math.max(topLen, botLen)));
    let outH = Math.max(64, Math.round(Math.max(leftLen, rightLen)));
    const longEdge = Math.max(outW, outH);
    if (longEdge > maxLongEdge) {
      const s = maxLongEdge / longEdge;
      outW = Math.max(64, Math.round(outW * s));
      outH = Math.max(64, Math.round(outH * s));
    }
    return { width: outW, height: outH };
  }

  // Warp source RGBA buffer into a flattened output RGBA buffer.
  // Uses exact 3x3 homography for flat quads, and 4-edge quadratic Bézier Coons patch for curved pages.
  function warpDocumentPixels(srcRgba, srcW, srcH, quad, curveMidpoints, outW, outH) {
    const dst = new Uint8ClampedArray(outW * outH * 4);
    const px = p => ({ x: p.x * (srcW - 1), y: p.y * (srcH - 1) });
    const tl = px(quad.tl), tr = px(quad.tr), br = px(quad.br), bl = px(quad.bl);
    const invW = outW > 1 ? 1 / (outW - 1) : 0;
    const invH = outH > 1 ? 1 / (outH - 1) : 0;

    if (!curveMidpoints) {
      const H = solveHomography([tl, tr, br, bl]);
      for (let y = 0; y < outH; y++) {
        const v = y * invH;
        const rowOff = y * outW * 4;
        for (let x = 0; x < outW; x++) {
          const u = x * invW;
          const denom = H[6] * u + H[7] * v + H[8];
          const sx = (H[0] * u + H[1] * v + H[2]) / denom;
          const sy = (H[3] * u + H[4] * v + H[5]) / denom;
          sampleBilinear(srcRgba, srcW, srcH, sx, sy, dst, rowOff + x * 4);
        }
      }
      return dst;
    }

    // 4-edge curved Coons patch: convert handle midpoints (t=0.5) to quadratic Bézier control points.
    const mT = px(curveMidpoints.top), mR = px(curveMidpoints.right);
    const mB = px(curveMidpoints.bottom), mL = px(curveMidpoints.left);
    const cT = { x: 2 * mT.x - 0.5 * (tl.x + tr.x), y: 2 * mT.y - 0.5 * (tl.y + tr.y) };
    const cR = { x: 2 * mR.x - 0.5 * (tr.x + br.x), y: 2 * mR.y - 0.5 * (tr.y + br.y) };
    const cB = { x: 2 * mB.x - 0.5 * (bl.x + br.x), y: 2 * mB.y - 0.5 * (bl.y + br.y) };
    const cL = { x: 2 * mL.x - 0.5 * (tl.x + bl.x), y: 2 * mL.y - 0.5 * (tl.y + bl.y) };

    // Precompute top & bottom curves along u to avoid redundant work in inner loop.
    const topX = new Float32Array(outW), topY = new Float32Array(outW);
    const botX = new Float32Array(outW), botY = new Float32Array(outW);
    for (let x = 0; x < outW; x++) {
      const u = x * invW, mu = 1 - u;
      const w0 = mu * mu, w1 = 2 * mu * u, w2 = u * u;
      topX[x] = w0 * tl.x + w1 * cT.x + w2 * tr.x;
      topY[x] = w0 * tl.y + w1 * cT.y + w2 * tr.y;
      botX[x] = w0 * bl.x + w1 * cB.x + w2 * br.x;
      botY[x] = w0 * bl.y + w1 * cB.y + w2 * br.y;
    }

    for (let y = 0; y < outH; y++) {
      const v = y * invH, mv = 1 - v;
      const v0 = mv * mv, v1 = 2 * mv * v, v2 = v * v;
      const lx = v0 * tl.x + v1 * cL.x + v2 * bl.x;
      const ly = v0 * tl.y + v1 * cL.y + v2 * bl.y;
      const rx = v0 * tr.x + v1 * cR.x + v2 * br.x;
      const ry = v0 * tr.y + v1 * cR.y + v2 * br.y;
      const rowOff = y * outW * 4;

      for (let x = 0; x < outW; x++) {
        const u = x * invW, mu = 1 - u;
        const blinX = mu * mv * tl.x + u * mv * tr.x + mu * v * bl.x + u * v * br.x;
        const blinY = mu * mv * tl.y + u * mv * tr.y + mu * v * bl.y + u * v * br.y;
        const sx = mv * topX[x] + v * botX[x] + mu * lx + u * rx - blinX;
        const sy = mv * topY[x] + v * botY[x] + mu * ly + u * ry - blinY;
        sampleBilinear(srcRgba, srcW, srcH, sx, sy, dst, rowOff + x * 4);
      }
    }
    return dst;
  }

  function sampleBilinear(src, w, h, sx, sy, dst, outIdx) {
    const cx = clamp(sx, 0, w - 1);
    const cy = clamp(sy, 0, h - 1);
    const x0 = cx | 0, y0 = cy | 0;
    const x1 = x0 + 1 < w ? x0 + 1 : x0;
    const y1 = y0 + 1 < h ? y0 + 1 : y0;
    const fx = cx - x0, fy = cy - y0;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    const i00 = (y0 * w + x0) * 4;
    const i10 = (y0 * w + x1) * 4;
    const i01 = (y1 * w + x0) * 4;
    const i11 = (y1 * w + x1) * 4;
    dst[outIdx] = clampByte(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
    dst[outIdx + 1] = clampByte(src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11);
    dst[outIdx + 2] = clampByte(src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11);
    dst[outIdx + 3] = 255;
  }

  // Fast local paper illumination estimator: downscale + morphological bright-envelope + separable blur.
  // Removes hand/phone shadows while preserving crisp text and colored stamps.
  function estimateBackground(rgba, w, h) {
    const scale = Math.min(1, 96 / Math.max(w, h));
    const bw = Math.max(8, Math.round(w * scale));
    const bh = Math.max(8, Math.round(h * scale));
    const bgR = new Float32Array(bw * bh);
    const bgG = new Float32Array(bw * bh);
    const bgB = new Float32Array(bw * bh);

    // For each coarse cell, take the upper-quartile (80th percentile proxy: max of 5 samples) to ignore dark ink.
    for (let y = 0; y < bh; y++) {
      const yStart = Math.floor((y * h) / bh);
      const yEnd = Math.max(yStart + 1, Math.floor(((y + 1) * h) / bh));
      for (let x = 0; x < bw; x++) {
        const xStart = Math.floor((x * w) / bw);
        const xEnd = Math.max(xStart + 1, Math.floor(((x + 1) * w) / bw));
        let bestL = -1, br = 220, bg = 220, bb = 220;
        const stepY = Math.max(1, Math.floor((yEnd - yStart) / 3));
        const stepX = Math.max(1, Math.floor((xEnd - xStart) / 3));
        for (let sy = yStart; sy < yEnd; sy += stepY) {
          for (let sx = xStart; sx < xEnd; sx += stepX) {
            const idx = (sy * w + sx) * 4;
            const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2];
            const l = 0.299 * r + 0.587 * g + 0.114 * b;
            if (l > bestL) { bestL = l; br = r; bg = g; bb = b; }
          }
        }
        const i = y * bw + x;
        bgR[i] = br; bgG[i] = bg; bgB[i] = bb;
      }
    }

    // Two passes of separable box blur (radius 3) for smooth illumination surface.
    const blur = (buf) => {
      const tmp = new Float32Array(bw * bh);
      const rad = 3;
      for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < bh; y++) {
          for (let x = 0; x < bw; x++) {
            let sum = 0, cnt = 0;
            for (let k = -rad; k <= rad; k++) {
              const xx = clamp(x + k, 0, bw - 1);
              sum += buf[y * bw + xx]; cnt++;
            }
            tmp[y * bw + x] = sum / cnt;
          }
        }
        for (let y = 0; y < bh; y++) {
          for (let x = 0; x < bw; x++) {
            let sum = 0, cnt = 0;
            for (let k = -rad; k <= rad; k++) {
              const yy = clamp(y + k, 0, bh - 1);
              sum += tmp[yy * bw + x]; cnt++;
            }
            buf[y * bw + x] = sum / cnt;
          }
        }
      }
    };
    blur(bgR); blur(bgG); blur(bgB);
    return { bw, bh, bgR, bgG, bgB };
  }

  function sampleBg(buf, bw, bh, u, v) {
    const fx = clamp(u * (bw - 1), 0, bw - 1);
    const fy = clamp(v * (bh - 1), 0, bh - 1);
    const x0 = fx | 0, y0 = fy | 0;
    const x1 = x0 + 1 < bw ? x0 + 1 : x0;
    const y1 = y0 + 1 < bh ? y0 + 1 : y0;
    const tx = fx - x0, ty = fy - y0;
    const a = buf[y0 * bw + x0] * (1 - tx) + buf[y0 * bw + x1] * tx;
    const b = buf[y1 * bw + x0] * (1 - tx) + buf[y1 * bw + x1] * tx;
    return a * (1 - ty) + b * ty;
  }

  // Apply one of 3 document modes ('original' | 'clear' | 'bw') + brightness (-50..+50).
  function applyDocumentFilter(srcRgba, w, h, mode, brightness = 0, cachedBg = null) {
    const out = new Uint8ClampedArray(srcRgba.length);
    const bShift = clamp(Number(brightness) || 0, -50, 50);

    if (mode === 'original') {
      if (bShift === 0) {
        out.set(srcRgba);
        return out;
      }
      const gamma = Math.pow(2, -bShift / 65);
      const offset = bShift * 0.7;
      const lut = new Uint8ClampedArray(256);
      for (let i = 0; i < 256; i++) {
        lut[i] = clampByte(Math.pow(i / 255, gamma) * 255 + offset);
      }
      for (let i = 0; i < srcRgba.length; i += 4) {
        out[i] = lut[srcRgba[i]];
        out[i + 1] = lut[srcRgba[i + 1]];
        out[i + 2] = lut[srcRgba[i + 2]];
        out[i + 3] = 255;
      }
      return out;
    }

    const bg = cachedBg || estimateBackground(srcRgba, w, h);
    const invW = w > 1 ? 1 / (w - 1) : 0;
    const invH = h > 1 ? 1 / (h - 1) : 0;

    if (mode === 'clear') {
      // Normalize by local paper illumination, whiten paper background, crisp ink, keep color stamps.
      const whiteClip = clamp(0.92 - bShift * 0.0028, 0.72, 1.04);
      const blackFloor = clamp(0.10 - bShift * 0.0014, 0.0, 0.24);
      const span = Math.max(0.25, whiteClip - blackFloor);
      for (let y = 0; y < h; y++) {
        const v = y * invH;
        for (let x = 0; x < w; x++) {
          const u = x * invW;
          const idx = (y * w + x) * 4;
          const rBg = Math.max(40, sampleBg(bg.bgR, bg.bw, bg.bh, u, v));
          const gBg = Math.max(40, sampleBg(bg.bgG, bg.bw, bg.bh, u, v));
          const bBg = Math.max(40, sampleBg(bg.bgB, bg.bw, bg.bh, u, v));
          const nr = srcRgba[idx] / rBg;
          const ng = srcRgba[idx + 1] / gBg;
          const nb = srcRgba[idx + 2] / bBg;
          const cr = clamp((nr - blackFloor) / span, 0, 1);
          const cg = clamp((ng - blackFloor) / span, 0, 1);
          const cb = clamp((nb - blackFloor) / span, 0, 1);
          // Gentle contrast S-curve on shadows to make fine text pop without harsh clipping.
          out[idx] = clampByte(Math.pow(cr, 1.12) * 255);
          out[idx + 1] = clampByte(Math.pow(cg, 1.12) * 255);
          out[idx + 2] = clampByte(Math.pow(cb, 1.12) * 255);
          out[idx + 3] = 255;
        }
      }
      return out;
    }

    // 'bw': Crisp soft-threshold monochrome for printing/messaging.
    const cutoff = clamp(0.76 - bShift * 0.0038, 0.50, 0.94);
    const low = Math.max(0.08, cutoff - 0.28);
    const range = Math.max(0.12, cutoff - low);
    for (let y = 0; y < h; y++) {
      const v = y * invH;
      for (let x = 0; x < w; x++) {
        const u = x * invW;
        const idx = (y * w + x) * 4;
        const rBg = Math.max(40, sampleBg(bg.bgR, bg.bw, bg.bh, u, v));
        const gBg = Math.max(40, sampleBg(bg.bgG, bg.bw, bg.bh, u, v));
        const bBg = Math.max(40, sampleBg(bg.bgB, bg.bw, bg.bh, u, v));
        const lum = 0.299 * (srcRgba[idx] / rBg) +
                    0.587 * (srcRgba[idx + 1] / gBg) +
                    0.114 * (srcRgba[idx + 2] / bBg);
        const t = clamp((lum - low) / range, 0, 1);
        // Smoothstep for clean anti-aliased text strokes.
        const s = t * t * (3 - 2 * t);
        const val = clampByte(14 + s * 241);
        out[idx] = val;
        out[idx + 1] = val;
        out[idx + 2] = val;
        out[idx + 3] = 255;
      }
    }
    return out;
  }

  // Insert a minimal, valid EXIF APP1 segment into a JPEG byte array with fixed search keyword.
  function injectDocCamExif(jpegBytes, opts = {}) {
    if (!(jpegBytes instanceof Uint8Array) || jpegBytes.length < 4 ||
        jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
      return jpegBytes;
    }
    const enc = str => {
      const arr = new Uint8Array(str.length + 1);
      for (let i = 0; i < str.length; i++) arr[i] = str.charCodeAt(i) & 0x7f;
      return arr;
    };
    const now = opts.date instanceof Date ? opts.date : new Date();
    const pad = n => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}:${pad(now.getMonth() + 1)}:${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const descBytes = enc(opts.description || 'DocCam');
    const softBytes = enc(opts.software || 'DocCam by TaiOne');
    const dtBytes = enc(dateStr);

    // Big-endian TIFF header ("MM" 0x002A, IFD0 at offset 8) + 3 ASCII entries + next-IFD 0.
    const numEntries = 3;
    const ifdStart = 8;
    const ifdSize = 2 + numEntries * 12 + 4;
    const valStart = ifdStart + ifdSize;
    const totalTiff = valStart + descBytes.length + softBytes.length + dtBytes.length;

    const app1PayloadLen = 6 + totalTiff; // "Exif\0\0" + TIFF
    const segLen = 2 + app1PayloadLen;
    const seg = new Uint8Array(2 + segLen);
    const dv = new DataView(seg.buffer);

    seg[0] = 0xff; seg[1] = 0xe1; // APP1
    dv.setUint16(2, segLen, false);
    // "Exif\0\0"
    seg[4] = 0x45; seg[5] = 0x78; seg[6] = 0x69; seg[7] = 0x66; seg[8] = 0x00; seg[9] = 0x00;

    const tiff = 10;
    seg[tiff] = 0x4d; seg[tiff + 1] = 0x4d; // 'MM' big-endian
    dv.setUint16(tiff + 2, 0x002a, false);
    dv.setUint32(tiff + 4, ifdStart, false);
    dv.setUint16(tiff + ifdStart, numEntries, false);

    let entryPos = tiff + ifdStart + 2;
    let dataOffset = valStart;
    const writeAsciiEntry = (tag, bytes) => {
      dv.setUint16(entryPos, tag, false);
      dv.setUint16(entryPos + 2, 2, false); // ASCII
      dv.setUint32(entryPos + 4, bytes.length, false);
      if (bytes.length <= 4) {
        for (let i = 0; i < bytes.length; i++) seg[entryPos + 8 + i] = bytes[i];
      } else {
        dv.setUint32(entryPos + 8, dataOffset, false);
        seg.set(bytes, tiff + dataOffset);
        dataOffset += bytes.length;
      }
      entryPos += 12;
    };

    writeAsciiEntry(0x010e, descBytes); // ImageDescription
    writeAsciiEntry(0x0131, softBytes); // Software
    writeAsciiEntry(0x0132, dtBytes);   // DateTime
    dv.setUint32(entryPos, 0, false);   // Next IFD = 0

    // Combine SOI + new APP1 + remainder of original JPEG.
    const out = new Uint8Array(2 + seg.length + (jpegBytes.length - 2));
    out[0] = 0xff; out[1] = 0xd8;
    out.set(seg, 2);
    out.set(jpegBytes.subarray(2), 2 + seg.length);
    return out;
  }

  function formatDocFilename(date = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    return `doc-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.jpg`;
  }

  return {
    defaultQuad,
    defaultCurveMidpoints,
    quadArea,
    isConvexQuad,
    isPlausibleDocumentQuad,
    orderQuad,
    detectDocumentCorners,
    estimateOutputSize,
    warpDocumentPixels,
    estimateBackground,
    applyDocumentFilter,
    injectDocCamExif,
    formatDocFilename
  };
})();

if (typeof module === 'object') module.exports = DocImaging;
