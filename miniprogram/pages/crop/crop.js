/**
 * 裁剪页（阶段 3.2）：迁移原型的拖动取景 + 缩放。
 *
 * 设计要点（与原型已验证的行为一致）：
 * - 蒙层开窗方式：canvas 绘制半透明遮罩 + 矩形取景框，图片可拖动。
 * - 取景框固定居中（宽高比 1:1 与底板格数对应）；拖动图片改变可视区域。
 * - 快甩兼容（原型验证过的问题）：拖动手势仅在画布区域内 preventDefault /
 *   catch touchmove，生成按钮保留原生 tap，避免快甩后首次点击无响应。
 * - 输出：图像坐标系下的 crop {x, y, width, height}，传回首页参与生成。
 */

const CROP_WINDOW_RATIO = 1; // 取景框宽高比（正方形，对齐底板）

Page({
  data: {
    imagePath: '',
    grid: 32,
    scale: 1,
    minScale: 1,
    // 图片显示参数（画布坐标系，逻辑像素）
    drawW: 0,
    drawH: 0,
    offsetX: 0,
    offsetY: 0,
    windowSize: 0,
    baseDrawW: 0,
    baseDrawH: 0,
  },

  onLoad(query) {
    const app = getApp();
    const job = app.globalData.job || {};
    const imagePath = job.pendingImagePath || query.imagePath || '';
    const grid = Number(query.grid) || 32;
    if (!imagePath) {
      wx.showToast({ title: '缺少图片', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 600);
      return;
    }
    this.setData({ imagePath, grid });
    this.imageReady = false;
    wx.nextTick(() => this.initImage(imagePath));
  },

  onReady() {
    this.initCanvas(0);
  },

  /**
   * 初始化画布：查询节点 + 尺寸。失败或尺寸为 0 时重试（最多 RETRY 次），
   * 重试穷尽后向用户报错并返回首页，不再静默卡在黑屏。
   */
  initCanvas(retry) {
    const RETRY = 5;
    const attempt = retry || 0;
    const query = wx.createSelectorQuery();
    query.select('#crop-canvas').fields({ node: true, size: true }).exec((res) => {
      const item = res[0];
      const ok = item && item.node && item.width > 0 && item.height > 0;
      if (!ok) {
        if (attempt < RETRY) {
          setTimeout(() => this.initCanvas(attempt + 1), 100);
        } else {
          console.error('[crop] canvas 初始化失败：', JSON.stringify(res[0] || null));
          wx.showToast({ title: '裁剪画布初始化失败，请重试', icon: 'none' });
          setTimeout(() => wx.navigateBack(), 1200);
        }
        return;
      }
      this.canvas = item.node;
      this.canvasW = item.width;
      this.canvasH = item.height;
      const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2;
      this.canvas.width = this.canvasW * dpr;
      this.canvas.height = this.canvasH * dpr;
      this.ctx = this.canvas.getContext('2d');
      this.ctx.scale(dpr, dpr);
      if (this.imgEl) this.render();
      // 画布就绪后若图片已解码完成，立即布局（两路就绪可能乱序）
      if (this.imgEl && !this.imageReady) {
        this.imageReady = true;
        this.layout();
      }
    });
  },

  /**
   * 解码图片：canvas 未就绪时有限次重试（不再无限循环）；
   * 重试穷尽、解码失败均有用户提示。
   */
  initImage(path) {
    const RETRY = 5;
    this.imageRetries = (this.imageRetries || 0);
    if (!this.canvas) {
      if (this.imageRetries < RETRY) {
        this.imageRetries++;
        setTimeout(() => this.initImage(path), 150);
      } else {
        console.error('[crop] 画布未就绪，图片初始化放弃');
        wx.showToast({ title: '裁剪画布初始化失败，请重试', icon: 'none' });
        setTimeout(() => wx.navigateBack(), 1200);
      }
      return;
    }
    const img = this.canvas.createImage();
    img.onload = () => {
      this.imgEl = img;
      // canvas 与图片两路就绪可能乱序：谁后到谁触发布局
      if (this.ctx && !this.imageReady) {
        this.imageReady = true;
        this.layout();
      }
    };
    img.onerror = () => {
      console.error('[crop] 图片解码失败：', path);
      wx.showToast({ title: '图片无法识别，请换一张或重新选择', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
    };
    img.src = path;
  },

  /** 计算基础布局：图片适配画布、取景框尺寸、初始铺满取景框 */
  layout() {
    const img = this.imgEl;
    if (!img || !this.canvasW) return;
    const availW = this.canvasW - 32;
    const availH = this.canvasH - 32;
    const fit = Math.min(availW / img.width, availH / img.height);
    const baseDrawW = Math.round(img.width * fit);
    const baseDrawH = Math.round(img.height * fit);
    // 取景框：边长为可用区域的短边（正方形）
    const windowSize = Math.floor(Math.min(availW, availH));
    const minScale = Math.max(
      1,
      windowSize / Math.min(baseDrawW, baseDrawH)
    );
    // 初始 scale 取 minScale：保证图片完整覆盖取景框（非正方形图片铺满窗口；
    // 正方形图片 minScale=1，行为不变）。否则夹紧区间倒置、图片被钉死。
    const s0 = minScale;
    const drawW = Math.round(baseDrawW * s0);
    const drawH = Math.round(baseDrawH * s0);
    // 先统一计算取景框窗口坐标（框固定居中，与 render() 中公式一致），
    // 再夹紧——避免首次 layout 时 winX/winY 未赋值导致夹紧输出 NaN
    this.winX = (this.canvasW - windowSize) / 2;
    this.winY = (this.canvasH - windowSize) / 2;
    const offset = this.clampOffsetWithSize(
      (this.canvasW - drawW) / 2,
      (this.canvasH - drawH) / 2,
      drawW,
      drawH,
      windowSize
    );
    this.setData({
      baseDrawW,
      baseDrawH,
      windowSize,
      minScale,
      scale: s0,
      drawW,
      drawH,
      ...offset,
    }, () => this.render());
  },

  /** 渲染：图片 + 半透明遮罩 + 取景框 */
  render() {
    if (!this.ctx || !this.imgEl) return;
    const { drawW, drawH, offsetX, offsetY, windowSize } = this.data;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvasW, this.canvasH);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.imgEl, offsetX, offsetY, drawW, drawH);

    // 取景框（居中）
    const wx0 = (this.canvasW - windowSize) / 2;
    const wy0 = (this.canvasH - windowSize) / 2;
    this.winX = wx0;
    this.winY = wy0;

    // 遮罩：四片半透明黑
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, this.canvasW, wy0);
    ctx.fillRect(0, wy0 + windowSize, this.canvasW, this.canvasH - wy0 - windowSize);
    ctx.fillRect(0, wy0, wx0, windowSize);
    ctx.fillRect(wx0 + windowSize, wy0, this.canvasW - wx0 - windowSize, windowSize);

    // 取景框描边
    ctx.strokeStyle = '#07c160';
    ctx.lineWidth = 2;
    ctx.strokeRect(wx0 + 1, wy0 + 1, windowSize - 2, windowSize - 2);
  },

  /** 夹紧偏移，保证取景框始终完整覆盖图片 */
  clampOffset(offsetX, offsetY) {
    const { drawW, drawH, windowSize } = this.data;
    const wx0 = this.winX;
    const wy0 = this.winY;
    // 图片必须覆盖取景框
    const minX = wx0 + windowSize - drawW; // 图片右边缘 ≥ 框右边缘
    const maxX = wx0; // 图片左边缘 ≤ 框左边缘
    const minY = wy0 + windowSize - drawH;
    const maxY = wy0;
    return {
      offsetX: Math.min(maxX, Math.max(minX, offsetX)),
      offsetY: Math.min(maxY, Math.max(minY, offsetY)),
    };
  },

  // —— 手势处理：仅在画布内 catch，避免影响页面按钮（快甩兼容）——

  onTouchStart(e) {
    if (e.touches.length === 1) {
      this.dragging = true;
      this.lastX = e.touches[0].x || e.touches[0].clientX;
      this.lastY = e.touches[0].y || e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      this.dragging = false;
      this.pinchStartDist = this.touchDist(e.touches);
      this.pinchStartScale = this.data.scale;
    }
  },

  // catch:touchmove —— 只阻止画布区域的默认行为，不影响按钮 tap
  onTouchMove(e) {
    if (e.touches.length === 1 && this.dragging) {
      const x = e.touches[0].x || e.touches[0].clientX;
      const y = e.touches[0].y || e.touches[0].clientY;
      const dx = x - this.lastX;
      const dy = y - this.lastY;
      this.lastX = x;
      this.lastY = y;
      const { offsetX, offsetY } = this.clampOffset(this.data.offsetX + dx, this.data.offsetY + dy);
      this.setData({ offsetX, offsetY });
      this.render();
    } else if (e.touches.length === 2 && this.pinchStartDist) {
      const dist = this.touchDist(e.touches);
      const scale = Math.min(4, Math.max(this.data.minScale, this.pinchStartScale * dist / this.pinchStartDist));
      this.applyScale(scale);
    }
  },

  onTouchEnd() {
    this.dragging = false;
    this.pinchStartDist = 0;
  },

  touchDist(touches) {
    const dx = (touches[0].x || touches[0].clientX) - (touches[1].x || touches[1].clientX);
    const dy = (touches[0].y || touches[0].clientY) - (touches[1].y || touches[1].clientY);
    return Math.sqrt(dx * dx + dy * dy);
  },

  /** 以取景框中心为锚点缩放 */
  applyScale(scale) {
    const { baseDrawW, baseDrawH, windowSize } = this.data;
    const drawW = Math.round(baseDrawW * scale);
    const drawH = Math.round(baseDrawH * scale);
    const anchorX = this.winX + windowSize / 2;
    const anchorY = this.winY + windowSize / 2;
    const k = drawW / this.data.drawW;
    const offsetX = anchorX - (anchorX - this.data.offsetX) * k;
    const offsetY = anchorY - (anchorY - this.data.offsetY) * k;
    const clamped = this.clampOffsetWithSize(offsetX, offsetY, drawW, drawH);
    this.setData({ scale, drawW, drawH, ...clamped });
    this.render();
  },

  clampOffsetWithSize(offsetX, offsetY, drawW, drawH, windowSize) {
    // windowSize 由调用方传入（layout 在 setData 前使用局部新值，避免读到旧值）
    const ws = windowSize != null ? windowSize : this.data.windowSize;
    const wx0 = this.winX;
    const wy0 = this.winY;
    const minX = wx0 + ws - drawW;
    const maxX = wx0;
    const minY = wy0 + ws - drawH;
    const maxY = wy0;
    return {
      offsetX: Math.min(maxX, Math.max(minX, offsetX)),
      offsetY: Math.min(maxY, Math.max(minY, offsetY)),
    };
  },

  onZoomIn() {
    this.applyScale(Math.min(4, this.data.scale * 1.25));
  },

  onZoomOut() {
    this.applyScale(Math.max(this.data.minScale, this.data.scale / 1.25));
  },

  onReset() {
    this.layout();
  },

  /**
   * 保留全图：确认后不裁剪（crop 置空，回到长边对齐全图生成），
   * 与原型「保留全图」语义一致；不是恢复初始居中窗口。
   */
  onKeepFull() {
    const app = getApp();
    app.globalData.job = app.globalData.job || {};
    app.globalData.job.crop = null;
    const pages = getCurrentPages();
    const indexPage = pages[pages.length - 2];
    // 先同步触发生成，再返回（与注释及 onConfirm 一致）
    if (indexPage && indexPage.confirmCrop) {
      indexPage.confirmCrop();
    }
    wx.navigateBack();
  },

  /** 计算 crop（图像坐标系）并回传首页生成 */
  onConfirm() {
    const { drawW, drawH, offsetX, offsetY, windowSize } = this.data;
    const img = this.imgEl;
    if (!img) return;
    const wx0 = this.winX;
    const wy0 = this.winY;
    // 画布坐标 → 图片坐标（等比）
    const px = (wx0 - offsetX) / drawW * img.width;
    const py = (wy0 - offsetY) / drawH * img.height;
    const pw = windowSize / drawW * img.width;
    const ph = windowSize / drawH * img.height;
    const app = getApp();
    app.globalData.job = app.globalData.job || {};
    app.globalData.job.crop = {
      x: Math.round(px),
      y: Math.round(py),
      width: Math.round(pw),
      height: Math.round(ph),
    };
    const pages = getCurrentPages();
    const indexPage = pages[pages.length - 2];
    // 先同步触发生成，再返回（onGenerate 内 navigateTo 在图片解码后才发生，
    // 顺序上 confirmCrop 先于 navigateBack）
    if (indexPage && indexPage.confirmCrop) {
      indexPage.confirmCrop();
    }
    wx.navigateBack();
  },
});
