/**
 * app.js
 * 格子引きツール WebアプリのUI制御・画像/PDF読込・プレビュー操作・書き出し処理。
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'koushi-grid-web:settings:v1';
  const THEME_STORAGE_KEY = 'koushi-grid-web:theme:v1';
  const PDFJS_CDN_BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174';
  const HEIC_SCRIPT_URL = 'https://cdn.jsdelivr.net/npm/heic-to@1/dist/iife/heic-to.js';
  const SAMPLE_CAPTION = '星の降る街［380 cm × 720 cm］';
  let heicLoaderPromise = null;

  const DEFAULT_SETTINGS = {
    mode: 'count',        // 'count' | 'step'
    countAxis: 'cols',    // 'cols' | 'rows'
    count: '20',
    sizeAxis: 'width',    // 'width' | 'height'
    step: '20',
    totalSize: '540',
    color: '#ff0000',
    text: '',
    lineWidth: '',
    textSize: '',
    dpi: '',
  };

  // アプリ状態
  const state = {
    sourceType: null,     // 'image' | 'pdf' | 'sample'
    fileName: '',
    fileStem: '',
    fileFormat: '',
    imageSource: null,    // HTMLCanvasElement | ImageBitmap | HTMLImageElement
    imageWidth: 0,
    imageHeight: 0,

    // PDF 関連
    pdfDoc: null,
    pdfId: 0,
    pdfNumPages: 0,
    pdfPage: 1,
    pdfRenderedKey: '',

    // プレビュー・ズーム
    zoomMode: 'fit',      // 'fit' | 'manual'
    zoomScale: 1,
    needsRecenter: true,
    isPanning: false,
    panStartX: 0,
    panStartY: 0,
    panStartScrollLeft: 0,
    panStartScrollTop: 0,

    // RGBパレット状態
    paletteOpen: false,
    paletteHsv: { h: 0, s: 1, v: 1 },

    // 出力ファイル名を手動編集したか
    outputNameEdited: false,

    // 最新の描画メタデータ
    lastMeta: null,
    compareSourceKey: '',
    compareRenderedKey: '',
    isComparing: false,
    renderTimer: null,
    renderSeq: 0,
  };

  // DOM 要素参照
  const el = {
    fileInput: document.getElementById('file-input'),
    btnTopbarSample: document.getElementById('btn-topbar-sample'),
    stageFileGroup: document.getElementById('stage-file-group'),
    stageFileChip: document.getElementById('stage-file-chip'),
    fileName: document.getElementById('file-name'),
    fileMeta: document.getElementById('file-meta'),
    btnFileChange: document.getElementById('btn-file-change'),
    btnFileClear: document.getElementById('btn-file-clear'),

    topbar: document.getElementById('topbar'),
    btnTheme: document.getElementById('btn-theme'),
    emptyDropzone: document.getElementById('empty-dropzone'),

    pdfDpiRow: document.getElementById('pdf-dpi-row'),
    pdfDpi: document.getElementById('pdf-dpi'),

    modeBtns: Array.from(document.querySelectorAll('[data-mode]')),
    modeCountFields: document.getElementById('mode-count-fields'),
    modeStepFields: document.getElementById('mode-step-fields'),

    inputCols: document.getElementById('input-cols'),
    inputRows: document.getElementById('input-rows'),
    autoCountHint: document.getElementById('auto-count-hint'),

    inputStep: document.getElementById('input-step'),
    inputWidth: document.getElementById('input-width'),
    inputHeight: document.getElementById('input-height'),

    paletteBar: document.getElementById('palette-bar'),
    btnPaletteToggle: document.getElementById('btn-palette-toggle'),
    paletteBarLabel: document.querySelector('.palette-bar-label'),
    colorPreviewDot: document.getElementById('color-preview-dot'),
    colorCodeInput: document.getElementById('color-code-input'),
    rgbPalette: document.getElementById('rgb-palette'),
    paletteSv: document.getElementById('palette-sv'),
    paletteSvThumb: document.getElementById('palette-sv-thumb'),
    paletteHue: document.getElementById('palette-hue'),
    paletteHueThumb: document.getElementById('palette-hue-thumb'),
    rgbRRange: document.getElementById('rgb-r-range'),
    rgbRNum: document.getElementById('rgb-r-num'),
    rgbGRange: document.getElementById('rgb-g-range'),
    rgbGNum: document.getElementById('rgb-g-num'),
    rgbBRange: document.getElementById('rgb-b-range'),
    rgbBNum: document.getElementById('rgb-b-num'),
    swatchBtns: Array.from(document.querySelectorAll('.swatch-btn')),

    btnInsertSampleText: document.getElementById('btn-insert-sample-text'),
    inputText: document.getElementById('input-text'),
    inspectorScroll: document.querySelector('.inspector-scroll'),
    inputLineWidth: document.getElementById('input-line-width'),
    inputTextSize: document.getElementById('input-text-size'),
    inputOutputName: document.getElementById('input-output-name'),
    btnDetailToggle: document.getElementById('btn-detail-toggle'),
    detailBody: document.getElementById('detail-body'),

    errorNotice: document.getElementById('error-notice'),
    warningNotice: document.getElementById('warning-notice'),

    btnDownload: document.getElementById('btn-download'),
    btnCopy: document.getElementById('btn-copy'),

    stageViewport: document.getElementById('stage-viewport'),
    emptyState: document.getElementById('empty-state'),
    loadingOverlay: document.getElementById('loading-overlay'),
    loadingLabel: document.getElementById('loading-label'),
    canvasStage: document.getElementById('canvas-stage'),
    canvasScrollInner: document.getElementById('canvas-scroll-inner'),
    previewCanvas: document.getElementById('preview-canvas'),
    compareCanvas: document.getElementById('compare-canvas'),

    btnCompare: document.getElementById('btn-compare'),
    btnKbDone: document.getElementById('btn-kb-done'),
    stagePdfNav: document.getElementById('topbar-pdf-nav'),
    stagePdfPrev: document.getElementById('stage-pdf-prev'),
    stagePdfLabel: document.getElementById('stage-pdf-label'),
    stagePdfNext: document.getElementById('stage-pdf-next'),

    zoomToolbar: document.getElementById('zoom-toolbar'),
    zoomFit: document.getElementById('zoom-fit'),

    toast: document.getElementById('toast'),
  };

  let settings = loadSettings();
  let toastTimer = null;

  const mobileViewport = {
    restHeight: 0,
    lastWidth: 0,
    kbOpen: false,
    lastVvHeight: 0,
    blurTimer: null,
    focusTimers: [],
  };

  const scrollLock = {
    active: false,
    left: 0,
    top: 0,
    releaseTimer: null,
    maxTimer: null,
    rafId: 0,
  };

  /* ========================================================================
     テーマ（ライト／ダークモード）
     ======================================================================== */

  function getCurrentTheme() {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
    return 'dark';
  }

  function applyTheme(theme, persist) {
    const normalized = theme === 'dark' ? 'dark' : 'light';
    const root = document.documentElement;
    root.classList.add('no-theme-transition');
    root.setAttribute('data-theme', normalized);
    // 1フレーム内でトランジションずれを防ぎ、即時一括切替する
    void root.offsetWidth;
    root.classList.remove('no-theme-transition');
    if (el.btnTheme) {
      const nextLabel = normalized === 'dark' ? 'ライトモードに切替' : 'ダークモードに切替';
      el.btnTheme.title = nextLabel;
      el.btnTheme.setAttribute('aria-label', nextLabel);
    }
    if (persist) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, normalized);
      } catch (_) {}
    }
  }

  /* ========================================================================
     設定の読み書き
     ======================================================================== */

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw);
      const merged = { ...DEFAULT_SETTINGS, ...parsed, text: '', lineWidth: '', textSize: '', dpi: '' };
      if (typeof merged.color === 'string' && merged.color.trim().toLowerCase() === 'red') {
        merged.color = '#ff0000';
      }
      return merged;
    } catch (_) {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try {
      const toSave = { ...settings, text: '', lineWidth: '', textSize: '', dpi: '' };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (_) {
      // プライベートブラウザ等で書き込めなくても無視
    }
  }

  function formatPreciseInput(num) {
    if (!Number.isFinite(num) || num <= 0) return '';
    return String(Math.round(num * 10000) / 10000);
  }

  /**
   * 「マス数で指定」↔「間隔と全体幅」を切り替えても、現在の格子構造（1マスの幅）を保つよう値を変換する。
   */
  function convertSettingsForModeSwitch(fromMode, toMode) {
    if (fromMode === toMode) return;

    if (fromMode === 'count' && toMode === 'step') {
      const countVal = Number(settings.count);
      if (!Number.isFinite(countVal) || countVal <= 0) return;

      let stepVal = Number(settings.step);
      if (!Number.isFinite(stepVal) || stepVal <= 0) {
        stepVal = 20;
        settings.step = '20';
      }

      settings.sizeAxis = settings.countAxis === 'rows' ? 'height' : 'width';
      settings.totalSize = formatPreciseInput(countVal * stepVal);
    } else if (fromMode === 'step' && toMode === 'count') {
      const stepVal = Number(settings.step);
      const totalVal = Number(settings.totalSize);
      if (!Number.isFinite(stepVal) || stepVal <= 0 || !Number.isFinite(totalVal) || totalVal <= 0) {
        return;
      }

      settings.countAxis = settings.sizeAxis === 'height' ? 'rows' : 'cols';
      settings.count = formatPreciseInput(totalVal / stepVal);
    }
  }

  function formatAutoInput(num) {
    if (!Number.isFinite(num) || num <= 0) return '';
    if (num < 10) return GridEngine.formatCompact(num, 4);
    return String(Math.round(num * 100) / 100);
  }

  function syncCountInputs(forceBoth) {
    const hasImage = state.imageWidth > 0 && state.imageHeight > 0;
    const raw = settings.count;
    const val = Number(raw);
    const valid = String(raw).trim() !== '' && Number.isFinite(val) && val > 0;

    if (settings.countAxis === 'rows') {
      if (forceBoth || document.activeElement !== el.inputRows) {
        el.inputRows.value = raw;
      }
      if (hasImage && valid) {
        const autoCols = state.imageWidth / (state.imageHeight / val);
        el.inputCols.value = formatAutoInput(autoCols);
      } else {
        el.inputCols.value = '';
      }
    } else {
      if (forceBoth || document.activeElement !== el.inputCols) {
        el.inputCols.value = raw;
      }
      if (hasImage && valid) {
        const autoRows = state.imageHeight / (state.imageWidth / val);
        el.inputRows.value = formatAutoInput(autoRows);
      } else {
        el.inputRows.value = '';
      }
    }
  }

  function syncSizeInputs(forceBoth) {
    const hasImage = state.imageWidth > 0 && state.imageHeight > 0;
    const raw = settings.totalSize;
    const val = Number(raw);
    const valid = String(raw).trim() !== '' && Number.isFinite(val) && val > 0;

    if (settings.sizeAxis === 'height') {
      if (forceBoth || document.activeElement !== el.inputHeight) {
        el.inputHeight.value = raw;
      }
      if (hasImage && valid) {
        const autoWidth = state.imageWidth / (state.imageHeight / val);
        el.inputWidth.value = formatAutoInput(autoWidth);
      } else {
        el.inputWidth.value = '';
      }
    } else {
      if (forceBoth || document.activeElement !== el.inputWidth) {
        el.inputWidth.value = raw;
      }
      if (hasImage && valid) {
        const autoHeight = state.imageHeight / (state.imageWidth / val);
        el.inputHeight.value = formatAutoInput(autoHeight);
      } else {
        el.inputHeight.value = '';
      }
    }
  }

  function autoResizeTextarea() {
    const minH = 40;
    const maxH = 160;
    el.inputText.style.height = 'auto';
    const contentH = el.inputText.scrollHeight + 2;
    const nextH = Math.max(minH, Math.min(maxH, contentH));
    el.inputText.style.height = `${nextH}px`;
    el.inputText.style.overflowY = contentH > maxH ? 'auto' : 'hidden';
  }

  function syncTextActionBtn() {
    const hasText = el.inputText.value.length > 0;
    el.btnInsertSampleText.textContent = hasText ? 'クリア' : 'サンプル文を追加';
  }

  function syncUiFromSettings() {
    // モード切替
    el.modeBtns.forEach((btn) => {
      const active = btn.dataset.mode === settings.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    el.modeCountFields.classList.toggle('is-hidden', settings.mode !== 'count');
    el.modeStepFields.classList.toggle('is-hidden', settings.mode !== 'step');

    // 数値・テキスト入力
    syncCountInputs(true);
    syncSizeInputs(true);
    el.inputStep.value = settings.step;
    el.inputText.value = settings.text;
    autoResizeTextarea();
    syncTextActionBtn();
    el.inputLineWidth.value = settings.lineWidth;
    el.inputTextSize.value = settings.textSize;
    el.pdfDpi.value = settings.dpi;

    syncColorIndicator(settings.color);
  }

  /* ========================================================================
     RGB / HSV カラーパレット同期
     ======================================================================== */

  function rgbToHsv(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d) % 6;
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
  }

  function hsvToRgb(h, s, v) {
    const c = v * s;
    const hh = ((h % 360) + 360) % 360 / 60;
    const x = c * (1 - Math.abs((hh % 2) - 1));
    let r1 = 0;
    let g1 = 0;
    let b1 = 0;
    if (hh < 1) { r1 = c; g1 = x; }
    else if (hh < 2) { r1 = x; g1 = c; }
    else if (hh < 3) { g1 = c; b1 = x; }
    else if (hh < 4) { g1 = x; b1 = c; }
    else if (hh < 5) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    const m = v - c;
    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255),
    };
  }

  function rgbToHex(r, g, b) {
    return (
      '#' +
      [r, g, b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
        .join('')
    );
  }

  function setPaletteOpen(open) {
    state.paletteOpen = Boolean(open);
    el.rgbPalette.classList.toggle('is-hidden', !state.paletteOpen);
    el.btnPaletteToggle.setAttribute('aria-expanded', String(state.paletteOpen));
    if (el.paletteBar) {
      el.paletteBar.classList.toggle('is-open', state.paletteOpen);
    }
    if (el.paletteBarLabel) {
      el.paletteBarLabel.textContent = state.paletteOpen ? '' : 'カラーパレットを開く';
    }
  }

  function syncPaletteUi(r, g, b, preserveHue) {
    const hsv = rgbToHsv(r, g, b);
    if (preserveHue) {
      state.paletteHsv.s = hsv.s;
      state.paletteHsv.v = hsv.v;
    } else {
      // 無彩色（白・黒・グレー）のときは直前の色相を維持する
      if (hsv.s > 0.001 && hsv.v > 0.001) {
        state.paletteHsv.h = hsv.h;
      }
      state.paletteHsv.s = hsv.s;
      state.paletteHsv.v = hsv.v;
    }

    const { h, s, v } = state.paletteHsv;
    el.paletteSv.style.background = `hsl(${h}, 100%, 50%)`;
    el.paletteSvThumb.style.left = `${s * 100}%`;
    el.paletteSvThumb.style.top = `${(1 - v) * 100}%`;
    el.paletteSvThumb.style.background = `rgb(${r}, ${g}, ${b})`;

    el.paletteHueThumb.style.left = `${(h / 360) * 100}%`;
    el.paletteHueThumb.style.background = `hsl(${h}, 100%, 50%)`;

    el.rgbRRange.value = String(r);
    el.rgbRNum.value = String(r);
    el.rgbGRange.value = String(g);
    el.rgbGNum.value = String(g);
    el.rgbBRange.value = String(b);
    el.rgbBNum.value = String(b);

    el.rgbRRange.style.background = `linear-gradient(to right, rgb(0, ${g}, ${b}), rgb(255, ${g}, ${b}))`;
    el.rgbGRange.style.background = `linear-gradient(to right, rgb(${r}, 0, ${b}), rgb(${r}, 255, ${b}))`;
    el.rgbBRange.style.background = `linear-gradient(to right, rgb(${r}, ${g}, 0), rgb(${r}, ${g}, 255))`;
  }

  function applyColorFromRgb(r, g, b, preserveHue, immediate) {
    const cr = Math.max(0, Math.min(255, Math.round(r)));
    const cg = Math.max(0, Math.min(255, Math.round(g)));
    const cb = Math.max(0, Math.min(255, Math.round(b)));
    const hex = rgbToHex(cr, cg, cb);

    settings.color = hex;
    el.colorPreviewDot.style.background = hex;
    if (el.colorCodeInput && document.activeElement !== el.colorCodeInput) {
      el.colorCodeInput.value = hex;
    }
    syncPaletteUi(cr, cg, cb, preserveHue);
    el.swatchBtns.forEach((btn) => {
      try {
        const sw = GridEngine.parseColor(btn.dataset.color);
        btn.classList.toggle('is-active', sw.hex.toLowerCase() === hex.toLowerCase());
      } catch (_) {
        btn.classList.remove('is-active');
      }
    });
    saveSettings();
    scheduleRender(Boolean(immediate));
  }

  function syncColorIndicator(colorValue, forceCodeInput) {
    try {
      const parsed = GridEngine.parseColor(colorValue);
      el.colorPreviewDot.style.background = parsed.hex;
      if (el.colorCodeInput && (forceCodeInput || document.activeElement !== el.colorCodeInput)) {
        el.colorCodeInput.value = parsed.hex;
      }
      syncPaletteUi(parsed.r, parsed.g, parsed.b, false);
      el.swatchBtns.forEach((btn) => {
        try {
          const sw = GridEngine.parseColor(btn.dataset.color);
          btn.classList.toggle('is-active', sw.hex.toLowerCase() === parsed.hex.toLowerCase());
        } catch (_) {
          btn.classList.remove('is-active');
        }
      });
    } catch (_) {
      el.swatchBtns.forEach((btn) => btn.classList.remove('is-active'));
    }
  }

  /* ========================================================================
     通知・エラー表示
     ======================================================================== */

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.remove('is-visible');
    }, 2200);
  }

  function setError(message) {
    if (message) {
      el.errorNotice.textContent = message;
      el.errorNotice.classList.remove('is-hidden');
    } else {
      el.errorNotice.textContent = '';
      el.errorNotice.classList.add('is-hidden');
    }
  }

  function setWarning(message) {
    if (message) {
      el.warningNotice.textContent = message;
      el.warningNotice.classList.remove('is-hidden');
    } else {
      el.warningNotice.textContent = '';
      el.warningNotice.classList.add('is-hidden');
    }
  }

  function setLoading(active, label) {
    el.loadingLabel.textContent = label || '読み込み中...';
    el.loadingOverlay.classList.toggle('is-hidden', !active);
  }

  /* ========================================================================
     ファイル・PDF・サンプル読み込み
     ======================================================================== */

  function stripExtension(name) {
    return name.replace(/\.[^.]+$/, '') || 'image';
  }

  function detectFileFormat(file, forceHeic) {
    const name = (file && file.name) || '';
    const extMatch = name.match(/\.([a-z0-9]+)$/i);
    if (extMatch) {
      const ext = extMatch[1].toLowerCase();
      const extMap = {
        jpg: 'JPG',
        jpeg: 'JPG',
        png: 'PNG',
        webp: 'WebP',
        svg: 'SVG',
        pdf: 'PDF',
        heic: 'HEIC',
        heif: 'HEIF',
        gif: 'GIF',
        bmp: 'BMP',
        avif: 'AVIF',
        tif: 'TIFF',
        tiff: 'TIFF',
      };
      return extMap[ext] || ext.toUpperCase();
    }
    const type = ((file && file.type) || '').toLowerCase();
    if (type === 'application/pdf') return 'PDF';
    if (type === 'image/jpeg') return 'JPG';
    if (type === 'image/png') return 'PNG';
    if (type === 'image/webp') return 'WebP';
    if (type === 'image/svg+xml') return 'SVG';
    if (type.includes('heic')) return 'HEIC';
    if (type.includes('heif')) return 'HEIF';
    if (type === 'image/gif') return 'GIF';
    if (type === 'image/bmp') return 'BMP';
    if (type === 'image/avif') return 'AVIF';
    if (forceHeic) return 'HEIC';
    return '';
  }

  function defaultOutputName() {
    if (!state.fileStem) return 'grid.png';
    if (state.sourceType === 'pdf' && state.pdfNumPages > 1) {
      return `${state.fileStem}_p${state.pdfPage}_grid.png`;
    }
    return `${state.fileStem}_grid.png`;
  }

  function updateFileCardUi() {
    if (!state.sourceType) {
      if (el.stageFileGroup) el.stageFileGroup.classList.add('is-hidden');
      if (el.btnTopbarSample) el.btnTopbarSample.classList.remove('is-hidden');
      el.fileName.textContent = '';
      el.fileMeta.textContent = '';
      el.pdfDpiRow.classList.add('is-hidden');
      el.btnCompare.classList.add('is-hidden');
      el.stagePdfNav.classList.add('is-hidden');
      if (el.topbar) {
        el.topbar.classList.remove('has-file', 'has-pdf-nav');
      }
      return;
    }

    if (el.stageFileGroup) el.stageFileGroup.classList.remove('is-hidden');
    if (el.btnTopbarSample) el.btnTopbarSample.classList.add('is-hidden');
    if (el.topbar) el.topbar.classList.add('has-file');
    el.fileName.textContent = state.fileName;
    const dimText = `${state.imageWidth} × ${state.imageHeight} px`;
    el.fileMeta.textContent = state.fileFormat ? `${state.fileFormat}\u00A0\u00A0${dimText}` : dimText;
    el.btnCompare.classList.remove('is-hidden');

    if (state.sourceType === 'pdf') {
      el.pdfDpiRow.classList.remove('is-hidden');
      const showStageNav = state.pdfNumPages > 1;
      el.stagePdfNav.classList.toggle('is-hidden', !showStageNav);
      if (el.topbar) el.topbar.classList.toggle('has-pdf-nav', showStageNav);
      if (showStageNav) {
        el.stagePdfLabel.textContent = `${state.pdfPage} / ${state.pdfNumPages}`;
        el.stagePdfPrev.disabled = state.pdfPage <= 1;
        el.stagePdfNext.disabled = state.pdfPage >= state.pdfNumPages;
      }
    } else {
      el.pdfDpiRow.classList.add('is-hidden');
      el.stagePdfNav.classList.add('is-hidden');
      if (el.topbar) el.topbar.classList.remove('has-pdf-nav');
    }

    if (!state.outputNameEdited) {
      el.inputOutputName.value = defaultOutputName();
    }
  }

  function releaseCurrentSource() {
    if (state.imageSource && typeof state.imageSource.close === 'function') {
      try {
        state.imageSource.close();
      } catch (_) {}
    }
    state.imageSource = null;
    if (state.pdfDoc) {
      try {
        state.pdfDoc.destroy();
      } catch (_) {}
      state.pdfDoc = null;
    }
    state.pdfRenderedKey = '';
    state.compareSourceKey = '';
    state.compareRenderedKey = '';
    setCompareActive(false);
    el.compareCanvas.width = 0;
    el.compareCanvas.height = 0;
  }

  function ensureCompareOverlayDrawn() {
    if (!state.imageSource || !state.lastMeta) return;
    if (state.compareRenderedKey === state.compareSourceKey && el.compareCanvas.width > 0) {
      return;
    }
    const maxDim = 2048;
    const scale = Math.min(1, maxDim / Math.max(state.imageWidth, state.imageHeight));
    const cw = Math.max(1, Math.round(state.imageWidth * scale));
    const ch = Math.max(1, Math.round(state.imageHeight * scale));
    el.compareCanvas.width = cw;
    el.compareCanvas.height = ch;
    const ctx = el.compareCanvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(state.imageSource, 0, 0, cw, ch);
    state.compareRenderedKey = state.compareSourceKey;
  }

  function positionCompareOverlay(meta) {
    if (!meta || !meta.canvasWidth || !meta.canvasHeight) return;
    el.compareCanvas.style.left = `${(meta.pad / meta.canvasWidth) * 100}%`;
    el.compareCanvas.style.top = `${(meta.pad / meta.canvasHeight) * 100}%`;
    el.compareCanvas.style.width = `${(meta.inputWidth / meta.canvasWidth) * 100}%`;
    el.compareCanvas.style.height = `${(meta.inputHeight / meta.canvasHeight) * 100}%`;
  }

  function setCompareActive(active) {
    const next = Boolean(active) && Boolean(state.imageSource) && Boolean(state.lastMeta);
    state.isComparing = next;
    if (next) {
      ensureCompareOverlayDrawn();
      positionCompareOverlay(state.lastMeta);
    }
    el.compareCanvas.classList.toggle('is-visible', next);
    el.btnCompare.classList.toggle('is-active', next);
  }

  function looksLikeHeicNameOrType(file) {
    return (
      /^image\/(heic|heif|heic-sequence|heif-sequence)$/i.test(file.type || '') ||
      /\.(heic|heif)$/i.test(file.name || '')
    );
  }

  async function hasHeicMagicBytes(file) {
    try {
      const slice = await file.slice(0, 16).arrayBuffer();
      if (slice.byteLength < 12) return false;
      const bytes = new Uint8Array(slice);
      const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
      if (box !== 'ftyp') return false;
      const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
      return /^(heic|heix|hevc|hevx|heim|heis|hevm|hevs|mif1|msf1)$/.test(brand);
    } catch (_) {
      return false;
    }
  }

  function resolveHeicConverter() {
    if (typeof window.HeicTo === 'function') return window.HeicTo;
    if (window.HeicTo && typeof window.HeicTo.heicTo === 'function') return window.HeicTo.heicTo;
    if (typeof window.heicTo === 'function') return window.heicTo;
    return null;
  }

  function loadHeicConverter() {
    const existing = resolveHeicConverter();
    if (existing) return Promise.resolve(existing);
    if (heicLoaderPromise) return heicLoaderPromise;

    heicLoaderPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = HEIC_SCRIPT_URL;
      script.async = true;
      script.onload = () => {
        const fn = resolveHeicConverter();
        if (fn) {
          resolve(fn);
        } else {
          heicLoaderPromise = null;
          reject(new Error('HEIC変換モジュールの初期化に失敗しました。'));
        }
      };
      script.onerror = () => {
        heicLoaderPromise = null;
        reject(
          new Error(
            'HEIC変換ライブラリを読み込めませんでした。インターネット接続を確認して再度お試しください。'
          )
        );
      };
      document.head.appendChild(script);
    });
    return heicLoaderPromise;
  }

  async function convertHeicBlob(file) {
    setLoading(true, 'HEIC画像をブラウザ内で変換中...');
    const convertFn = await loadHeicConverter();
    const converted = await convertFn({
      blob: file,
      type: 'image/png',
    });
    return Array.isArray(converted) ? converted[0] : converted;
  }

  function resetPerImageManualOverrides() {
    settings.lineWidth = '';
    settings.textSize = '';
    settings.dpi = '';
    el.inputLineWidth.value = '';
    el.inputTextSize.value = '';
    el.pdfDpi.value = '';
  }

  function clearLoadedFile() {
    clearTimeout(state.renderTimer);
    state.renderSeq += 1;
    releaseCurrentSource();
    resetPerImageManualOverrides();

    state.sourceType = null;
    state.fileName = '';
    state.fileStem = '';
    state.fileFormat = '';
    state.imageWidth = 0;
    state.imageHeight = 0;
    state.pdfNumPages = 0;
    state.pdfPage = 1;
    state.lastMeta = null;
    state.outputNameEdited = false;
    resetViewToFit();

    el.canvasStage.classList.add('is-hidden');
    el.emptyState.classList.remove('is-hidden');
    el.zoomToolbar.classList.remove('is-visible');
    el.zoomToolbar.setAttribute('aria-hidden', 'true');
    el.zoomFit.tabIndex = -1;

    el.inputOutputName.value = '';
    el.inputLineWidth.placeholder = '自動';
    el.inputTextSize.placeholder = '自動';

    setError(null);
    setWarning(null);
    updateOutputButtons(false);
    updateFileCardUi();
    syncCountInputs(false);
    syncSizeInputs(false);
    syncMobileStageHeight();
  }

  async function handleFile(file) {
    if (!file) return;
    setError(null);
    setWarning(null);

    const isPdf =
      file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');

    if (isPdf) {
      await loadPdfFile(file);
    } else if (
      looksLikeHeicNameOrType(file) ||
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(file.name || '')
    ) {
      await loadImageFile(file);
    } else if (await hasHeicMagicBytes(file)) {
      await loadImageFile(file);
    } else {
      setError('対応していないファイル形式です。JPG / PNG / WebP / HEIC / SVG / PDF を選択してください。');
    }
  }

  async function decodeImageBlob(blob, isSvg) {
    if (!isSvg && typeof createImageBitmap === 'function') {
      try {
        let bmp;
        try {
          bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        } catch (_) {
          bmp = await createImageBitmap(blob);
        }
        if (bmp && bmp.width > 0 && bmp.height > 0) {
          return { source: bmp, w: bmp.width, h: bmp.height };
        }
      } catch (_) {
        // Image要素へフォールバック
      }
    }

    const img = await decodeWithImageElement(blob);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) {
      throw new Error('画像のサイズを取得できませんでした。');
    }
    return { source: img, w, h };
  }

  async function loadImageFile(file) {
    setLoading(true, '画像を読み込み中...');
    try {
      const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name || '');
      let decoded = null;
      let detectedHeic = looksLikeHeicNameOrType(file);

      // まずブラウザ標準でデコードを試す（Safari等ではHEICもそのまま高速に開ける）
      try {
        decoded = await decodeImageBlob(file, isSvg);
      } catch (nativeErr) {
        const isHeic = detectedHeic || (await hasHeicMagicBytes(file));
        if (!isHeic) {
          throw nativeErr;
        }
        detectedHeic = true;
        const pngBlob = await convertHeicBlob(file);
        decoded = await decodeImageBlob(pngBlob, false);
      }

      releaseCurrentSource();
      resetPerImageManualOverrides();
      state.sourceType = 'image';
      state.fileName = file.name || 'pasted-image.png';
      state.fileStem = stripExtension(state.fileName);
      state.fileFormat = detectFileFormat(file, detectedHeic) || 'PNG';
      state.imageSource = decoded.source;
      state.imageWidth = decoded.w;
      state.imageHeight = decoded.h;
      state.compareSourceKey = `img:${Date.now()}:${decoded.w}x${decoded.h}`;
      state.outputNameEdited = false;

      resetViewToFit();
      updateFileCardUi();
      syncCountInputs(false);
      syncSizeInputs(false);
      await renderNow();
    } catch (err) {
      setError(`画像の読み込みに失敗しました: ${err.message || err}`);
    } finally {
      setLoading(false);
    }
  }

  function decodeWithImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('画像をデコードできませんでした。'));
      };
      img.src = url;
    });
  }

  async function loadPdfFile(file) {
    if (typeof window.pdfjsLib === 'undefined') {
      setError('PDF読み込みライブラリ（PDF.js）を読み込めませんでした。インターネット接続を確認してページを再読み込みしてください。');
      return;
    }

    setLoading(true, 'PDFを読み込み中...');
    try {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN_BASE}/build/pdf.worker.min.js`;
      const buffer = await file.arrayBuffer();
      const loadingTask = window.pdfjsLib.getDocument({
        data: new Uint8Array(buffer),
        cMapUrl: `${PDFJS_CDN_BASE}/cmaps/`,
        cMapPacked: true,
        standardFontDataUrl: `${PDFJS_CDN_BASE}/standard_fonts/`,
      });

      const pdfDoc = await loadingTask.promise;

      releaseCurrentSource();
      resetPerImageManualOverrides();
      state.sourceType = 'pdf';
      state.fileName = file.name || 'document.pdf';
      state.fileStem = stripExtension(state.fileName);
      state.fileFormat = 'PDF';
      state.pdfDoc = pdfDoc;
      state.pdfId += 1;
      state.pdfNumPages = pdfDoc.numPages;
      state.pdfPage = 1;
      state.pdfRenderedKey = '';
      state.outputNameEdited = false;

      resetViewToFit();
      await renderPdfCurrentPage();
      updateFileCardUi();
      await renderNow();
    } catch (err) {
      setError(`PDFの読み込みに失敗しました: ${err.message || err}`);
    } finally {
      setLoading(false);
    }
  }

  async function renderPdfCurrentPage() {
    if (state.sourceType !== 'pdf' || !state.pdfDoc) return;

    const pageNum = Math.max(1, Math.min(state.pdfNumPages, Math.round(Number(state.pdfPage) || 1)));
    state.pdfPage = pageNum;

    const rawDpi = String(settings.dpi || '').trim();
    let dpi = rawDpi === '' ? 200 : Number(rawDpi);
    if (!Number.isFinite(dpi) || dpi < 36) dpi = 200;
    dpi = Math.min(600, Math.max(36, dpi));

    const key = `${state.pdfId}:${pageNum}:${dpi}`;
    if (state.pdfRenderedKey === key && state.imageSource) {
      return;
    }

    setLoading(true, `PDF ${pageNum}ページ目を展開中...`);
    try {
      const page = await state.pdfDoc.getPage(pageNum);
      const scale = dpi / 72.0;
      const viewport = page.getViewport({ scale });

      const offscreen = document.createElement('canvas');
      offscreen.width = Math.max(1, Math.round(viewport.width));
      offscreen.height = Math.max(1, Math.round(viewport.height));

      const ctx = offscreen.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, offscreen.width, offscreen.height);

      await page.render({ canvasContext: ctx, viewport }).promise;

      state.imageSource = offscreen;
      state.imageWidth = offscreen.width;
      state.imageHeight = offscreen.height;
      state.pdfRenderedKey = key;
      state.compareSourceKey = `pdf:${key}`;
      state.compareRenderedKey = '';
      setCompareActive(false);
      updateFileCardUi();
      syncCountInputs(false);
      syncSizeInputs(false);
    } finally {
      setLoading(false);
    }
  }

  /**
   * 動作確認用のサンプル画像（4320×2280、縦380：横720比率）をブラウザ内で生成する。
   */
  async function loadSampleImage() {
    setError(null);
    setWarning(null);

    const scale = 3;
    const baseW = 1440;
    const baseH = 760;
    const w = baseW * scale;
    const h = baseH * scale;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);

    // 夜空のグラデーション
    const sky = ctx.createLinearGradient(0, 0, 0, baseH);
    sky.addColorStop(0, '#0f172a');
    sky.addColorStop(0.55, '#1e3a5f');
    sky.addColorStop(1, '#335c81');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, baseW, baseH);

    // 淡い月
    ctx.save();
    ctx.fillStyle = '#fef9c3';
    ctx.shadowColor = 'rgba(254, 249, 195, 0.5)';
    ctx.shadowBlur = 36 * scale;
    ctx.beginPath();
    ctx.arc(1116, 178, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 星々（決定論的配置）
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let i = 0; i < 140; i++) {
      const sx = rand() * baseW;
      const sy = rand() * (baseH * 0.68);
      const sr = 1 + rand() * 2.2;
      ctx.fillStyle = `rgba(255, 255, 255, ${0.35 + rand() * 0.65})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 遠景の丘
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(0, baseH);
    ctx.lineTo(0, 525);
    ctx.quadraticCurveTo(324, 415, 684, 508);
    ctx.quadraticCurveTo(1062, 592, baseW, 456);
    ctx.lineTo(baseW, baseH);
    ctx.closePath();
    ctx.fill();

    // 街並みのシルエットと灯り
    const buildings = [
      [62, 472, 98, 288],
      [180, 430, 86, 330],
      [284, 498, 116, 262],
      [422, 396, 108, 364],
      [558, 456, 94, 304],
      [680, 514, 126, 246],
      [832, 414, 104, 346],
      [958, 472, 116, 288],
      [1098, 438, 100, 322],
      [1220, 488, 144, 272],
    ];
    buildings.forEach(([bx, by, bw, bh]) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(bx, by, bw, bh);
      // 窓の明かり
      for (let wy = by + 20; wy < baseH - 24; wy += 32) {
        for (let wx = bx + 16; wx < bx + bw - 20; wx += 25) {
          if (rand() > 0.38) {
            ctx.fillStyle = rand() > 0.25 ? '#fde68a' : '#bae6fd';
            ctx.fillRect(wx, wy, 10, 14);
          }
        }
      }
    });

    releaseCurrentSource();
    resetPerImageManualOverrides();
    state.sourceType = 'sample';
    state.fileName = 'sample.png';
    state.fileStem = 'sample';
    state.fileFormat = 'PNG';
    state.imageSource = c;
    state.imageWidth = w;
    state.imageHeight = h;
    state.compareSourceKey = `sample:${Date.now()}`;
    state.outputNameEdited = false;

    // サンプル画像は縦19マス（横36マス・間隔20 / 横幅720 / 縦幅380）をデフォルトにする
    settings.countAxis = 'rows';
    settings.count = '19';
    settings.step = '20';
    settings.sizeAxis = 'height';
    settings.totalSize = '380';
    saveSettings();

    resetViewToFit();
    updateFileCardUi();
    syncUiFromSettings();
    await renderNow();
    showToast('サンプル画像を読み込みました');
  }

  /* ========================================================================
     フォント準備
     ======================================================================== */

  async function ensureWebFontReady() {
    if (!document.fonts || typeof document.fonts.load !== 'function') return;
    try {
      await Promise.race([
        Promise.all([
          document.fonts.load('400 24px "Noto Sans JP"'),
          document.fonts.load('700 24px "Noto Sans JP"'),
        ]),
        new Promise((resolve) => setTimeout(resolve, 1800)),
      ]);
    } catch (_) {
      // オフライン時はシステムフォントへフォールバック
    }
  }

  /* ========================================================================
     格子描画・ステータス更新
     ======================================================================== */

  function scheduleRender(immediate) {
    clearTimeout(state.renderTimer);
    if (immediate) {
      renderNow();
    } else {
      const delay = state.imageWidth * state.imageHeight > 8000000 ? 180 : 70;
      state.renderTimer = setTimeout(() => renderNow(), delay);
    }
  }

  async function renderNow() {
    if (!state.imageSource) {
      updateOutputButtons(false);
      return;
    }

    const seq = ++state.renderSeq;
    setError(null);

    try {
      if (state.sourceType === 'pdf') {
        await renderPdfCurrentPage();
        if (seq !== state.renderSeq) return;
      }

      const meta = GridEngine.renderGridToCanvas(
        state.imageSource,
        state.imageWidth,
        state.imageHeight,
        {
          mode: settings.mode,
          countAxis: settings.countAxis,
          count: settings.count,
          sizeAxis: settings.sizeAxis,
          step: settings.step,
          totalSize: settings.totalSize,
          color: settings.color,
          text: settings.text,
          lineWidth: settings.lineWidth,
          textSize: settings.textSize,
        },
        el.previewCanvas
      );

      if (seq !== state.renderSeq) return;
      state.lastMeta = meta;

      el.emptyState.classList.add('is-hidden');
      el.canvasStage.classList.remove('is-hidden');

      setWarning(meta.warning);
      updateOutputButtons(true);
      updateStatusAndHints(meta);
      positionCompareOverlay(meta);
      syncMobileStageHeight();
      applyCanvasTransform();
    } catch (err) {
      if (seq !== state.renderSeq) return;
      state.lastMeta = null;
      setWarning(null);
      setError(err.message || '描画中にエラーが発生しました。');
      updateOutputButtons(false);
    }
  }

  function updateOutputButtons(enabled) {
    el.btnDownload.disabled = !enabled;
    el.btnCopy.disabled = !enabled;
  }

  function updateStatusAndHints(meta) {
    // 詳細設定の線幅・文字サイズプレースホルダーに自動決定値を表示
    el.inputLineWidth.placeholder = `自動 (${meta.autoLineWidth})`;
    const isManualTextSize = String(settings.textSize || '').trim() !== '';
    const autoText =
      !isManualTextSize && meta.fittedTextSize != null ? meta.fittedTextSize : meta.autoTextSize;
    el.inputTextSize.placeholder = `自動 (${autoText})`;
  }

  /* ========================================================================
     スマホ向けビューポート・キーボード追従 & ズーム・スクロール・パン操作
     ======================================================================== */

  function isMobileLayout() {
    return window.innerWidth <= 860;
  }

  function isEditableInput(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.tagName === 'TEXTAREA') return !node.disabled && !node.readOnly;
    if (node.tagName === 'INPUT') {
      const type = (node.type || 'text').toLowerCase();
      if (
        type === 'button' ||
        type === 'submit' ||
        type === 'reset' ||
        type === 'checkbox' ||
        type === 'radio' ||
        type === 'range' ||
        type === 'file' ||
        type === 'color' ||
        type === 'hidden'
      ) {
        return false;
      }
      return !node.disabled && !node.readOnly;
    }
    return false;
  }

  function getEffectiveViewportHeight() {
    const vv = window.visualViewport;
    if (vv && vv.height > 0 && (!vv.scale || vv.scale <= 1.05)) {
      return Math.round(vv.height);
    }
    return window.innerHeight;
  }

  function scrollFocusedInputIntoInspector(target) {
    if (!isMobileLayout() || !target || !el.inspectorScroll || !el.inspectorScroll.contains(target)) {
      return;
    }
    const anchor = target.closest('.field, .option-row, .rgb-row, .palette-bar') || target;
    const containerRect = el.inspectorScroll.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const pad = 10;

    if (anchorRect.top < containerRect.top + pad) {
      el.inspectorScroll.scrollTop -= containerRect.top + pad - anchorRect.top;
    } else if (targetRect.bottom > containerRect.bottom - pad) {
      el.inspectorScroll.scrollTop += targetRect.bottom - (containerRect.bottom - pad);
    }
  }

  function clearMobileViewportVars() {
    const root = document.documentElement;
    root.style.removeProperty('--vv-height');
    root.style.removeProperty('--vv-top');
    root.classList.remove('is-kb-open');
    mobileViewport.kbOpen = false;
    mobileViewport.lastVvHeight = 0;
  }

  function syncMobileViewport(options) {
    const opts = options || {};
    const root = document.documentElement;
    if (!isMobileLayout()) {
      if (mobileViewport.kbOpen || root.style.getPropertyValue('--vv-height')) {
        clearMobileViewportVars();
        syncMobileStageHeight();
        if (state.lastMeta) {
          if (state.zoomMode === 'fit') applyCanvasTransform();
          else updatePannableState();
        }
      }
      return;
    }

    const vv = window.visualViewport;
    const isPageZoomed = Boolean(vv && vv.scale && vv.scale > 1.05);
    const winW = window.innerWidth;
    const vvH = !isPageZoomed && vv && vv.height > 0 ? Math.round(vv.height) : window.innerHeight;
    const vvTop = !isPageZoomed && vv ? Math.max(0, Math.round(vv.offsetTop || 0)) : 0;

    if (mobileViewport.lastWidth === 0 || Math.abs(winW - mobileViewport.lastWidth) > 40) {
      mobileViewport.lastWidth = winW;
      mobileViewport.restHeight = Math.max(vvH, window.innerHeight);
    }

    const activeEl = document.activeElement;
    const inputFocused = isEditableInput(activeEl);

    if (!inputFocused) {
      mobileViewport.restHeight = Math.max(vvH, window.innerHeight);
    } else if (vvH > mobileViewport.restHeight) {
      mobileViewport.restHeight = vvH;
    }

    const viewportShrunk =
      mobileViewport.restHeight > 0 && vvH < mobileViewport.restHeight - 110;
    const coarsePointer = Boolean(
      window.matchMedia && window.matchMedia('(pointer: coarse)').matches
    );

    let nextKbOpen = false;
    if (inputFocused) {
      if (viewportShrunk || (coarsePointer && vvH <= 500)) {
        nextKbOpen = true;
      } else if (opts.keepIfOpen && mobileViewport.kbOpen) {
        nextKbOpen = true;
      }
    }

    const prevKbOpen = mobileViewport.kbOpen;
    const prevVvHeight = mobileViewport.lastVvHeight;
    mobileViewport.kbOpen = nextKbOpen;
    mobileViewport.lastVvHeight = vvH;

    if (!isPageZoomed) {
      root.style.setProperty('--vv-height', `${vvH}px`);
      root.style.setProperty('--vv-top', `${vvTop}px`);
    }
    root.classList.toggle('is-kb-open', nextKbOpen);

    const layoutChanged = prevKbOpen !== nextKbOpen || Math.abs(prevVvHeight - vvH) >= 4;
    if (layoutChanged) {
      const wasCentered = isViewNearCenter();
      syncMobileStageHeight();
      if (state.lastMeta) {
        if (state.zoomMode === 'fit') {
          if (wasCentered) state.needsRecenter = true;
          applyCanvasTransform();
        } else {
          state.zoomScale = Math.max(computeFitScale() * 0.5, state.zoomScale);
          applyCanvasTransform();
        }
      }
    }

    if (nextKbOpen && inputFocused && (layoutChanged || opts.scrollInput)) {
      scrollFocusedInputIntoInspector(activeEl);
    }

    if (prevKbOpen && !nextKbOpen && (window.scrollY !== 0 || window.scrollX !== 0)) {
      window.scrollTo(0, 0);
    }
  }

  function syncMobileStageHeight() {
    if (!isMobileLayout()) {
      el.stageViewport.style.height = '';
      return;
    }

    const availViewportH = getEffectiveViewportHeight();
    const cw = el.previewCanvas.width;
    const ch = el.previewCanvas.height;

    if (mobileViewport.kbOpen) {
      const minInspectorH = availViewportH < 300 ? 115 : 155;
      const maxKbH = Math.max(
        96,
        Math.min(Math.round(availViewportH * 0.48), availViewportH - minInspectorH)
      );
      if (!state.lastMeta || !cw || !ch) {
        el.stageViewport.style.height = `${Math.min(126, maxKbH)}px`;
        return;
      }
      const viewportW = el.stageViewport.clientWidth || window.innerWidth;
      const availW = Math.max(120, viewportW - 20);
      const idealImgH = (availW * ch) / cw;
      const padY = 40; // 上32px + 下8px
      const minKbH = Math.min(110, maxKbH);
      const targetH = Math.max(minKbH, Math.min(maxKbH, Math.ceil(idealImgH + padY)));
      el.stageViewport.style.height = `${targetH}px`;
      return;
    }

    if (!state.lastMeta || !cw || !ch) {
      el.stageViewport.style.height = '';
      return;
    }

    const viewportW = el.stageViewport.clientWidth || window.innerWidth;
    const availW = Math.max(120, viewportW - 24);
    const idealImgH = (availW * ch) / cw;
    const padY = 54; // 上40px + 下14px
    const maxH = Math.max(120, Math.min(Math.round(availViewportH * 0.44), availViewportH - 160));
    const minH = Math.min(160, maxH);
    const targetH = Math.max(minH, Math.min(maxH, Math.ceil(idealImgH + padY)));
    el.stageViewport.style.height = `${targetH}px`;
  }

  function computeFitScale() {
    const cw = el.previewCanvas.width;
    const ch = el.previewCanvas.height;
    if (!cw || !ch) return 1;

    const isMobile = isMobileLayout();
    const isKbOpen = isMobile && mobileViewport.kbOpen;
    const padX = isKbOpen ? 20 : isMobile ? 24 : 64;
    const padY = isKbOpen ? 40 : isMobile ? 54 : 116;
    const availW = Math.max(40, el.canvasStage.clientWidth - padX);
    const availH = Math.max(40, el.canvasStage.clientHeight - padY);
    return Math.min(availW / cw, availH / ch, 1);
  }

  function resetViewToFit() {
    state.zoomMode = 'fit';
    state.needsRecenter = true;
  }

  function clearScrollMomentumLock() {
    scrollLock.active = false;
    clearTimeout(scrollLock.releaseTimer);
    clearTimeout(scrollLock.maxTimer);
    if (scrollLock.rafId) {
      cancelAnimationFrame(scrollLock.rafId);
      scrollLock.rafId = 0;
    }
  }

  function scheduleScrollLockRelease(delayMs) {
    clearTimeout(scrollLock.releaseTimer);
    scrollLock.releaseTimer = setTimeout(() => {
      clearScrollMomentumLock();
      updateFitButtonVisibility();
    }, delayMs);
  }

  function fitAndStopScrollMomentum() {
    if (!state.lastMeta) return;
    clearScrollMomentumLock();

    // ネイティブ慣性スクロール（iOS Safari / Android Chrome / トラックパッド）の速度を強制ゼロ化
    el.canvasStage.style.overflow = 'hidden';
    el.canvasStage.style.webkitOverflowScrolling = 'auto';
    void el.canvasStage.offsetHeight;
    el.canvasStage.style.overflow = '';
    el.canvasStage.style.webkitOverflowScrolling = '';

    resetViewToFit();
    applyCanvasTransform();

    const rest = getRestingScrollCenter();
    el.canvasStage.scrollLeft = rest.left;
    el.canvasStage.scrollTop = rest.top;

    // 遅れて届くコンポジタ／トラックパッド慣性スクロールを短時間ロックしてピタッと止める
    scrollLock.active = true;
    scrollLock.left = rest.left;
    scrollLock.top = rest.top;

    let frames = 0;
    const pinNextFrames = () => {
      if (!scrollLock.active) return;
      el.canvasStage.scrollLeft = scrollLock.left;
      el.canvasStage.scrollTop = scrollLock.top;
      frames += 1;
      if (frames < 4) {
        scrollLock.rafId = requestAnimationFrame(pinNextFrames);
      } else {
        scrollLock.rafId = 0;
      }
    };
    scrollLock.rafId = requestAnimationFrame(pinNextFrames);

    scheduleScrollLockRelease(140);
    scrollLock.maxTimer = setTimeout(() => {
      clearScrollMomentumLock();
      updateFitButtonVisibility();
    }, 650);

    updateFitButtonVisibility();
  }

  function getRestingScrollCenter() {
    const maxScrollLeft = Math.max(0, el.canvasStage.scrollWidth - el.canvasStage.clientWidth);
    const maxScrollTop = Math.max(0, el.canvasStage.scrollHeight - el.canvasStage.clientHeight);
    const isMobile = isMobileLayout();
    const isKbOpen = isMobile && mobileViewport.kbOpen;
    // 上下の操作UIと重なりにくい光学的中央オフセット（モバイルは元画像ボタン分の下余白補正）
    const offsetY = isKbOpen ? -12 : isMobile ? -13 : 10;
    return {
      left: Math.round(maxScrollLeft / 2),
      top: Math.max(0, Math.min(maxScrollTop, Math.round(maxScrollTop / 2 + offsetY))),
    };
  }

  function isViewNearCenter() {
    const rest = getRestingScrollCenter();
    return (
      Math.abs(el.canvasStage.scrollLeft - rest.left) <= 12 &&
      Math.abs(el.canvasStage.scrollTop - rest.top) <= 12
    );
  }

  function updateFitButtonVisibility() {
    if (!state.lastMeta) {
      el.zoomToolbar.classList.remove('is-visible');
      el.zoomToolbar.setAttribute('aria-hidden', 'true');
      el.zoomFit.tabIndex = -1;
      return;
    }
    const fitScale = computeFitScale();
    const isScaleChanged =
      state.zoomMode === 'manual' && Math.abs(state.zoomScale - fitScale) > fitScale * 0.01;
    const isPannedAway = !isViewNearCenter();
    const showFit = isScaleChanged || isPannedAway;
    el.zoomToolbar.classList.toggle('is-visible', showFit);
    el.zoomToolbar.setAttribute('aria-hidden', String(!showFit));
    el.zoomFit.tabIndex = showFit ? 0 : -1;
  }

  function updatePannableState() {
    const canScroll =
      el.canvasStage.scrollWidth > el.canvasStage.clientWidth + 1 ||
      el.canvasStage.scrollHeight > el.canvasStage.clientHeight + 1;
    el.canvasStage.classList.toggle('is-pannable', canScroll);
  }

  function applyCanvasTransform(anchorClientX, anchorClientY) {
    const cw = el.previewCanvas.width;
    const ch = el.previewCanvas.height;
    if (!cw || !ch) return;

    const fitScale = computeFitScale();
    const minScale = fitScale * 0.5;
    if (state.zoomMode === 'manual') {
      state.zoomScale = Math.max(minScale, Math.min(8, state.zoomScale));
      if (Math.abs(state.zoomScale - fitScale) <= fitScale * 0.01) {
        state.zoomMode = 'fit';
      }
    }

    const hasAnchor =
      state.zoomMode === 'manual' &&
      typeof anchorClientX === 'number' &&
      typeof anchorClientY === 'number';

    let ratioX = 0.5;
    let ratioY = 0.5;
    if (hasAnchor) {
      const prevRect = el.previewCanvas.getBoundingClientRect();
      if (prevRect.width > 0 && prevRect.height > 0) {
        ratioX = (anchorClientX - prevRect.left) / prevRect.width;
        ratioY = (anchorClientY - prevRect.top) / prevRect.height;
      }
    }

    const scale = state.zoomMode === 'fit' ? fitScale : state.zoomScale;
    state.zoomScale = scale;

    const shouldRecenter =
      state.zoomMode === 'fit' && (state.needsRecenter || (!hasAnchor && isViewNearCenter()));

    // 画像の四辺・四隅をプレビュー中央まで移動できるよう、上下左右にビューポート半分の余白を確保
    if (el.canvasScrollInner) {
      const padX = Math.max(32, Math.ceil(el.canvasStage.clientWidth / 2));
      const padY = Math.max(32, Math.ceil(el.canvasStage.clientHeight / 2));
      el.canvasScrollInner.style.padding = `${padY}px ${padX}px`;
    }

    const displayW = Math.max(1, Math.round(cw * scale));
    const displayH = Math.max(1, Math.round(ch * scale));
    el.previewCanvas.style.width = `${displayW}px`;
    el.previewCanvas.style.height = `${displayH}px`;

    if (shouldRecenter) {
      const rest = getRestingScrollCenter();
      el.canvasStage.scrollLeft = rest.left;
      el.canvasStage.scrollTop = rest.top;
      state.needsRecenter = false;
    } else if (hasAnchor) {
      const nextRect = el.previewCanvas.getBoundingClientRect();
      const nextPointX = nextRect.left + ratioX * nextRect.width;
      const nextPointY = nextRect.top + ratioY * nextRect.height;
      el.canvasStage.scrollLeft += nextPointX - anchorClientX;
      el.canvasStage.scrollTop += nextPointY - anchorClientY;
    }

    updateFitButtonVisibility();
    updatePannableState();
  }

  function getStageCenterPoint() {
    const rect = el.canvasStage.getBoundingClientRect();
    return {
      x: rect.left + el.canvasStage.clientWidth / 2,
      y: rect.top + el.canvasStage.clientHeight / 2,
    };
  }

  function setManualZoom(nextScale, anchorClientX, anchorClientY) {
    const fitScale = computeFitScale();
    const minScale = fitScale * 0.5;
    const clamped = Math.max(minScale, Math.min(8, nextScale));
    if (Math.abs(clamped - fitScale) <= fitScale * 0.01) {
      resetViewToFit();
      applyCanvasTransform();
      return;
    }
    state.zoomMode = 'manual';
    state.zoomScale = clamped;
    const center = getStageCenterPoint();
    applyCanvasTransform(
      typeof anchorClientX === 'number' ? anchorClientX : center.x,
      typeof anchorClientY === 'number' ? anchorClientY : center.y
    );
  }

  /* ========================================================================
     PNG ダウンロード・クリップボードコピー
     ======================================================================== */

  function canvasToPngBlob() {
    return new Promise((resolve, reject) => {
      el.previewCanvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNGの書き出しに失敗しました。画像サイズが大きすぎる可能性があります。'));
      }, 'image/png');
    });
  }

  let isDownloadingPng = false;

  function isIosLikeDevice() {
    const ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/i.test(ua)) return true;
    return /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`「${filename}」を保存しました`);
  }

  async function downloadPng() {
    if (!state.lastMeta || isDownloadingPng) return;
    isDownloadingPng = true;
    try {
      const blob = await canvasToPngBlob();
      let filename = (el.inputOutputName.value || '').trim() || defaultOutputName();
      if (!/\.png$/i.test(filename)) {
        filename += '.png';
      }

      // iPhone / iPad では共有シートから「画像を保存」で直接写真アルバムへ保存できるようにする
      if (
        isIosLikeDevice() &&
        typeof window.File === 'function' &&
        typeof navigator.share === 'function'
      ) {
        const pngFile = new File([blob], filename, { type: 'image/png' });
        const canShareFile =
          typeof navigator.canShare !== 'function' || navigator.canShare({ files: [pngFile] });
        if (canShareFile) {
          try {
            // files のみ渡すことで iOS が画像単体と認識し「画像を保存」が標準表示される
            await navigator.share({ files: [pngFile] });
            showToast('保存・共有が完了しました');
            return;
          } catch (shareErr) {
            if (shareErr && shareErr.name === 'AbortError') {
              return;
            }
            // 共有シート起動に失敗した場合は通常ダウンロードへフォールバック
          }
        }
      }

      triggerBlobDownload(blob, filename);
    } catch (err) {
      setError(err.message || '保存に失敗しました。');
    } finally {
      isDownloadingPng = false;
    }
  }

  async function copyPngToClipboard() {
    if (!state.lastMeta) return;
    if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
      showToast('このブラウザは画像のコピーに対応していません');
      return;
    }
    try {
      const blob = await canvasToPngBlob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('画像をクリップボードにコピーしました');
    } catch (_) {
      showToast('クリップボードへのコピーに失敗しました（HTTPS環境でお試しください）');
    }
  }

  /* ========================================================================
     イベントバインド
     ======================================================================== */

  function bindEvents() {
    // ファイル選択トリガー（Safari 等のポップオーバーが「ファイルを選択」枠に被りにくいよう下側へアンカー配置）
    const openPicker = (anchorEl) => {
      if (el.fileInput && anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
        const rect = anchorEl.getBoundingClientRect();
        const x = Math.max(
          16,
          Math.min(window.innerWidth - 16, Math.round(rect.left + rect.width / 2))
        );
        const minBelow = Math.round(rect.bottom + 24);
        const targetY = isMobileLayout()
          ? Math.max(minBelow, Math.round(window.innerHeight * 0.56))
          : minBelow;
        const y = Math.max(16, Math.min(window.innerHeight - 24, targetY));
        el.fileInput.style.left = `${x}px`;
        el.fileInput.style.top = `${y}px`;
        el.fileInput.style.bottom = 'auto';
      }
      el.fileInput.click();
    };
    if (el.emptyDropzone) {
      el.emptyDropzone.addEventListener('click', () => openPicker(el.emptyDropzone));
      el.emptyDropzone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPicker(el.emptyDropzone);
        }
      });
    }
    if (el.btnTopbarSample) el.btnTopbarSample.addEventListener('click', loadSampleImage);
    if (el.btnFileChange) el.btnFileChange.addEventListener('click', () => openPicker(el.btnFileChange));
    if (el.btnFileClear) el.btnFileClear.addEventListener('click', clearLoadedFile);

    el.fileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleFile(file);
      e.target.value = '';
    });

    // スマホの長押し選択・コンテキストメニューを抑止（入力欄のみ許可）
    document.addEventListener('contextmenu', (e) => {
      const isCoarseTouch = Boolean(
        window.matchMedia && window.matchMedia('(pointer: coarse)').matches
      );
      if (isCoarseTouch && !isEditableInput(e.target)) {
        e.preventDefault();
      }
    });

    // ドラッグ＆ドロップ（ステージ全体 & ヘッダーファイルチップ）
    const setupDropTarget = (target) => {
      if (!target) return;
      let depth = 0;
      target.addEventListener('dragenter', (e) => {
        e.preventDefault();
        depth += 1;
        target.classList.add('is-dragover');
      });
      target.addEventListener('dragover', (e) => {
        e.preventDefault();
      });
      target.addEventListener('dragleave', () => {
        depth = Math.max(0, depth - 1);
        if (depth === 0) target.classList.remove('is-dragover');
      });
      target.addEventListener('drop', (e) => {
        e.preventDefault();
        depth = 0;
        target.classList.remove('is-dragover');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) handleFile(file);
      });
    };
    setupDropTarget(el.stageViewport);
    setupDropTarget(el.stageFileChip);

    // クリップボード貼付（Ctrl+V）
    window.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            handleFile(file);
            showToast('クリップボードから画像を読み込みました');
          }
          break;
        }
      }
    });

    // テーマ切替（ダーク／ライト）
    el.btnTheme.addEventListener('click', () => {
      const next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
      applyTheme(next, true);
    });

    // モード切替（現在の格子構造を維持したまま値を引き継ぐ）
    el.modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.mode;
        if (nextMode === settings.mode) return;
        convertSettingsForModeSwitch(settings.mode, nextMode);
        settings.mode = nextMode;
        saveSettings();
        syncUiFromSettings();
        scheduleRender(true);
      });
    });

    // マス数（横・縦の2欄連動：片方を変えるともう一方が自動入力）
    el.inputCols.addEventListener('input', () => {
      settings.countAxis = 'cols';
      settings.count = el.inputCols.value;
      syncCountInputs(false);
      saveSettings();
      scheduleRender(false);
    });

    el.inputRows.addEventListener('input', () => {
      settings.countAxis = 'rows';
      settings.count = el.inputRows.value;
      syncCountInputs(false);
      saveSettings();
      scheduleRender(false);
    });

    el.inputStep.addEventListener('input', () => {
      settings.step = el.inputStep.value;
      saveSettings();
      scheduleRender(false);
    });

    // 全体幅（横幅・縦幅の2欄連動：片方を変えるともう一方が自動入力）
    el.inputWidth.addEventListener('input', () => {
      settings.sizeAxis = 'width';
      settings.totalSize = el.inputWidth.value;
      syncSizeInputs(false);
      saveSettings();
      scheduleRender(false);
    });

    el.inputHeight.addEventListener('input', () => {
      settings.sizeAxis = 'height';
      settings.totalSize = el.inputHeight.value;
      syncSizeInputs(false);
      saveSettings();
      scheduleRender(false);
    });

    const getAutoValueForInput = (targetId) => {
      if (targetId === 'input-line-width') {
        return state.lastMeta && Number.isFinite(state.lastMeta.autoLineWidth)
          ? state.lastMeta.autoLineWidth
          : NaN;
      }
      if (targetId === 'input-text-size') {
        if (!state.lastMeta) return NaN;
        if (state.lastMeta.fittedTextSize != null && Number.isFinite(state.lastMeta.fittedTextSize)) {
          return state.lastMeta.fittedTextSize;
        }
        return Number.isFinite(state.lastMeta.autoTextSize) ? state.lastMeta.autoTextSize : NaN;
      }
      if (targetId === 'pdf-dpi') {
        return 200;
      }
      return NaN;
    };

    const computeSteppedValue = (currentRaw, delta, min, max, fallbackAuto) => {
      const eps = 1e-9;
      let base = Number(currentRaw);
      const isEmpty = String(currentRaw).trim() === '' || !Number.isFinite(base);
      if (isEmpty) {
        if (Number.isFinite(fallbackAuto)) {
          base = fallbackAuto;
        } else {
          return delta > 0 ? Math.max(min, 1) : min;
        }
      }

      const isInt = Math.abs(base - Math.round(base)) < eps;
      let next;
      if (isInt) {
        const intBase = Math.round(base);
        next = delta > 0 ? intBase + 1 : intBase - 1;
      } else {
        // 小数のときは押した方向で一番近い整数へスナップ（‹: 切り捨て / ›: 切り上げ）
        next = delta > 0 ? Math.ceil(base - eps) : Math.floor(base + eps);
      }

      if (next < min) {
        if (isEmpty && Number.isFinite(fallbackAuto)) {
          next = min;
        } else {
          next = base > 1 && 1 >= min ? 1 : base;
        }
      }
      if (Number.isFinite(max) && next > max) {
        next = max;
      }
      return next;
    };

    let pdfDpiTimer = null;
    const commitPdfDpi = (immediate) => {
      clearTimeout(pdfDpiTimer);
      settings.dpi = el.pdfDpi.value;
      saveSettings();
      if (immediate) {
        scheduleRender(true);
      } else {
        pdfDpiTimer = setTimeout(() => scheduleRender(true), 260);
      }
    };

    // 左右 ‹ › ボタンで 1 ずつ増減（小数は押した方向の一番近い整数へスナップ・自動欄は自動値から開始・非フォーカス）
    document.querySelectorAll('.grid-stepper-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.stepTarget;
        const delta = Number(btn.dataset.stepDelta) || 0;
        const inputEl = targetId ? document.getElementById(targetId) : null;
        if (!inputEl || !delta) return;

        const min = inputEl.min !== '' ? Number(inputEl.min) : 0.0001;
        const max = inputEl.max !== '' ? Number(inputEl.max) : Infinity;
        const autoVal = getAutoValueForInput(targetId);
        const next = computeSteppedValue(inputEl.value, delta, min, max, autoVal);
        if (!Number.isFinite(next) || next < min) return;

        const nextStr = String(next);
        if (inputEl.value === nextStr) return;

        inputEl.value = nextStr;
        if (targetId === 'pdf-dpi') {
          commitPdfDpi(false);
        } else {
          inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
    });

    // カラーパレット開閉 & HEXコード直接入力
    const togglePalette = () => setPaletteOpen(!state.paletteOpen);
    el.btnPaletteToggle.addEventListener('click', togglePalette);
    el.colorPreviewDot.addEventListener('click', togglePalette);

    const parseColorInputLoose = (raw, allowNamed) => {
      const trimmed = String(raw || '').trim();
      if (!trimmed) return null;
      const hexBody = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
      if (/^[0-9a-fA-F]{6}$/.test(hexBody) || /^[0-9a-fA-F]{3}$/.test(hexBody)) {
        try {
          return GridEngine.parseColor('#' + hexBody);
        } catch (_) {
          return null;
        }
      }
      if (allowNamed) {
        try {
          return GridEngine.parseColor(trimmed);
        } catch (_) {
          return null;
        }
      }
      return null;
    };

    if (el.colorCodeInput) {
      el.colorCodeInput.addEventListener('focus', () => {
        if (el.paletteBar) el.paletteBar.classList.add('is-editing');
      });

      el.colorCodeInput.addEventListener('input', () => {
        const parsed = parseColorInputLoose(el.colorCodeInput.value, false);
        if (!parsed) return;
        settings.color = parsed.hex;
        syncColorIndicator(parsed.hex, false);
        saveSettings();
        scheduleRender(false);
      });

      el.colorCodeInput.addEventListener('blur', () => {
        if (el.paletteBar) el.paletteBar.classList.remove('is-editing');
        const parsed = parseColorInputLoose(el.colorCodeInput.value, true);
        if (parsed) {
          settings.color = parsed.hex;
          syncColorIndicator(parsed.hex, true);
          saveSettings();
          scheduleRender(true);
        } else {
          syncColorIndicator(settings.color, true);
        }
      });
    }

    // 2D 彩度・明度マップ操作
    const updateSvFromPointer = (clientX, clientY) => {
      const rect = el.paletteSv.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
      state.paletteHsv.s = s;
      state.paletteHsv.v = v;
      const { r, g, b } = hsvToRgb(state.paletteHsv.h, s, v);
      applyColorFromRgb(r, g, b, true, false);
    };

    let svDragging = false;
    el.paletteSv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      svDragging = true;
      el.paletteSv.setPointerCapture(e.pointerId);
      updateSvFromPointer(e.clientX, e.clientY);
    });
    el.paletteSv.addEventListener('pointermove', (e) => {
      if (!svDragging) return;
      updateSvFromPointer(e.clientX, e.clientY);
    });
    const endSvDrag = () => {
      svDragging = false;
    };
    el.paletteSv.addEventListener('pointerup', endSvDrag);
    el.paletteSv.addEventListener('pointercancel', endSvDrag);

    // 色相バー操作
    const updateHueFromPointer = (clientX) => {
      const rect = el.paletteHue.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const h = ratio * 360;
      state.paletteHsv.h = h >= 360 ? 359.99 : h;
      const { r, g, b } = hsvToRgb(state.paletteHsv.h, state.paletteHsv.s, state.paletteHsv.v);
      applyColorFromRgb(r, g, b, true, false);
    };

    let hueDragging = false;
    el.paletteHue.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      hueDragging = true;
      el.paletteHue.setPointerCapture(e.pointerId);
      updateHueFromPointer(e.clientX);
    });
    el.paletteHue.addEventListener('pointermove', (e) => {
      if (!hueDragging) return;
      updateHueFromPointer(e.clientX);
    });
    const endHueDrag = () => {
      hueDragging = false;
    };
    el.paletteHue.addEventListener('pointerup', endHueDrag);
    el.paletteHue.addEventListener('pointercancel', endHueDrag);

    // R / G / B スライダー & 数値入力
    const readRgbAndApply = () => {
      const r = Math.max(0, Math.min(255, parseInt(el.rgbRRange.value, 10) || 0));
      const g = Math.max(0, Math.min(255, parseInt(el.rgbGRange.value, 10) || 0));
      const b = Math.max(0, Math.min(255, parseInt(el.rgbBRange.value, 10) || 0));
      applyColorFromRgb(r, g, b, false, false);
    };

    [
      [el.rgbRRange, el.rgbRNum],
      [el.rgbGRange, el.rgbGNum],
      [el.rgbBRange, el.rgbBNum],
    ].forEach(([rangeEl, numEl]) => {
      rangeEl.addEventListener('input', () => {
        numEl.value = rangeEl.value;
        readRgbAndApply();
      });
      numEl.addEventListener('input', () => {
        if (numEl.value === '') return;
        const clamped = Math.max(0, Math.min(255, parseInt(numEl.value, 10) || 0));
        rangeEl.value = String(clamped);
        readRgbAndApply();
      });
      numEl.addEventListener('blur', () => {
        const clamped = Math.max(0, Math.min(255, parseInt(numEl.value, 10) || 0));
        numEl.value = String(clamped);
        rangeEl.value = String(clamped);
        readRgbAndApply();
      });
    });

    el.swatchBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.color = btn.dataset.color;
        syncColorIndicator(settings.color);
        saveSettings();
        scheduleRender(true);
      });
    });

    el.btnInsertSampleText.addEventListener('click', () => {
      const nextText = el.inputText.value.length > 0 ? '' : SAMPLE_CAPTION;
      el.inputText.value = nextText;
      settings.text = nextText;
      autoResizeTextarea();
      syncTextActionBtn();
      saveSettings();
      scheduleRender(true);
    });

    el.inputText.addEventListener('input', () => {
      settings.text = el.inputText.value;
      autoResizeTextarea();
      syncTextActionBtn();
      saveSettings();
      scheduleRender(false);
      if (mobileViewport.kbOpen) {
        scrollFocusedInputIntoInspector(el.inputText);
      }
    });

    const bindAutoStepNumberInput = (inputEl, targetId, applyVal) => {
      // キーボード上下矢印：空欄（自動適用中）なら現在の自動値から ±1、小数なら一番近い整数へ
      inputEl.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const delta = e.key === 'ArrowUp' ? 1 : -1;
        const min = inputEl.min !== '' ? Number(inputEl.min) : 1;
        const max = inputEl.max !== '' ? Number(inputEl.max) : Infinity;
        const autoVal = getAutoValueForInput(targetId);
        const next = computeSteppedValue(inputEl.value, delta, min, max, autoVal);
        if (!Number.isFinite(next)) return;
        inputEl.value = String(next);
        applyVal(inputEl.value);
      });

      inputEl.addEventListener('input', () => {
        applyVal(inputEl.value);
      });
    };

    bindAutoStepNumberInput(el.inputLineWidth, 'input-line-width', (val) => {
      settings.lineWidth = val;
      saveSettings();
      scheduleRender(false);
    });

    bindAutoStepNumberInput(el.inputTextSize, 'input-text-size', (val) => {
      settings.textSize = val;
      saveSettings();
      scheduleRender(false);
    });

    el.inputOutputName.addEventListener('input', () => {
      state.outputNameEdited = el.inputOutputName.value.trim().length > 0;
    });

    if (el.btnDetailToggle && el.detailBody) {
      el.btnDetailToggle.addEventListener('click', () => {
        const willOpen = el.detailBody.classList.contains('is-hidden');
        el.detailBody.classList.toggle('is-hidden', !willOpen);
        el.btnDetailToggle.setAttribute('aria-expanded', String(willOpen));
        if (willOpen && el.inspectorScroll) {
          void el.detailBody.offsetHeight;
          const scrollToBottom = () => {
            el.inspectorScroll.scrollTop = el.inspectorScroll.scrollHeight;
          };
          scrollToBottom();
          requestAnimationFrame(scrollToBottom);
          setTimeout(scrollToBottom, 60);
        }
      });
    }

    // PDF ページ・DPI
    const updatePdfPage = (nextPage) => {
      if (state.sourceType !== 'pdf') return;
      const clamped = Math.max(1, Math.min(state.pdfNumPages, nextPage));
      if (clamped === state.pdfPage) return;
      state.pdfPage = clamped;
      if (!state.outputNameEdited) {
        el.inputOutputName.value = defaultOutputName();
      }
      scheduleRender(true);
    };

    el.stagePdfPrev.addEventListener('click', () => updatePdfPage(state.pdfPage - 1));
    el.stagePdfNext.addEventListener('click', () => updatePdfPage(state.pdfPage + 1));
    el.pdfDpi.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const delta = e.key === 'ArrowUp' ? 1 : -1;
      const next = computeSteppedValue(el.pdfDpi.value, delta, 36, 600, 200);
      if (!Number.isFinite(next)) return;
      el.pdfDpi.value = String(next);
      commitPdfDpi(false);
    });
    el.pdfDpi.addEventListener('change', () => commitPdfDpi(true));

    // 元画像との比較（押している間だけ格子を隠して元画像を表示）
    let activeComparePointerId = null;
    let isKeyboardComparing = false;

    const endPointerCompare = () => {
      if (activeComparePointerId === null) return;
      activeComparePointerId = null;
      if (!isKeyboardComparing) {
        setCompareActive(false);
      }
    };

    el.btnCompare.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      activeComparePointerId = e.pointerId;
      setCompareActive(true);
    });

    el.btnCompare.addEventListener('contextmenu', (e) => e.preventDefault());
    el.btnCompare.addEventListener('dragstart', (e) => e.preventDefault());

    window.addEventListener('pointerup', (e) => {
      if (activeComparePointerId !== null && e.pointerId === activeComparePointerId) {
        endPointerCompare();
      }
    });

    window.addEventListener('mouseup', () => {
      if (activeComparePointerId !== null) {
        endPointerCompare();
      }
    });

    window.addEventListener('touchend', () => {
      if (activeComparePointerId !== null) {
        endPointerCompare();
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (
        activeComparePointerId !== null &&
        e.pointerId === activeComparePointerId &&
        e.pointerType === 'mouse' &&
        (e.buttons & 1) === 0
      ) {
        endPointerCompare();
      }
    });

    window.addEventListener('blur', () => {
      activeComparePointerId = null;
      isKeyboardComparing = false;
      setCompareActive(false);
    });

    el.btnCompare.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        isKeyboardComparing = true;
        setCompareActive(true);
      }
    });
    el.btnCompare.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        isKeyboardComparing = false;
        if (activeComparePointerId === null) {
          setCompareActive(false);
        }
      }
    });
    el.btnCompare.addEventListener('blur', () => {
      if (isKeyboardComparing) {
        isKeyboardComparing = false;
        if (activeComparePointerId === null) {
          setCompareActive(false);
        }
      }
    });

    // 出力ボタン
    el.btnDownload.addEventListener('click', downloadPng);
    el.btnCopy.addEventListener('click', copyPngToClipboard);

    // 画面に合わせる（慣性スクロール速度をゼロにして中央へピタッと止める）
    el.zoomFit.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      fitAndStopScrollMomentum();
    });
    el.zoomFit.addEventListener('click', () => {
      if (!scrollLock.active) {
        fitAndStopScrollMomentum();
      }
    });

    // スクロール／パンで中央から移動したら「画面に合わせる」を表示（慣性ロック中は移動を遮断）
    el.canvasStage.addEventListener(
      'scroll',
      () => {
        if (scrollLock.active) {
          if (
            el.canvasStage.scrollLeft !== scrollLock.left ||
            el.canvasStage.scrollTop !== scrollLock.top
          ) {
            el.canvasStage.scrollLeft = scrollLock.left;
            el.canvasStage.scrollTop = scrollLock.top;
          }
          scheduleScrollLockRelease(120);
          return;
        }
        updateFitButtonVisibility();
      },
      { passive: true }
    );

    // ダブルクリックで画面に合わせる ↔ 100%（または200%）切替
    el.canvasStage.addEventListener('dblclick', (e) => {
      if (!state.lastMeta) return;
      if (state.zoomMode === 'fit' && isViewNearCenter()) {
        clearScrollMomentumLock();
        const fitScale = computeFitScale();
        setManualZoom(fitScale < 0.95 ? 1 : 2, e.clientX, e.clientY);
      } else {
        fitAndStopScrollMomentum();
      }
    });

    // ホイール操作：通常スクロールはネイティブで上下左右へ移動、Ctrl+ホイール／ピンチで中庸な感度のズーム
    el.canvasStage.addEventListener(
      'wheel',
      (e) => {
        if (!state.lastMeta) return;
        if (!e.ctrlKey && !e.metaKey) {
          if (scrollLock.active) {
            e.preventDefault();
            el.canvasStage.scrollLeft = scrollLock.left;
            el.canvasStage.scrollTop = scrollLock.top;
            scheduleScrollLockRelease(120);
          }
          return;
        }
        clearScrollMomentumLock();
        e.preventDefault();
        const rawDy =
          e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY;
        if (rawDy === 0) return;
        const mag = Math.min(150, Math.abs(rawDy));
        const delta = Math.sign(rawDy) * (0.014 * Math.pow(mag, 0.56));
        const factor = Math.exp(-delta);
        setManualZoom(state.zoomScale * factor, e.clientX, e.clientY);
      },
      { passive: false }
    );

    // ドラッグパン（マウス操作でスクロール位置を1:1移動。タッチ1本指はネイティブ慣性スクロールに任せる）
    el.canvasStage.addEventListener('pointerdown', (e) => {
      clearScrollMomentumLock();
      if (e.pointerType === 'touch' || e.button !== 0 || !state.lastMeta) return;
      const canScroll =
        el.canvasStage.scrollWidth > el.canvasStage.clientWidth + 1 ||
        el.canvasStage.scrollHeight > el.canvasStage.clientHeight + 1;
      if (!canScroll) return;

      // スクロールバー上の操作はブラウザに任せる
      const rect = el.canvasStage.getBoundingClientRect();
      if (
        e.clientX >= rect.left + el.canvasStage.clientWidth ||
        e.clientY >= rect.top + el.canvasStage.clientHeight
      ) {
        return;
      }

      state.isPanning = true;
      state.panStartX = e.clientX;
      state.panStartY = e.clientY;
      state.panStartScrollLeft = el.canvasStage.scrollLeft;
      state.panStartScrollTop = el.canvasStage.scrollTop;
      el.canvasStage.classList.add('is-panning');
      try {
        el.canvasStage.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    el.canvasStage.addEventListener('pointermove', (e) => {
      if (!state.isPanning) return;
      el.canvasStage.scrollLeft = state.panStartScrollLeft - (e.clientX - state.panStartX);
      el.canvasStage.scrollTop = state.panStartScrollTop - (e.clientY - state.panStartY);
    });

    const endPan = () => {
      if (!state.isPanning) return;
      state.isPanning = false;
      el.canvasStage.classList.remove('is-panning');
    };
    el.canvasStage.addEventListener('pointerup', endPan);
    el.canvasStage.addEventListener('pointercancel', endPan);

    // スマホ向け 2本指ピンチズーム（プレビュー画像のみを2本指の中心基準で拡大縮小）
    let pinchActive = false;
    let pinchStartDist = 0;
    let pinchStartScale = 1;

    const getTouchMetrics = (touches) => {
      const dx = touches[1].clientX - touches[0].clientX;
      const dy = touches[1].clientY - touches[0].clientY;
      return {
        dist: Math.hypot(dx, dy),
        midX: (touches[0].clientX + touches[1].clientX) / 2,
        midY: (touches[0].clientY + touches[1].clientY) / 2,
      };
    };

    el.canvasStage.addEventListener(
      'touchstart',
      (e) => {
        clearScrollMomentumLock();
        if (!state.lastMeta || e.touches.length !== 2) return;
        const { dist } = getTouchMetrics(e.touches);
        if (dist < 10) return;
        pinchActive = true;
        pinchStartDist = dist;
        pinchStartScale = state.zoomScale;
        endPan();
      },
      { passive: true }
    );

    el.canvasStage.addEventListener(
      'touchmove',
      (e) => {
        if (!pinchActive || !state.lastMeta || e.touches.length !== 2) return;
        e.preventDefault();
        const { dist, midX, midY } = getTouchMetrics(e.touches);
        if (pinchStartDist <= 0) return;
        const nextScale = pinchStartScale * (dist / pinchStartDist);
        setManualZoom(nextScale, midX, midY);
      },
      { passive: false }
    );

    const endPinch = (e) => {
      if (e.touches.length < 2) {
        pinchActive = false;
      }
    };
    el.canvasStage.addEventListener('touchend', endPinch, { passive: true });
    el.canvasStage.addEventListener('touchcancel', endPinch, { passive: true });

    // リサイズ・スマホ仮想キーボード追従
    const clearFocusTimers = () => {
      while (mobileViewport.focusTimers.length > 0) {
        clearTimeout(mobileViewport.focusTimers.pop());
      }
    };

    document.addEventListener('focusin', (e) => {
      if (!isMobileLayout() || !isEditableInput(e.target)) return;
      clearTimeout(mobileViewport.blurTimer);
      clearFocusTimers();
      syncMobileViewport({ scrollInput: true, keepIfOpen: true });
      [80, 260, 450].forEach((ms) => {
        mobileViewport.focusTimers.push(
          setTimeout(() => {
            syncMobileViewport({ scrollInput: true, keepIfOpen: ms < 300 });
          }, ms)
        );
      });
    });

    document.addEventListener('focusout', (e) => {
      if (!isEditableInput(e.target)) return;
      clearFocusTimers();
      clearTimeout(mobileViewport.blurTimer);
      mobileViewport.blurTimer = setTimeout(() => {
        syncMobileViewport();
      }, 120);
    });

    // 単一行入力欄で Enter / 完了 を押したらキーボードを閉じる
    document.addEventListener('keydown', (e) => {
      if (
        e.key === 'Enter' &&
        e.target &&
        e.target.tagName === 'INPUT' &&
        isEditableInput(e.target)
      ) {
        e.target.blur();
      }
    });

    // キーボード表示中の「完了」ボタン
    if (el.btnKbDone) {
      el.btnKbDone.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (isEditableInput(document.activeElement)) {
          document.activeElement.blur();
        }
      });
      el.btnKbDone.addEventListener('click', () => {
        if (isEditableInput(document.activeElement)) {
          document.activeElement.blur();
        }
      });
    }

    // スマホでキーボード表示中にプレビュー領域を軽くタップしたらキーボードを閉じる
    let stageTapStart = null;
    el.stageViewport.addEventListener(
      'touchstart',
      (e) => {
        if (
          !isMobileLayout() ||
          e.touches.length !== 1 ||
          !isEditableInput(document.activeElement) ||
          e.target.closest('button')
        ) {
          stageTapStart = null;
          return;
        }
        stageTapStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      },
      { passive: true }
    );
    el.stageViewport.addEventListener(
      'touchend',
      (e) => {
        if (!stageTapStart) return;
        const start = stageTapStart;
        stageTapStart = null;
        if (e.touches.length !== 0 || e.changedTouches.length !== 1) return;
        const t = e.changedTouches[0];
        if (Math.hypot(t.clientX - start.x, t.clientY - start.y) < 10) {
          if (isEditableInput(document.activeElement)) {
            document.activeElement.blur();
          }
        }
      },
      { passive: true }
    );
    el.stageViewport.addEventListener(
      'touchcancel',
      () => {
        stageTapStart = null;
      },
      { passive: true }
    );

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => syncMobileViewport());
      window.visualViewport.addEventListener('scroll', () => syncMobileViewport());
    }

    window.addEventListener(
      'scroll',
      () => {
        if (isMobileLayout()) {
          syncMobileViewport();
        }
      },
      { passive: true }
    );

    window.addEventListener('resize', () => {
      if (isMobileLayout()) {
        syncMobileViewport();
      } else {
        const wasCentered = isViewNearCenter();
        clearMobileViewportVars();
        syncMobileStageHeight();
        if (!state.lastMeta) return;
        if (state.zoomMode === 'fit') {
          if (wasCentered) state.needsRecenter = true;
          applyCanvasTransform();
        } else {
          state.zoomScale = Math.max(computeFitScale() * 0.5, state.zoomScale);
          applyCanvasTransform();
        }
      }
    });
  }

  /* ========================================================================
     初期化
     ======================================================================== */

  async function init() {
    applyTheme(getCurrentTheme(), false);
    syncUiFromSettings();
    bindEvents();
    syncMobileViewport();
    await ensureWebFontReady();
    if (state.imageSource) {
      await renderNow();
    }
  }

  init();
})();
