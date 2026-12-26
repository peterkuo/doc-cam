'use strict';

const el = id => document.getElementById(id);
const settingsKey = 'doc-cam.settings';
const langKey = 'doc-cam.language';
const modeKey = 'doc-cam.filterMode';
const SHARE_URL_FALLBACK = 'https://peterkuo.github.io/doc-cam/';
const SCHEMA_VERSION = 1;
const language = el('language');
const dialog = document.querySelector('dialog');
const appEl = el('app');

// R037: Recognize listing entry parameter and strip it cleanly.
if (location.protocol !== 'file:') {
  const cleanUrl = new URL(location.href);
  if (cleanUrl.searchParams.has('from')) {
    cleanUrl.searchParams.delete('from');
    history.replaceState(history.state, '', cleanUrl);
  }
}

function readSettings() {
  const defaults = { schemaVersion: SCHEMA_VERSION, language: null, filterMode: 'clear' };
  let parsed = null;
  try {
    const raw = localStorage.getItem(settingsKey);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && typeof data === 'object' && data.schemaVersion === SCHEMA_VERSION) {
        parsed = data;
      }
    }
  } catch {}
  if (parsed) {
    const mode = parsed.filterMode === 'original' || parsed.filterMode === 'clear' || parsed.filterMode === 'bw'
      ? parsed.filterMode : 'clear';
    return {
      schemaVersion: SCHEMA_VERSION,
      language: matchLanguage(parsed.language) || null,
      filterMode: mode
    };
  }
  // Safe fallback migration from legacy single-value keys
  let legacyLang = null;
  let legacyMode = 'clear';
  try { legacyLang = matchLanguage(localStorage.getItem(langKey)) || null; } catch {}
  try {
    const savedMode = localStorage.getItem(modeKey);
    if (savedMode === 'original' || savedMode === 'clear' || savedMode === 'bw') legacyMode = savedMode;
  } catch {}
  return { ...defaults, language: legacyLang, filterMode: legacyMode };
}

function writeSettings() {
  const payload = JSON.stringify({
    schemaVersion: SCHEMA_VERSION,
    language: choice || null,
    filterMode: currentFilter
  });
  try { localStorage.setItem(settingsKey, payload); } catch {}
  try {
    if (choice) localStorage.setItem(langKey, choice);
    else localStorage.removeItem(langKey);
  } catch {}
  try { localStorage.setItem(modeKey, currentFilter); } catch {}
}

function resetTransientState() {
  const banner = el('errorBanner');
  if (banner) banner.hidden = true;
  if (dialog && dialog.open) dialog.close();
  endHandleDrag();
  cancelAiQuadAnimation();
  resetReviewZoom();
  lastRetakeBackup = null;
  srcCanvas = null;
  warpedBaseRgba = null;
  warpedBgCache = null;
  currentBrightness = 0;
  if (el('brightness')) el('brightness').value = '0';
  if (el('brightnessReset')) el('brightnessReset').textContent = '0';
  setStage('camera');
}

function resetAllSettings() {
  try { localStorage.removeItem(settingsKey); } catch {}
  try { localStorage.removeItem(langKey); } catch {}
  try { localStorage.removeItem(modeKey); } catch {}
  choice = null;
  currentFilter = 'clear';
  translate();
  syncModeButtons();
  resetTransientState();
}

function showErrorEscape() {
  const banner = el('errorBanner');
  if (banner) banner.hidden = false;
}
window.addEventListener('error', event => {
  if (event && typeof event.message === 'string' && /ResizeObserver loop/i.test(event.message)) return;
  showErrorEscape();
});
window.addEventListener('unhandledrejection', event => {
  const reason = event && event.reason;
  if (reason && reason.name === 'AbortError') return;
  showErrorEscape();
});
if (el('errorResetBtn')) el('errorResetBtn').onclick = resetAllSettings;
if (el('errorReloadBtn')) el('errorReloadBtn').onclick = resetTransientState;

const storedSettings = readSettings();
let choice = matchLanguage(new URLSearchParams(location.search).get('lang')) || storedSettings.language;
el('version').textContent = RELEASE;
language.add(new Option('', 'auto'));
for (const [code, text] of Object.entries(messages)) language.add(new Option(text.name, code));

let currentStage = 'camera'; // 'camera' | 'crop' | 'review'
let currentFilter = storedSettings.filterMode;

let currentBrightness = 0; // Always resets to 0 on every new capture/import.
let stream = null;
let videoTrack = null;
let torchOn = false;
let deferredInstallPrompt = null;

// Captured source image (canvas) and geometry state
let srcCanvas = null;
let quad = DocImaging.defaultQuad();
let curveMode = false;
let curveCustomized = false;
let curveMids = DocImaging.defaultCurveMidpoints(quad);
let activeHandle = null; // { type: 'corner'|'curve', key: string }
let cropRect = { x: 0, y: 0, w: 1, h: 1 };
let userInteractedCrop = false;
let cropEnteredAt = 0;
let aiQuadAnimRaf = 0;
let lastRetakeBackup = null;

// Warped base pixels (before filter/brightness) for instant filter switching
let warpedWidth = 0;
let warpedHeight = 0;
let warpedBaseRgba = null;
let warpedBgCache = null;
let reviewZoomed = false;

function cloneQuad(q) {
  return {
    tl: { x: q.tl.x, y: q.tl.y },
    tr: { x: q.tr.x, y: q.tr.y },
    br: { x: q.br.x, y: q.br.y },
    bl: { x: q.bl.x, y: q.bl.y }
  };
}

function cloneCurveMids(m) {
  return {
    top: { x: m.top.x, y: m.top.y },
    right: { x: m.right.x, y: m.right.y },
    bottom: { x: m.bottom.x, y: m.bottom.y },
    left: { x: m.left.x, y: m.left.y }
  };
}

function cancelAiQuadAnimation() {
  if (aiQuadAnimRaf) {
    cancelAnimationFrame(aiQuadAnimRaf);
    aiQuadAnimRaf = 0;
  }
}

function resetReviewZoom() {
  reviewZoomed = false;
  const rc = el('reviewCanvas');
  if (rc) {
    rc.classList.remove('zoomed');
    rc.style.transformOrigin = '50% 50%';
  }
}

function currentLang() {
  return choice || detectLanguage(navigator.languages, navigator.language);
}

function translate() {
  const code = currentLang();
  const t = messages[code] || messages.en;
  document.documentElement.lang = code;
  document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
  document.title = t.appTitle;
  const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleMeta) appleMeta.setAttribute('content', t.appTitle);

  language.options[0].textContent = t.auto;
  language.value = choice || 'auto';
  for (const id of ['language', 'help', 'close']) {
    if (el(id)) el(id).setAttribute('aria-label', t[id]);
  }
  if (el('pickFileBtn')) el('pickFileBtn').setAttribute('aria-label', t.choosePhoto);
  if (el('shutterBtn')) el('shutterBtn').setAttribute('aria-label', t.takePhoto);
  if (el('torchBtn')) el('torchBtn').setAttribute('aria-label', t.flashlight);
  if (el('brightnessReset')) el('brightnessReset').setAttribute('title', t.resetBrightness);

  for (const node of document.querySelectorAll('[data-text]')) {
    const val = t[node.dataset.text];
    if (val !== undefined) node.textContent = val;
  }

  // R035 Siri & Gemini localized dynamic phrases
  const siriName = t.shortcutName || t.appTitle;
  const phrase = t.useShortcut.replace('{name}', siriName);
  if (el('siriIntro')) el('siriIntro').textContent = t.siriIntro.replace('{phrase}', phrase);
  if (el('siriStep1Body')) el('siriStep1Body').textContent = t.siriStep1Body;
  if (el('siriStep2Body')) el('siriStep2Body').textContent = t.siriStep2Body.replace('{name}', siriName);
  if (el('siriStep3Body')) el('siriStep3Body').textContent = t.siriStep3Body.replace('{phrase}', phrase);
  if (el('geminiHint')) el('geminiHint').textContent = t.useGemini.replace('{name}', t.appTitle);
}

language.onchange = () => {
  choice = matchLanguage(language.value);
  writeSettings();
  if (location.protocol !== 'file:') {
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
  translate();
};
window.addEventListener('languagechange', () => { if (!choice) translate(); });
el('help').onclick = () => dialog.showModal();
dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
});
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target;
  const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' || target.isContentEditable);
  if (isTyping) return;
  if (event.key === '?' && !dialog.open) {
    event.preventDefault();
    dialog.showModal();
  } else if (event.key === 'Escape' && !dialog.open) {
    if (activeHandle) {
      endHandleDrag();
    } else if (currentStage === 'review' && reviewZoomed) {
      resetReviewZoom();
    }
  } else if (!dialog.open && currentStage === 'camera' && (event.key === 'Enter' || event.key === ' ')) {
    if (target && target.tagName === 'BUTTON') return;
    if (!el('shutterBtn').disabled) {
      event.preventDefault();
      captureFromVideo();
    }
  } else if (!dialog.open && currentStage === 'crop' && event.key === 'Enter') {
    if (target && target.tagName === 'BUTTON') return;
    event.preventDefault();
    el('confirmCrop').click();
  } else if (!dialog.open && currentStage === 'crop' && (event.key === 'r' || event.key === 'R')) {
    event.preventDefault();
    el('rotateCrop').click();
  } else if (!dialog.open && currentStage === 'review' && event.key === 'Enter') {
    if (target && target.tagName === 'BUTTON') return;
    if (!el('saveBtn').disabled) {
      event.preventDefault();
      el('saveBtn').click();
    }
  }
});

// Desktop Ctrl+V / Cmd+V clipboard image paste support
document.addEventListener('paste', event => {
  if (dialog.open) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        event.preventDefault();
        loadImageFile(file);
        return;
      }
    }
  }
});
translate();

// Unified non-shifting Toast (1.8s auto fade-out; supports top-layer popover and optional Undo action)
let toastTimer = 0;
let toastHideTimer = 0;
let activeToastNode = null;
function closeToastNode(node) {
  node.classList.remove('show', 'toast-interactive');
  try { if (node.matches(':popover-open')) node.hidePopover(); } catch {}
  node.hidden = true;
}
function hideToast() {
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  if (activeToastNode) {
    activeToastNode.classList.remove('show');
    const node = activeToastNode;
    activeToastNode = null;
    toastHideTimer = setTimeout(() => closeToastNode(node), 200);
  }
}
function showToast(text, { sticky = false, inDialog = false, actionLabel = '', onAction = null, duration = 1800 } = {}) {
  const target = el(inDialog && dialog.open ? 'dialogToast' : 'appToast');
  if (!target) return;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  if (activeToastNode && activeToastNode !== target) {
    closeToastNode(activeToastNode);
  }
  activeToastNode = target;
  target.textContent = '';
  target.classList.toggle('toast-interactive', Boolean(actionLabel && onAction));
  if (actionLabel && onAction) {
    const labelSpan = document.createElement('span');
    labelSpan.textContent = text;
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'toast-action';
    actionBtn.textContent = actionLabel;
    actionBtn.onclick = () => {
      hideToast();
      onAction();
    };
    target.append(labelSpan, actionBtn);
  } else {
    target.textContent = text;
  }
  target.hidden = false;
  try {
    if (target.hasAttribute('popover') && !target.matches(':popover-open')) {
      target.showPopover();
    }
  } catch {}
  requestAnimationFrame(() => target.classList.add('show'));
  if (!sticky) {
    toastTimer = setTimeout(() => {
      target.classList.remove('show');
      toastHideTimer = setTimeout(() => {
        if (activeToastNode === target) activeToastNode = null;
        closeToastNode(target);
      }, 200);
    }, duration);
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

function getShareUrl() {
  if (location.protocol === 'file:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return SHARE_URL_FALLBACK;
  }
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

// R053 Share button (inside top of Help dialog to preserve minimalist viewfinder)
if (el('shareBtn')) {
  el('shareBtn').onclick = async () => {
    const t = messages[currentLang()] || messages.en;
    const shareUrl = getShareUrl();
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: t.appTitle, url: shareUrl });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const ok = await copyText(shareUrl);
    showToast(ok ? t.shareCopied : shareUrl, { inDialog: true });
  };
}

// Android install prompt support
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  const btn = el('installApp');
  if (btn) btn.hidden = false;
});
if (el('installApp')) {
  el('installApp').onclick = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch {}
    deferredInstallPrompt = null;
    el('installApp').hidden = true;
  };
}

// Copy Siri target URL helper
if (el('copySiriUrl')) {
  el('copySiriUrl').onclick = async () => {
    const urlText = el('siriTargetUrl').textContent;
    const t = messages[currentLang()] || messages.en;
    const ok = await copyText(urlText);
    if (ok) {
      showToast(t.copied, { inDialog: true });
    } else {
      const range = document.createRange();
      range.selectNodeContents(el('siriTargetUrl'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  };
}

// Stage navigation
function setStage(stage) {
  currentStage = stage;
  appEl.dataset.stage = stage;
  document.querySelector('.stage-camera').hidden = stage !== 'camera';
  document.querySelector('.stage-crop').hidden = stage !== 'crop';
  document.querySelector('.stage-review').hidden = stage !== 'review';

  if (stage === 'camera') {
    resetReviewZoom();
    startCamera();
  } else {
    stopCamera();
  }
  if (stage === 'crop') {
    resetReviewZoom();
    requestAnimationFrame(() => drawCropCanvas());
  }
}

// ---------------- Stage 1: Camera ----------------
async function startCamera() {
  const video = el('viewfinder');
  const fallback = el('cameraFallback');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    fallback.hidden = false;
    el('shutterBtn').disabled = true;
    return;
  }
  if (stream) {
    fallback.hidden = true;
    el('shutterBtn').disabled = false;
    return;
  }
  try {
    const nextStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 2560 },
        height: { ideal: 1920 }
      },
      audio: false
    });
    if (currentStage !== 'camera') {
      for (const track of nextStream.getTracks()) track.stop();
      return;
    }
    stream = nextStream;
    video.srcObject = stream;
    await video.play();
    fallback.hidden = true;
    el('shutterBtn').disabled = false;
    videoTrack = stream.getVideoTracks()[0] || null;
    updateTorchSupport();
  } catch {
    fallback.hidden = false;
    el('shutterBtn').disabled = true;
    updateTorchSupport();
  }
}

function stopCamera() {
  torchOn = false;
  if (stream) {
    for (const track of stream.getTracks()) track.stop();
    stream = null;
    videoTrack = null;
  }
  const video = el('viewfinder');
  if (video) video.srcObject = null;
  updateTorchSupport();
}

function updateTorchSupport() {
  const btn = el('torchBtn');
  const spacer = el('torchSpacer');
  let supported = false;
  try {
    const caps = videoTrack?.getCapabilities?.();
    supported = Boolean(caps && caps.torch);
  } catch {}
  btn.hidden = !supported;
  spacer.hidden = supported;
  btn.setAttribute('aria-pressed', String(torchOn));
}

el('torchBtn').onclick = async () => {
  if (!videoTrack) return;
  torchOn = !torchOn;
  try {
    await videoTrack.applyConstraints({ advanced: [{ torch: torchOn }] });
  } catch {
    torchOn = false;
  }
  el('torchBtn').setAttribute('aria-pressed', String(torchOn));
};

el('retryCameraBtn').onclick = () => startCamera();

function openFilePicker() {
  const input = el('fileInput');
  input.value = '';
  input.click();
}
el('pickFileBtn').onclick = openFilePicker;
el('fallbackPickBtn').onclick = openFilePicker;

el('fileInput').onchange = () => {
  const file = el('fileInput').files?.[0];
  if (file) loadImageFile(file);
};

// Desktop drag-and-drop image support
const dropZone = el('dropZone');
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (file && file.type.startsWith('image/')) loadImageFile(file);
});

function captureFromVideo() {
  const video = el('viewfinder');
  if (!video || !video.videoWidth || !video.videoHeight) return;
  const flash = el('shutterFlash');
  flash.classList.add('flash');
  requestAnimationFrame(() => flash.classList.remove('flash'));

  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0);
  acceptSourceCanvas(canvas);
}
el('shutterBtn').onclick = captureFromVideo;

function loadImageFile(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    const maxSide = 2600;
    let w = img.naturalWidth, h = img.naturalHeight;
    if (Math.max(w, h) > maxSide) {
      const s = maxSide / Math.max(w, h);
      w = Math.round(w * s);
      h = Math.round(h * s);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    acceptSourceCanvas(canvas);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    showToast((messages[currentLang()] || messages.en).imageLoadFailed);
  };
  img.setAttribute('src', url);
}

function animateQuadTo(targetQuad, tokenCanvas) {
  cancelAiQuadAnimation();
  const startQuad = cloneQuad(quad);
  const startTime = performance.now();
  const duration = 180;
  const step = now => {
    if (srcCanvas !== tokenCanvas || currentStage !== 'crop' || activeHandle || userInteractedCrop) {
      aiQuadAnimRaf = 0;
      return;
    }
    const p = Math.min(1, (now - startTime) / duration);
    const e = 1 - Math.pow(1 - p, 3);
    const lerp = (a, b) => ({ x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e });
    quad = {
      tl: lerp(startQuad.tl, targetQuad.tl),
      tr: lerp(startQuad.tr, targetQuad.tr),
      br: lerp(startQuad.br, targetQuad.br),
      bl: lerp(startQuad.bl, targetQuad.bl)
    };
    curveMids = DocImaging.defaultCurveMidpoints(quad);
    drawCropCanvas();
    if (p < 1) {
      aiQuadAnimRaf = requestAnimationFrame(step);
    } else {
      aiQuadAnimRaf = 0;
    }
  };
  aiQuadAnimRaf = requestAnimationFrame(step);
}

async function acceptSourceCanvas(canvas) {
  cancelAiQuadAnimation();
  lastRetakeBackup = null;
  hideToast();
  srcCanvas = canvas;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);

  // Instant pure-JS fallback quad first so Stage 2 appears with zero lag.
  quad = DocImaging.detectDocumentCorners(srcCanvas.width, srcCanvas.height, imgData.data);
  curveMode = false;
  curveCustomized = false;
  userInteractedCrop = false;
  cropEnteredAt = performance.now();
  curveMids = DocImaging.defaultCurveMidpoints(quad);
  el('curveToggle').setAttribute('aria-pressed', 'false');

  // Reset brightness to 0 on every new capture/import (anti-overexposure guard).
  currentBrightness = 0;
  el('brightness').value = '0';
  el('brightnessReset').textContent = '0';

  setStage('crop');

  // Refine with on-device DocAligner AI model only if user hasn't interacted and within a non-startling window.
  if (typeof DocAIDetector !== 'undefined') {
    const tokenCanvas = canvas;
    const aiQuad = await DocAIDetector.detect(tokenCanvas);
    const elapsed = performance.now() - cropEnteredAt;
    if (aiQuad && srcCanvas === tokenCanvas && currentStage === 'crop' && !activeHandle && !userInteractedCrop && elapsed <= 1200) {
      animateQuadTo(aiQuad, tokenCanvas);
    }
  }
}

// ---------------- Stage 2: 4-Corner & 4-Edge Curve Crop ----------------
const cropCanvas = el('cropCanvas');
const loupeCanvas = el('loupeCanvas');

function normToCanvas(p) {
  return {
    x: cropRect.x + p.x * cropRect.w,
    y: cropRect.y + p.y * cropRect.h
  };
}

function canvasToNorm(cx, cy) {
  return {
    x: Math.max(0, Math.min(1, (cx - cropRect.x) / cropRect.w)),
    y: Math.max(0, Math.min(1, (cy - cropRect.y) / cropRect.h))
  };
}

function bezierCtrlFromMid(p0, mid, p2) {
  return {
    x: 2 * mid.x - 0.5 * (p0.x + p2.x),
    y: 2 * mid.y - 0.5 * (p0.y + p2.y)
  };
}

function drawCropCanvas() {
  if (!srcCanvas) return;
  const stage = el('cropStage');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.max(1, Math.floor(stage.clientWidth));
  const ch = Math.max(1, Math.floor(stage.clientHeight));
  if (cropCanvas.width !== Math.floor(cw * dpr) || cropCanvas.height !== Math.floor(ch * dpr)) {
    cropCanvas.width = Math.floor(cw * dpr);
    cropCanvas.height = Math.floor(ch * dpr);
  }
  const ctx = cropCanvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cw, ch);

  const pad = 16;
  const availW = Math.max(20, cw - pad * 2);
  const availH = Math.max(20, ch - pad * 2);
  const scale = Math.min(availW / srcCanvas.width, availH / srcCanvas.height);
  const dw = srcCanvas.width * scale;
  const dh = srcCanvas.height * scale;
  const dx = (cw - dw) / 2;
  const dy = (ch - dh) / 2;
  cropRect = { x: dx, y: dy, w: dw, h: dh };

  ctx.drawImage(srcCanvas, dx, dy, dw, dh);

  const tl = normToCanvas(quad.tl);
  const tr = normToCanvas(quad.tr);
  const br = normToCanvas(quad.br);
  const bl = normToCanvas(quad.bl);

  const traceOutline = (begin = true) => {
    if (begin) ctx.beginPath();
    ctx.moveTo(tl.x, tl.y);
    if (curveMode) {
      const cT = bezierCtrlFromMid(tl, normToCanvas(curveMids.top), tr);
      const cR = bezierCtrlFromMid(tr, normToCanvas(curveMids.right), br);
      const cB = bezierCtrlFromMid(br, normToCanvas(curveMids.bottom), bl);
      const cL = bezierCtrlFromMid(bl, normToCanvas(curveMids.left), tl);
      ctx.quadraticCurveTo(cT.x, cT.y, tr.x, tr.y);
      ctx.quadraticCurveTo(cR.x, cR.y, br.x, br.y);
      ctx.quadraticCurveTo(cB.x, cB.y, bl.x, bl.y);
      ctx.quadraticCurveTo(cL.x, cL.y, tl.x, tl.y);
    } else {
      ctx.lineTo(tr.x, tr.y);
      ctx.lineTo(br.x, br.y);
      ctx.lineTo(bl.x, bl.y);
      ctx.closePath();
    }
  };

  // Dim outside area softly using even-odd fill.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, cw, ch);
  traceOutline(false);
  ctx.fillStyle = 'rgba(18, 17, 15, 0.45)';
  ctx.fill('evenodd');
  ctx.restore();

  // Crisp paper boundary
  traceOutline(true);
  ctx.strokeStyle = '#f5f3ee';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 4 corner circular handles
  for (const key of ['tl', 'tr', 'br', 'bl']) {
    const p = normToCanvas(quad[key]);
    const active = activeHandle?.type === 'corner' && activeHandle.key === key;
    ctx.beginPath();
    ctx.arc(p.x, p.y, active ? 11 : 9, 0, Math.PI * 2);
    ctx.fillStyle = '#eae6dc';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#1f1e1c';
    ctx.stroke();
  }

  // Optional 4-edge diamond midpoint handles
  if (curveMode) {
    for (const key of ['top', 'right', 'bottom', 'left']) {
      const p = normToCanvas(curveMids[key]);
      const r = activeHandle?.type === 'curve' && activeHandle.key === key ? 9 : 7.5;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x + r, p.y);
      ctx.lineTo(p.x, p.y + r);
      ctx.lineTo(p.x - r, p.y);
      ctx.closePath();
      ctx.fillStyle = '#eae6dc';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#1f1e1c';
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawLoupe(normPt, canvasPt) {
  if (!srcCanvas) return;
  loupeCanvas.hidden = false;
  const stage = el('cropStage');
  const size = 120;
  let left = canvasPt.x - size / 2;
  let top = canvasPt.y - size - 28;
  if (top < 8) top = canvasPt.y + 34;
  left = Math.max(8, Math.min(stage.clientWidth - size - 8, left));
  top = Math.max(8, Math.min(stage.clientHeight - size - 8, top));
  loupeCanvas.style.left = left + 'px';
  loupeCanvas.style.top = top + 'px';

  const lctx = loupeCanvas.getContext('2d');
  const lw = loupeCanvas.width, lh = loupeCanvas.height;
  lctx.clearRect(0, 0, lw, lh);
  lctx.fillStyle = '#141311';
  lctx.fillRect(0, 0, lw, lh);

  const srcX = normPt.x * srcCanvas.width;
  const srcY = normPt.y * srcCanvas.height;
  const patchSize = Math.max(48, Math.min(srcCanvas.width, srcCanvas.height) * 0.14);
  lctx.drawImage(
    srcCanvas,
    srcX - patchSize / 2, srcY - patchSize / 2, patchSize, patchSize,
    0, 0, lw, lh
  );
  // Dual-tone high-contrast crosshair (dark outer stroke + paper-white inner stroke) so it stays crisp on white paper.
  const drawCrosshairPath = () => {
    lctx.beginPath();
    lctx.moveTo(lw / 2 - 14, lh / 2); lctx.lineTo(lw / 2 + 14, lh / 2);
    lctx.moveTo(lw / 2, lh / 2 - 14); lctx.lineTo(lw / 2, lh / 2 + 14);
  };
  lctx.lineCap = 'round';
  lctx.strokeStyle = 'rgba(20, 19, 17, 0.78)';
  lctx.lineWidth = 3.5;
  drawCrosshairPath();
  lctx.stroke();
  lctx.strokeStyle = '#f5f3ee';
  lctx.lineWidth = 1.5;
  drawCrosshairPath();
  lctx.stroke();
}

function findNearestHandle(cx, cy) {
  let best = null;
  let bestDist = 42;
  for (const key of ['tl', 'tr', 'br', 'bl']) {
    const p = normToCanvas(quad[key]);
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d < bestDist) { bestDist = d; best = { type: 'corner', key }; }
  }
  if (curveMode) {
    for (const key of ['top', 'right', 'bottom', 'left']) {
      const p = normToCanvas(curveMids[key]);
      const d = Math.hypot(p.x - cx, p.y - cy);
      if (d < bestDist) { bestDist = d; best = { type: 'curve', key }; }
    }
  }
  return best;
}

function moveCornerWithCurves(key, nextNorm) {
  const prev = quad[key];
  const dx = nextNorm.x - prev.x;
  const dy = nextNorm.y - prev.y;
  quad[key] = nextNorm;
  // Gently shift adjacent edge midpoints by half the corner delta so curves stay natural.
  const adj = {
    tl: ['top', 'left'],
    tr: ['top', 'right'],
    br: ['bottom', 'right'],
    bl: ['bottom', 'left']
  }[key];
  for (const edge of adj) {
    curveMids[edge] = {
      x: Math.max(0, Math.min(1, curveMids[edge].x + dx * 0.5)),
      y: Math.max(0, Math.min(1, curveMids[edge].y + dy * 0.5))
    };
  }
}

cropCanvas.addEventListener('pointerdown', e => {
  userInteractedCrop = true;
  cancelAiQuadAnimation();
  const rect = cropCanvas.getBoundingClientRect();
  const cx = e.clientX - rect.left;
  const cy = e.clientY - rect.top;
  const hit = findNearestHandle(cx, cy);
  if (!hit) return;
  activeHandle = hit;
  cropCanvas.setPointerCapture(e.pointerId);
  const pt = hit.type === 'corner' ? quad[hit.key] : curveMids[hit.key];
  drawCropCanvas();
  drawLoupe(pt, normToCanvas(pt));
});

cropCanvas.addEventListener('pointermove', e => {
  if (!activeHandle) return;
  const rect = cropCanvas.getBoundingClientRect();
  const cx = e.clientX - rect.left;
  const cy = e.clientY - rect.top;
  const next = canvasToNorm(cx, cy);
  if (activeHandle.type === 'corner') {
    const backup = { ...quad[activeHandle.key] };
    const midBackup = cloneCurveMids(curveMids);
    moveCornerWithCurves(activeHandle.key, next);
    if (!DocImaging.isConvexQuad(quad) || DocImaging.quadArea(quad) < 0.02) {
      quad[activeHandle.key] = backup;
      curveMids = midBackup;
    }
  } else {
    curveCustomized = true;
    curveMids[activeHandle.key] = next;
  }
  const pt = activeHandle.type === 'corner' ? quad[activeHandle.key] : curveMids[activeHandle.key];
  drawCropCanvas();
  drawLoupe(pt, normToCanvas(pt));
});

function endHandleDrag() {
  if (!activeHandle) return;
  activeHandle = null;
  loupeCanvas.hidden = true;
  drawCropCanvas();
}
cropCanvas.addEventListener('pointerup', endHandleDrag);
cropCanvas.addEventListener('pointercancel', endHandleDrag);

el('curveToggle').onclick = () => {
  userInteractedCrop = true;
  cancelAiQuadAnimation();
  curveMode = !curveMode;
  if (curveMode && !curveCustomized) {
    curveMids = DocImaging.defaultCurveMidpoints(quad);
  }
  el('curveToggle').setAttribute('aria-pressed', String(curveMode));
  drawCropCanvas();
};

el('rotateCrop').onclick = () => {
  if (!srcCanvas) return;
  userInteractedCrop = true;
  cancelAiQuadAnimation();
  const rotated = document.createElement('canvas');
  rotated.width = srcCanvas.height;
  rotated.height = srcCanvas.width;
  const rctx = rotated.getContext('2d', { willReadFrequently: true });
  rctx.translate(rotated.width, 0);
  rctx.rotate(Math.PI / 2);
  rctx.drawImage(srcCanvas, 0, 0);
  srcCanvas = rotated;

  // Rotate normalized points 90° clockwise: (x, y) -> (1 - y, x)
  const rotPt = p => ({ x: 1 - p.y, y: p.x });
  quad = {
    tl: rotPt(quad.bl),
    tr: rotPt(quad.tl),
    br: rotPt(quad.tr),
    bl: rotPt(quad.br)
  };
  curveMids = {
    top: rotPt(curveMids.left),
    right: rotPt(curveMids.top),
    bottom: rotPt(curveMids.right),
    left: rotPt(curveMids.bottom)
  };
  drawCropCanvas();
};

function retakeWithUndo() {
  cancelAiQuadAnimation();
  const t = messages[currentLang()] || messages.en;
  if (srcCanvas) {
    lastRetakeBackup = {
      stage: currentStage,
      srcCanvas,
      quad: cloneQuad(quad),
      curveMode,
      curveCustomized,
      curveMids: cloneCurveMids(curveMids),
      currentBrightness,
      warpedWidth,
      warpedHeight,
      warpedBaseRgba,
      warpedBgCache
    };
  }
  srcCanvas = null;
  warpedBaseRgba = null;
  warpedBgCache = null;
  setStage('camera');
  if (lastRetakeBackup) {
    showToast(t.discardedNotice || 'Capture discarded', {
      duration: 3500,
      actionLabel: t.undo || 'Undo',
      onAction: () => {
        if (!lastRetakeBackup) return;
        const b = lastRetakeBackup;
        lastRetakeBackup = null;
        srcCanvas = b.srcCanvas;
        quad = b.quad;
        curveMode = b.curveMode;
        curveCustomized = b.curveCustomized;
        curveMids = b.curveMids;
        userInteractedCrop = true;
        currentBrightness = b.currentBrightness;
        warpedWidth = b.warpedWidth;
        warpedHeight = b.warpedHeight;
        warpedBaseRgba = b.warpedBaseRgba;
        warpedBgCache = b.warpedBgCache;
        el('curveToggle').setAttribute('aria-pressed', String(curveMode));
        el('brightness').value = String(currentBrightness);
        el('brightnessReset').textContent = (currentBrightness > 0 ? '+' : '') + currentBrightness;
        syncModeButtons();
        setStage(b.stage);
        if (b.stage === 'review' && warpedBaseRgba) renderReview();
      }
    });
  }
}

el('retakeFromCrop').onclick = retakeWithUndo;

el('confirmCrop').onclick = () => {
  if (!srcCanvas) return;
  userInteractedCrop = true;
  cancelAiQuadAnimation();
  const t = messages[currentLang()] || messages.en;
  syncModeButtons();
  setStage('review');
  const saveBtn = el('saveBtn');
  saveBtn.disabled = true;
  showToast(t.flattening || '…', { sticky: true });

  // Paint Stage 3 first so #reviewCanvas is visible and laid out on iOS Safari before drawing.
  requestAnimationFrame(() => {
    setTimeout(() => {
      try {
        const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
        const srcData = sctx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
        const size = DocImaging.estimateOutputSize(
          srcCanvas.width, srcCanvas.height, quad, curveMode ? curveMids : null, 2200
        );
        warpedWidth = size.width;
        warpedHeight = size.height;
        warpedBaseRgba = DocImaging.warpDocumentPixels(
          srcData.data, srcCanvas.width, srcCanvas.height,
          quad, curveMode ? curveMids : null,
          warpedWidth, warpedHeight
        );
        warpedBgCache = DocImaging.estimateBackground(warpedBaseRgba, warpedWidth, warpedHeight);
        renderReview();
        hideToast();
      } catch {
        showToast(t.saveFailed);
      } finally {
        saveBtn.disabled = false;
      }
    }, 16);
  });
};

// ---------------- Stage 3: Enhance & Save ----------------
const reviewCanvas = el('reviewCanvas');
let filterRaf = 0;

function syncModeButtons() {
  for (const btn of document.querySelectorAll('.mode-btn')) {
    btn.setAttribute('aria-checked', String(btn.dataset.mode === currentFilter));
  }
}

function renderReview() {
  if (!warpedBaseRgba) return;
  if (reviewCanvas.width !== warpedWidth || reviewCanvas.height !== warpedHeight) {
    reviewCanvas.width = warpedWidth;
    reviewCanvas.height = warpedHeight;
  }
  const filtered = DocImaging.applyDocumentFilter(
    warpedBaseRgba, warpedWidth, warpedHeight,
    currentFilter, currentBrightness, warpedBgCache
  );
  const rctx = reviewCanvas.getContext('2d');
  rctx.putImageData(new ImageData(filtered, warpedWidth, warpedHeight), 0, 0);
}

for (const btn of document.querySelectorAll('.mode-btn')) {
  btn.onclick = () => {
    currentFilter = btn.dataset.mode;
    writeSettings();
    syncModeButtons();
    renderReview();
  };
}

el('brightness').oninput = () => {
  currentBrightness = Number(el('brightness').value) || 0;
  el('brightnessReset').textContent = (currentBrightness > 0 ? '+' : '') + currentBrightness;
  if (!filterRaf) {
    filterRaf = requestAnimationFrame(() => {
      filterRaf = 0;
      renderReview();
    });
  }
};

el('brightnessReset').onclick = () => {
  currentBrightness = 0;
  el('brightness').value = '0';
  el('brightnessReset').textContent = '0';
  renderReview();
};

// Stage 3 double-click / double-tap 1:1 inspection zoom
let lastReviewTapAt = 0;
function toggleReviewZoom(clientX, clientY) {
  if (!warpedBaseRgba) return;
  if (reviewZoomed) {
    resetReviewZoom();
    return;
  }
  const rect = reviewCanvas.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    const ox = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const oy = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    reviewCanvas.style.transformOrigin = `${ox.toFixed(1)}% ${oy.toFixed(1)}%`;
  }
  reviewZoomed = true;
  reviewCanvas.classList.add('zoomed');
}
reviewCanvas.addEventListener('dblclick', e => toggleReviewZoom(e.clientX, e.clientY));
reviewCanvas.addEventListener('touchend', e => {
  if (e.changedTouches.length !== 1) return;
  const now = performance.now();
  if (now - lastReviewTapAt < 320) {
    lastReviewTapAt = 0;
    const touch = e.changedTouches[0];
    toggleReviewZoom(touch.clientX, touch.clientY);
  } else {
    lastReviewTapAt = now;
  }
}, { passive: true });

el('backToCrop').onclick = () => setStage('crop');

el('retakeFromReview').onclick = retakeWithUndo;

async function buildTaggedJpegBlob() {
  const rawBlob = await new Promise(resolve => reviewCanvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!rawBlob) throw Error('JPEG encode failed');
  const buf = new Uint8Array(await rawBlob.arrayBuffer());
  const tagged = DocImaging.injectDocCamExif(buf, {
    description: 'DocCam',
    software: 'DocCam by TaiOne'
  });
  return new Blob([tagged], { type: 'image/jpeg' });
}

el('saveBtn').onclick = async () => {
  if (!warpedBaseRgba) return;
  const btn = el('saveBtn');
  btn.disabled = true;
  const t = messages[currentLang()] || messages.en;
  try {
    const blob = await buildTaggedJpegBlob();
    const filename = DocImaging.formatDocFilename();
    const isAppleTouch = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    if (isAppleTouch && typeof File === 'function' && navigator.canShare) {
      const file = new File([blob], filename, { type: 'image/jpeg' });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          showToast(t.savedNotice.replace('{file}', filename));
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('href', url);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(t.savedNotice.replace('{file}', filename));
  } catch {
    showToast(t.saveFailed);
  } finally {
    btn.disabled = false;
  }
};

window.addEventListener('resize', () => {
  if (currentStage === 'crop') drawCropCanvas();
});

// Start in live camera stage; defer AI detector warmup until first user interaction to avoid immediate 16MB load.
syncModeButtons();
setStage('camera');
if (typeof DocAIDetector !== 'undefined') {
  let aiWarmed = false;
  const triggerWarmup = () => {
    if (aiWarmed) return;
    aiWarmed = true;
    DocAIDetector.warmup();
  };
  for (const evt of ['pointerdown', 'keydown', 'dragenter', 'paste']) {
    window.addEventListener(evt, triggerWarmup, { once: true, passive: true });
  }
}
