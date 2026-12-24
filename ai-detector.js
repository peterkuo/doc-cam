'use strict';

// Local on-device AI document corner detector powered by DocAligner (lcnet100, Apache-2.0)
// and ONNX Runtime Web (MIT). Runs 100% in the browser; photos never leave the device.
const DocAIDetector = (() => {
  const INPUT_SIZE = 256;
  const HEATMAP_SIZE = 128;
  const MODEL_URL = new URL('./models/docaligner-lcnet100.onnx', location.href).href;
  const WASM_PATH = new URL('./vendor/', location.href).href;

  let sessionPromise = null;
  let state = 'idle'; // 'idle' | 'loading' | 'ready' | 'error'

  function ensureSession() {
    if (sessionPromise) return sessionPromise;
    if (typeof ort === 'undefined' || location.protocol === 'file:') {
      state = 'error';
      return Promise.resolve(null);
    }
    state = 'loading';
    try {
      ort.env.wasm.wasmPaths = WASM_PATH;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
    } catch {}

    sessionPromise = ort.InferenceSession.create(MODEL_URL, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all'
    }).then(sess => {
      state = 'ready';
      return sess;
    }).catch(err => {
      console.warn('DocAligner AI unavailable, using pure-JS fallback:', err);
      state = 'error';
      sessionPromise = null;
      return null;
    });
    return sessionPromise;
  }

  function warmup() {
    if (location.protocol === 'file:' || typeof ort === 'undefined') return;
    ensureSession();
  }

  // Empirically verified DocAligner lcnet100 preprocessing: 256x256 BGR + ImageNet mean/std.
  const MEAN = [0.485, 0.456, 0.406];
  const STD = [0.229, 0.224, 0.225];
  function canvasToInputTensor(canvas) {
    const tmp = document.createElement('canvas');
    tmp.width = INPUT_SIZE;
    tmp.height = INPUT_SIZE;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0, INPUT_SIZE, INPUT_SIZE);
    const { data } = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);

    const plane = INPUT_SIZE * INPUT_SIZE;
    const tensor = new Float32Array(3 * plane);
    const inv255 = 1 / 255;
    for (let i = 0; i < plane; i++) {
      const idx = i * 4;
      tensor[i] = (data[idx + 2] * inv255 - MEAN[0]) / STD[0];            // B
      tensor[plane + i] = (data[idx + 1] * inv255 - MEAN[1]) / STD[1];    // G
      tensor[2 * plane + i] = (data[idx] * inv255 - MEAN[2]) / STD[2];    // R
    }
    return new ort.Tensor('float32', tensor, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  }

  // Official DocAligner postprocessing: threshold heatmap (>= 0.3), pick largest connected blob, take centroid.
  function decodeHeatmapCorners(heatmapData) {
    const S = HEATMAP_SIZE;
    const stride = S * S;
    const pts = [];
    const peaks = [];
    const visited = new Uint8Array(stride);
    const queue = new Int32Array(stride);

    for (let c = 0; c < 4; c++) {
      const off = c * stride;
      let maxVal = -Infinity;
      let maxIdx = 0;
      for (let i = 0; i < stride; i++) {
        const v = heatmapData[off + i];
        if (v > maxVal) { maxVal = v; maxIdx = i; }
      }
      peaks.push(maxVal);

      const thresh = maxVal >= 0.32 ? 0.30 : Math.max(0.12, maxVal * 0.5);
      visited.fill(0);
      let bestArea = 0;
      let bestCx = (maxIdx % S) + 0.5;
      let bestCy = ((maxIdx / S) | 0) + 0.5;

      for (let i = 0; i < stride; i++) {
        if (visited[i] || heatmapData[off + i] < thresh) continue;
        let head = 0, tail = 0;
        visited[i] = 1;
        queue[tail++] = i;
        let area = 0, wSum = 0, xSum = 0, ySum = 0;
        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % S, cy = (cur / S) | 0;
          const w = heatmapData[off + cur];
          area++;
          wSum += w;
          xSum += (cx + 0.5) * w;
          ySum += (cy + 0.5) * w;

          if (cx > 0 && !visited[cur - 1] && heatmapData[off + cur - 1] >= thresh) {
            visited[cur - 1] = 1; queue[tail++] = cur - 1;
          }
          if (cx + 1 < S && !visited[cur + 1] && heatmapData[off + cur + 1] >= thresh) {
            visited[cur + 1] = 1; queue[tail++] = cur + 1;
          }
          if (cy > 0 && !visited[cur - S] && heatmapData[off + cur - S] >= thresh) {
            visited[cur - S] = 1; queue[tail++] = cur - S;
          }
          if (cy + 1 < S && !visited[cur + S] && heatmapData[off + cur + S] >= thresh) {
            visited[cur + S] = 1; queue[tail++] = cur + S;
          }
        }
        if (area > bestArea && wSum > 0) {
          bestArea = area;
          bestCx = xSum / wSum;
          bestCy = ySum / wSum;
        }
      }

      pts.push({
        x: Math.max(0.005, Math.min(0.995, bestCx / S)),
        y: Math.max(0.005, Math.min(0.995, bestCy / S)),
        conf: maxVal
      });
    }
    return { pts, peaks };
  }

  // If 3 corners are strong and 1 corner is weaker or distorts the rectangular shape,
  // pull the weak corner toward its parallelogram prediction (adj1 + adj2 - opp).
  function regularizeWeakCorner(pts) {
    const ordered = DocImaging.orderQuad(pts);
    const arr = [ordered.tl, ordered.tr, ordered.br, ordered.bl];
    const confs = arr.map(p => (typeof p.conf === 'number' ? p.conf : 1));
    let weakIdx = 0;
    for (let i = 1; i < 4; i++) {
      if (confs[i] < confs[weakIdx]) weakIdx = i;
    }
    const othersMin = Math.min(...confs.filter((_, i) => i !== weakIdx));
    const adj1 = arr[(weakIdx + 3) & 3];
    const adj2 = arr[(weakIdx + 1) & 3];
    const opp = arr[(weakIdx + 2) & 3];
    const pred = {
      x: Math.max(0.01, Math.min(0.99, adj1.x + adj2.x - opp.x)),
      y: Math.max(0.01, Math.min(0.99, adj1.y + adj2.y - opp.y))
    };

    const rawQuad = { tl: arr[0], tr: arr[1], br: arr[2], bl: arr[3] };
    const weakIsLow = confs[weakIdx] < 0.55 && othersMin >= 0.65;
    const rawInvalid = !DocImaging.isPlausibleDocumentQuad(rawQuad);

    if (weakIsLow || rawInvalid) {
      const alpha = rawInvalid ? 0.85 : 0.65;
      arr[weakIdx] = {
        x: arr[weakIdx].x * (1 - alpha) + pred.x * alpha,
        y: arr[weakIdx].y * (1 - alpha) + pred.y * alpha
      };
    }
    return {
      tl: { x: arr[0].x, y: arr[0].y },
      tr: { x: arr[1].x, y: arr[1].y },
      br: { x: arr[2].x, y: arr[2].y },
      bl: { x: arr[3].x, y: arr[3].y }
    };
  }

  async function detect(canvas) {
    const sess = await ensureSession();
    if (!sess) return null;
    try {
      const input = canvasToInputTensor(canvas);
      const inputName = sess.inputNames[0] || 'img';
      const outputName = sess.outputNames[0] || 'heatmap';
      const outMap = await sess.run({ [inputName]: input });
      const heatmap = outMap[outputName];
      if (!heatmap || !heatmap.data) return null;

      const { pts, peaks } = decodeHeatmapCorners(heatmap.data);
      const strongCount = peaks.filter(v => v >= 0.30).length;
      if (strongCount < 3 || Math.min(...peaks) < 0.14) return null;

      const quad = regularizeWeakCorner(pts);
      if (!DocImaging.isPlausibleDocumentQuad(quad)) return null;
      return quad;
    } catch (err) {
      console.warn('DocAligner inference error:', err);
      return null;
    }
  }

  return { warmup, detect, getState: () => state };
})();
