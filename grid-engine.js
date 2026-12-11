/**
 * grid-engine.js
 * grid.py と同等のロジックで画像に正方形格子・余白番号・下部文字を描画するエンジン。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GridEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_FONT_FAMILY = '"Noto Sans JP", "Noto Sans CJK JP", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif';

  // 基本的な色名のフォールバック（Canvas未利用のテスト環境でも動くように）
  const BASIC_COLORS = {
    red: [255, 0, 0],
    blue: [0, 0, 255],
    green: [0, 128, 0],
    lime: [0, 255, 0],
    yellow: [255, 255, 0],
    black: [0, 0, 0],
    white: [255, 255, 255],
    gray: [128, 128, 128],
    grey: [128, 128, 128],
    orange: [255, 165, 0],
    purple: [128, 0, 128],
    cyan: [0, 255, 255],
    aqua: [0, 255, 255],
    magenta: [255, 0, 255],
    fuchsia: [255, 0, 255],
    pink: [255, 192, 203],
    navy: [0, 0, 128],
    teal: [0, 128, 128],
    maroon: [128, 0, 0],
    olive: [128, 128, 0],
    silver: [192, 192, 192],
  };

  let _colorProbeCanvas = null;
  let _colorProbeCtx = null;
  let _measureCanvas = null;
  let _measureCtx = null;

  function getMeasureCtx() {
    if (!_measureCtx) {
      _measureCanvas = document.createElement('canvas');
      _measureCanvas.width = 1;
      _measureCanvas.height = 1;
      _measureCtx = _measureCanvas.getContext('2d');
    }
    return _measureCtx;
  }

  function toHex(r, g, b) {
    return (
      '#' +
      [r, g, b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
        .join('')
    );
  }

  function formatRgb(r, g, b) {
    return `rgb(${r}, ${g}, ${b})`;
  }

  function makeColorObj(r, g, b) {
    const cr = Math.max(0, Math.min(255, Math.round(r)));
    const cg = Math.max(0, Math.min(255, Math.round(g)));
    const cb = Math.max(0, Math.min(255, Math.round(b)));
    return {
      r: cr,
      g: cg,
      b: cb,
      hex: toHex(cr, cg, cb),
      css: formatRgb(cr, cg, cb),
    };
  }

  /**
   * 'red' / '#ff0000' / '#f00' / '255,0,0' / 'rgb(255,0,0)' / [255,0,0] を RGB に変換する。
   */
  function parseColor(value) {
    if (Array.isArray(value) && value.length >= 3) {
      const nums = value.slice(0, 3).map(Number);
      if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
        throw new Error(`RGBは 0〜255 の3つの数で指定してください: ${value.join(',')}`);
      }
      return makeColorObj(nums[0], nums[1], nums[2]);
    }

    if (value && typeof value === 'object' && 'r' in value && 'g' in value && 'b' in value) {
      return makeColorObj(value.r, value.g, value.b);
    }

    const raw = String(value == null ? '' : value).trim();
    if (!raw) {
      throw new Error('色を指定してください（例: red, #ff0000, 255,0,0）');
    }

    // R,G,B 形式（grid.py 互換）
    if (raw.includes(',') && !/^rgba?\s*\(/i.test(raw) && !/^hsla?\s*\(/i.test(raw)) {
      const parts = raw.split(',').map((p) => p.trim());
      if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) {
        throw new Error(`RGBは 0〜255 の3つの整数で指定してください: ${raw}`);
      }
      const nums = parts.map((p) => parseInt(p, 10));
      if (nums.some((n) => n < 0 || n > 255)) {
        throw new Error(`RGBは 0〜255 の範囲で指定してください: ${raw}`);
      }
      return makeColorObj(nums[0], nums[1], nums[2]);
    }

    // #RGB / #RRGGBB 形式
    const hex3 = /^#([0-9a-fA-F]{3})$/.exec(raw);
    if (hex3) {
      const h = hex3[1];
      return makeColorObj(
        parseInt(h[0] + h[0], 16),
        parseInt(h[1] + h[1], 16),
        parseInt(h[2] + h[2], 16)
      );
    }
    const hex6 = /^#([0-9a-fA-F]{6})$/.exec(raw);
    if (hex6) {
      const h = hex6[1];
      return makeColorObj(
        parseInt(h.slice(0, 2), 16),
        parseInt(h.slice(2, 4), 16),
        parseInt(h.slice(4, 6), 16)
      );
    }

    // 基本色テーブル（高速パス）
    const lower = raw.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(BASIC_COLORS, lower)) {
      const [r, g, b] = BASIC_COLORS[lower];
      return makeColorObj(r, g, b);
    }

    // ブラウザの CSS パーサ + 1x1 Canvas で任意の色名や rgb() 等を解決
    const disallowed = new Set(['transparent', 'inherit', 'initial', 'unset', 'revert', 'currentcolor']);
    if (!disallowed.has(lower) && typeof document !== 'undefined') {
      const isSupported =
        typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
          ? CSS.supports('color', raw)
          : (() => {
              const s = new Option().style;
              s.color = '';
              s.color = raw;
              return s.color !== '';
            })();

      if (isSupported) {
        if (!_colorProbeCanvas) {
          _colorProbeCanvas = document.createElement('canvas');
          _colorProbeCanvas.width = 1;
          _colorProbeCanvas.height = 1;
          _colorProbeCtx = _colorProbeCanvas.getContext('2d', { willReadFrequently: true });
        }
        _colorProbeCtx.clearRect(0, 0, 1, 1);
        _colorProbeCtx.fillStyle = '#000000';
        _colorProbeCtx.fillRect(0, 0, 1, 1);
        _colorProbeCtx.fillStyle = raw;
        _colorProbeCtx.fillRect(0, 0, 1, 1);
        const data = _colorProbeCtx.getImageData(0, 0, 1, 1).data;
        return makeColorObj(data[0], data[1], data[2]);
      }
    }

    throw new Error(`色を読み取れません: ${raw}（例: red, #ff0000, 255,0,0）`);
  }

  /**
   * 番号の色。格子の色を少し暗くする（明るすぎる色のときは濃いグレー）。
   */
  function numberColor(lineRgb) {
    const luminance = 0.299 * lineRgb.r + 0.587 * lineRgb.g + 0.114 * lineRgb.b;
    if (luminance > 200) {
      return makeColorObj(80, 80, 80);
    }
    return makeColorObj(
      Math.trunc(lineRgb.r * 0.8),
      Math.trunc(lineRgb.g * 0.8),
      Math.trunc(lineRgb.b * 0.8)
    );
  }

  /**
   * 数値入力を安全に検証して正の有限数を返す。
   */
  function requirePositiveNumber(val, label) {
    if (val === null || val === undefined || String(val).trim() === '') {
      throw new Error(`${label}を入力してください。`);
    }
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) {
      throw new Error(`${label}は正の数にしてください。`);
    }
    return num;
  }

  /**
   * 画像サイズとオプションから格子のジオメトリを計算する（grid.py 準拠）。
   */
  function computeGridLayout(w, h, opts) {
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      throw new Error('画像のサイズが不正です。');
    }

    const mode = opts.mode === 'step' ? 'step' : 'count';
    let stepPx = 0;
    let axis = '';
    let primaryValue = 0;
    let autoOtherValue = 0;
    let stepValue = null;

    if (mode === 'count') {
      axis = opts.countAxis === 'rows' ? 'rows' : 'cols';
      const label = axis === 'cols' ? '横のマス数' : '縦のマス数';
      const count = requirePositiveNumber(opts.count, label);
      primaryValue = count;
      stepPx = axis === 'cols' ? w / count : h / count;
      autoOtherValue = axis === 'cols' ? h / stepPx : w / stepPx;
    } else {
      axis = opts.sizeAxis === 'height' ? 'height' : 'width';
      const step = requirePositiveNumber(opts.step, '格子の間隔');
      const sizeLabel = axis === 'width' ? '画像の横幅' : '画像の縦幅';
      const totalSize = requirePositiveNumber(opts.totalSize, sizeLabel);
      stepValue = step;
      primaryValue = totalSize;
      const pxPerUnit = axis === 'width' ? w / totalSize : h / totalSize;
      stepPx = step * pxPerUnit;
      autoOtherValue = axis === 'width' ? h / pxPerUnit : w / pxPerUnit;
    }

    if (stepPx < 3) {
      throw new Error(
        `格子が細かすぎます（1マス ${stepPx.toFixed(2)}px）。マス数を減らすか、間隔を大きくしてください。`
      );
    }

    // 1px程度（マスの2%まで）の誤差は割り切れたとみなす（grid.py 準拠）
    const tol = Math.min(1.0, 0.02 * stepPx);

    // 格子線を引くマス数（端の途中マスも含める）
    const nCols = Math.max(1, Math.ceil((w - tol) / stepPx - 1e-6));
    const nRows = Math.max(1, Math.ceil((h - tol) / stepPx - 1e-6));

    // 番号を入れるマス数（途中マスは含めない）
    const fullCols = Math.max(0, Math.floor((w + tol) / stepPx + 1e-6));
    const fullRows = Math.max(0, Math.floor((h + tol) / stepPx + 1e-6));

    // 番号サイズ・余白・線の太さ
    const digits = String(Math.max(fullCols, fullRows, 1)).length;
    let numSize = Math.min(
      stepPx * 0.55,
      (stepPx * 0.9) / (0.62 * digits),
      Math.max(w, h) / 130.0
    );
    numSize = Math.max(8, Math.round(numSize));
    const pad = Math.round(numSize * 2.6);

    const rawAutoLineWidth = Math.max(1, Math.round(Math.max(w, h) / 1700.0));
    const autoLineWidth = Math.max(1, Math.min(rawAutoLineWidth, Math.floor(stepPx * 0.25)));
    let lineWidth = autoLineWidth;
    if (opts.lineWidth !== null && opts.lineWidth !== undefined && String(opts.lineWidth).trim() !== '') {
      const lw = Number(opts.lineWidth);
      if (!Number.isFinite(lw) || lw < 1) {
        throw new Error('線の太さは 1 以上の整数にしてください。');
      }
      lineWidth = Math.round(lw);
    }

    const lineRgb = parseColor(opts.color || 'red');
    const numRgb = numberColor(lineRgb);

    return {
      inputWidth: w,
      inputHeight: h,
      mode,
      axis,
      primaryValue,
      autoOtherValue,
      stepValue,
      stepPx,
      tol,
      nCols,
      nRows,
      fullCols,
      fullRows,
      numSize,
      pad,
      lineWidth,
      autoLineWidth,
      lineRgb,
      numRgb,
    };
  }

  /**
   * 最も長い行が maxWidth に収まるまで文字サイズを縮小する。
   */
  function fitTextFont(ctx, lines, initialSize, maxWidth, fontFamily) {
    let size = Math.max(8, Math.round(initialSize));
    while (true) {
      ctx.font = `400 ${size}px ${fontFamily}`;
      let widest = 0;
      for (let i = 0; i < lines.length; i++) {
        const w = ctx.measureText(lines[i]).width;
        if (w > widest) widest = w;
      }
      if (widest <= maxWidth || size <= 8) {
        return size;
      }
      const next = Math.max(8, Math.floor((size * maxWidth) / widest) - 1);
      if (next >= size) {
        return size;
      }
      size = next;
    }
  }

  /**
   * 画像ソースに対して格子・番号・下部文字を targetCanvas へ描画し、メタ情報を返す。
   * opts.renderScale (< 1) を指定すると、レイアウト計算は元解像度 (w, h) で行いつつ
   * プレビュー用の軽量解像度キャンバスへ縮小描画する。
   */
  function renderGridToCanvas(source, w, h, opts, targetCanvas) {
    const layout = computeGridLayout(w, h, opts);
    const {
      stepPx,
      nCols,
      nRows,
      fullCols,
      fullRows,
      numSize,
      pad,
      lineWidth,
      lineRgb,
      numRgb,
    } = layout;

    const fontFamily = opts.fontFamily
      ? `"${opts.fontFamily.replace(/"/g, '')}", ${DEFAULT_FONT_FAMILY}`
      : DEFAULT_FONT_FAMILY;

    const canvasW = w + pad * 2;

    // テキスト計測用コンテキスト（再利用して毎回の一時Canvas生成を避ける）
    let textLines = [];
    let fittedTextSize = null;
    let textLineH = 0;
    let extraBottom = 0;

    const rawText = opts.text != null ? String(opts.text) : '';
    const normalizedText = rawText.replace(/\r\n/g, '\n');
    const hasText = normalizedText.length > 0 && normalizedText.trim().length > 0;
    const autoTextSize = Math.max(16, Math.round(canvasW / 45.0));

    let textTopGap = 0;
    let textInkAscent = 0;

    if (hasText) {
      textLines = normalizedText.split('\n');
      let initialTextSize = autoTextSize;
      if (opts.textSize !== null && opts.textSize !== undefined && String(opts.textSize).trim() !== '') {
        const ts = Number(opts.textSize);
        if (!Number.isFinite(ts) || ts < 8) {
          throw new Error('文字サイズは 8 以上の数値にしてください。');
        }
        initialTextSize = ts;
      }

      const mCtx = getMeasureCtx();
      fittedTextSize = fitTextFont(mCtx, textLines, initialTextSize, canvasW * 0.94, fontFamily);
      mCtx.font = `400 ${fittedTextSize}px ${fontFamily}`;

      // 実際のグリフの上下幅を計測し、文字下の余白が文字なしのときと揃うようにする
      const probe = mCtx.measureText('あAg0123［］');
      const hasActual =
        typeof probe.actualBoundingBoxAscent === 'number' &&
        typeof probe.actualBoundingBoxDescent === 'number' &&
        probe.actualBoundingBoxAscent + probe.actualBoundingBoxDescent > 0;

      const inkAscent = hasActual ? probe.actualBoundingBoxAscent : fittedTextSize * 0.82;
      const inkDescent = hasActual ? probe.actualBoundingBoxDescent : fittedTextSize * 0.18;
      const inkHeight = inkAscent + inkDescent;

      textInkAscent = inkAscent;
      textLineH = Math.round(Math.max(inkHeight * 1.38, fittedTextSize * 1.32));

      // 下の列番号から文字までの間隔と、文字下の余白を文字なしの余白幅に揃える
      const edgeGap = Math.max(6, Math.round((pad - numSize) / 2.0));
      textTopGap = Math.max(4, Math.round(edgeGap * 0.5));
      const textBlockHeight = (textLines.length - 1) * textLineH + inkHeight;
      extraBottom = Math.ceil(textTopGap + textBlockHeight + edgeGap);
    }

    const canvasH = h + pad * 2 + extraBottom;

    // ブラウザ上限チェック（フル解像度書き出し時のサイズ基準）
    const totalPixels = canvasW * canvasH;
    let warning = null;
    if (canvasW > 32767 || canvasH > 32767 || totalPixels > 268435456) {
      throw new Error(
        `出力サイズ（${canvasW} × ${canvasH} px）がブラウザの描画上限を超えています。PDFの場合は解像度（DPI）を下げてお試しください。`
      );
    }
    if (canvasW > 16384 || canvasH > 16384 || totalPixels > 64000000) {
      warning = `出力サイズが非常に大きいです（${canvasW} × ${canvasH} px）。一部ブラウザやスマホでは書き出しに時間がかかる、または失敗する場合があります。`;
    } else if (totalPixels > 16777216) {
      warning = `高解像度画像（${canvasW} × ${canvasH} px）です。PCでは問題なく動作しますが、スマホブラウザでは制限にかかることがあります。`;
    }

    const rawRenderScale = Number(opts.renderScale);
    const renderScale =
      Number.isFinite(rawRenderScale) && rawRenderScale > 0 && rawRenderScale < 1
        ? rawRenderScale
        : 1;
    const outW = renderScale < 1 ? Math.max(1, Math.round(canvasW * renderScale)) : canvasW;
    const outH = renderScale < 1 ? Math.max(1, Math.round(canvasH * renderScale)) : canvasH;
    const scaleX = outW / canvasW;
    const scaleY = outH / canvasH;

    const canvas = targetCanvas || document.createElement('canvas');
    // 同じサイズなら width/height の再代入を省き、GPU バッファの毎回の破棄・再確保を防止
    if (canvas.width !== outW) canvas.width = outW;
    if (canvas.height !== outH) canvas.height = outH;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Canvas の初期化に失敗しました。画像サイズが大きすぎる可能性があります。');
    }

    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    // 1. 白い背景（余白 + 透過部分の白埋め）
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasW, canvasH);

    // 2. 元画像の貼り付け
    ctx.drawImage(source, pad, pad, w, h);

    // 3. 格子線（左上が基準。画像の4辺の外枠と内側の区切り線を描く）
    ctx.save();
    ctx.strokeStyle = lineRgb.css;
    // プレビュー縮小時に細い線がサブピクセルで薄く消えないよう下限を約1px相当へ補正
    const drawLineWidth = renderScale < 1 ? Math.max(lineWidth, 0.9 / renderScale) : lineWidth;
    ctx.lineWidth = drawLineWidth;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';

    const snapX = (coord) => {
      if (renderScale < 1) {
        const px = coord * scaleX;
        const snappedPx = Math.round(drawLineWidth * scaleX) % 2 === 1 ? Math.round(px) + 0.5 : Math.round(px);
        return snappedPx / scaleX;
      }
      return lineWidth % 2 === 1 ? Math.round(coord) + 0.5 : Math.round(coord);
    };
    const snapY = (coord) => {
      if (renderScale < 1) {
        const py = coord * scaleY;
        const snappedPy = Math.round(drawLineWidth * scaleY) % 2 === 1 ? Math.round(py) + 0.5 : Math.round(py);
        return snappedPy / scaleY;
      }
      return lineWidth % 2 === 1 ? Math.round(coord) + 0.5 : Math.round(coord);
    };

    // 画像の4辺（線幅分を内側へ寄せて描き、余白へのはみ出しや元画像比較時の枠残りを防ぐ）
    const halfLw = drawLineWidth / 2;
    const bx = w > drawLineWidth ? pad + halfLw : pad;
    const by = h > drawLineWidth ? pad + halfLw : pad;
    const bw = w > drawLineWidth ? w - drawLineWidth : w;
    const bh = h > drawLineWidth ? h - drawLineWidth : h;
    ctx.strokeRect(bx, by, bw, bh);

    ctx.beginPath();
    for (let k = 1; k < nCols; k++) {
      const x = snapX(pad + k * stepPx);
      ctx.moveTo(x, pad);
      ctx.lineTo(x, pad + h);
    }
    for (let k = 1; k < nRows; k++) {
      const y = snapY(pad + k * stepPx);
      ctx.moveTo(pad, y);
      ctx.lineTo(pad + w, y);
    }
    ctx.stroke();
    ctx.restore();

    // 4. 番号（各マスの中央。フォント設定と縦位置計測をループ外で1回に集約）
    if (fullCols > 0 || fullRows > 0) {
      ctx.save();
      ctx.font = `700 ${numSize}px ${fontFamily}`;
      ctx.fillStyle = numRgb.css;
      ctx.textAlign = 'center';

      const digitMetrics = ctx.measureText('0123456789');
      const hasDigitBox =
        typeof digitMetrics.actualBoundingBoxAscent === 'number' &&
        typeof digitMetrics.actualBoundingBoxDescent === 'number' &&
        (digitMetrics.actualBoundingBoxAscent > 0 || digitMetrics.actualBoundingBoxDescent > 0);

      let yOffset = 0;
      if (hasDigitBox) {
        ctx.textBaseline = 'alphabetic';
        yOffset = (digitMetrics.actualBoundingBoxAscent - digitMetrics.actualBoundingBoxDescent) / 2;
      } else {
        ctx.textBaseline = 'middle';
      }

      const topY = pad / 2.0 + yOffset;
      const bottomY = pad + h + pad / 2.0 + yOffset;
      for (let c = 1; c <= fullCols; c++) {
        const cx = pad + (c - 0.5) * stepPx;
        const label = String(c);
        ctx.fillText(label, cx, topY);
        ctx.fillText(label, cx, bottomY);
      }

      const leftX = pad / 2.0;
      const rightX = pad + w + pad / 2.0;
      for (let r = 1; r <= fullRows; r++) {
        const cy = pad + (r - 0.5) * stepPx + yOffset;
        const label = String(r);
        ctx.fillText(label, leftX, cy);
        ctx.fillText(label, rightX, cy);
      }
      ctx.restore();
    }

    // 5. 下部テキスト（黒・中央そろえ）
    if (textLines.length > 0) {
      ctx.save();
      ctx.font = `400 ${fittedTextSize}px ${fontFamily}`;
      ctx.fillStyle = '#000000';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      let baselineY = pad + h + pad + textTopGap + textInkAscent;
      for (let i = 0; i < textLines.length; i++) {
        ctx.fillText(textLines[i], canvasW / 2.0, baselineY);
        baselineY += textLineH;
      }
      ctx.restore();
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);

    return {
      ...layout,
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      renderedWidth: outW,
      renderedHeight: outH,
      renderScale,
      autoTextSize,
      fittedTextSize,
      extraBottom,
      warning,
    };
  }

  /**
   * 数値を見やすく整形する（grid.py の %g / %.4g 相当）。
   */
  function formatCompact(num, sigFigs) {
    if (!Number.isFinite(num)) return '-';
    return Number(num.toPrecision(sigFigs || 4)).toString();
  }

  /**
   * grid.py のコンソール出力に相当するサマリー文を生成する。
   */
  function formatSummary(meta) {
    const inputText = `${meta.inputWidth} × ${meta.inputHeight} px`;
    let basisText = '';
    if (meta.mode === 'count') {
      if (meta.axis === 'cols') {
        basisText = `横 ${formatCompact(meta.primaryValue, 6)} マス → 縦 ${formatCompact(meta.autoOtherValue, 4)} マス分（自動）`;
      } else {
        basisText = `縦 ${formatCompact(meta.primaryValue, 6)} マス → 横 ${formatCompact(meta.autoOtherValue, 4)} マス分（自動）`;
      }
    } else {
      const primaryLabel = meta.axis === 'width' ? '横幅' : '縦幅';
      const otherLabel = meta.axis === 'width' ? '縦幅' : '横幅';
      basisText = `間隔 ${formatCompact(meta.stepValue, 6)} / ${primaryLabel} ${formatCompact(meta.primaryValue, 6)} → ${otherLabel} ${formatCompact(meta.autoOtherValue, 4)}（自動）`;
    }

    const gridText = `横 ${meta.nCols} × 縦 ${meta.nRows} マス（1マス ${meta.stepPx.toFixed(2)} px） / 番号つき: 横 ${meta.fullCols} × 縦 ${meta.fullRows}`;
    const outputText = `${meta.canvasWidth} × ${meta.canvasHeight} px`;

    return { inputText, basisText, gridText, outputText };
  }

  return {
    DEFAULT_FONT_FAMILY,
    parseColor,
    numberColor,
    computeGridLayout,
    renderGridToCanvas,
    formatCompact,
    formatSummary,
  };
});
