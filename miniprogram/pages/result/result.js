const app = getApp();

Page({
  data: {
    chart: null,
    cellSize: 8, // 每格渲染像素（canvas 内部单位）
    rows: 0,
    cols: 0,
  },

  onLoad() {
    const job = app.globalData.job;
    if (!job || !job.chart) {
      wx.showToast({ title: '没有生成结果', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 600);
      return;
    }
    const chart = job.chart;
    this.setData({ chart, rows: chart.rows, cols: chart.cols });
  },

  // 等页面（含 canvas）初次渲染完成后绘图，替代固定延时等待
  onReady() {
    if (this.data.chart) {
      wx.nextTick(() => this.drawGrid(this.data.chart));
    }
  },

  drawGrid(chart) {
    const query = wx.createSelectorQuery();
    query.select('#grid-canvas').fields({ node: true, size: true }).exec((res) => {
      const item = res[0];
      if (!item || !item.node) return;
      const canvas = item.node;
      const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2;
      const { rows, cols } = chart;
      const maxPx = 700; // 画布最大边（逻辑像素）
      const cell = Math.max(2, Math.floor(Math.min(maxPx / cols, maxPx / rows)));
      const w = cell * cols;
      const h = cell * rows;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);

      // 色号 → RGB 查找表
      const palMap = {};
      for (const c of chart.counts) {
        palMap[c.code] = { r: c.r, g: c.g, b: c.b };
      }

      // 背景白底
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);

      // 逐格填色
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const code = chart.gridCodes[y * cols + x];
          const c = palMap[code] || { r: 255, g: 255, b: 255 };
          ctx.fillStyle = `rgb(${c.r},${c.g},${c.b})`;
          ctx.fillRect(x * cell, y * cell, cell, cell);
        }
      }

      // 网格线（8 格一条粗线，与拼豆底板习惯一致）
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= cols; x++) {
        const bold = x % 8 === 0;
        ctx.lineWidth = bold ? 1.5 : 0.5;
        ctx.beginPath();
        ctx.moveTo(x * cell + 0.5, 0);
        ctx.lineTo(x * cell + 0.5, h);
        ctx.stroke();
      }
      for (let y = 0; y <= rows; y++) {
        const bold = y % 8 === 0;
        ctx.lineWidth = bold ? 1.5 : 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y * cell + 0.5);
        ctx.lineTo(w, y * cell + 0.5);
        ctx.stroke();
      }

      // 样式：canvas 元素显示尺寸
      this.setData({ canvasW: w, canvasH: h });
    });
  },

  onRegenerate() {
    wx.navigateBack();
  },

  onSaveImage() {
    const query = wx.createSelectorQuery();
    query.select('#grid-canvas').fields({ node: true }).exec((res) => {
      const canvas = res[0] && res[0].node;
      if (!canvas) return;
      wx.canvasToTempFilePath({
        canvas,
        success: (r) => {
          wx.saveImageToPhotosAlbum({
            filePath: r.tempFilePath,
            success: () => wx.showToast({ title: '已保存到相册', icon: 'success' }),
            fail: (err) => this.handleSaveFail(err),
          });
        },
        fail: () => wx.showToast({ title: '导出图片失败', icon: 'none' }),
      });
    });
  },

  /** 相册写入失败处理：权限被拒时引导重授权，其余情况提示错误 */
  handleSaveFail(err) {
    const msg = String((err && err.errMsg) || '');
    if (/auth|deny/i.test(msg)) {
      wx.showModal({
        title: '需要相册权限',
        content: '保存图纸需要相册写入权限，请在设置中开启「保存到相册」。',
        confirmText: '去设置',
        cancelText: '暂不',
        success: (r) => {
          if (r.confirm) {
            wx.openSetting({});
          }
        },
      });
      return;
    }
    if (/privacy/i.test(msg)) {
      // 隐私指引未配置（提审前需在小程序后台配置《用户隐私保护指引》）
      wx.showToast({ title: '保存需同意隐私授权', icon: 'none' });
      return;
    }
    wx.showToast({ title: '保存失败', icon: 'none' });
  },
});
