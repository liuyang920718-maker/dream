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
    // 延迟到渲染后绘制网格
    setTimeout(() => this.drawGrid(chart), 100);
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
            fail: (err) => {
              // 用户拒绝相册权限时不当作错误刷屏
              if (err && /auth/.test(String(err.errMsg || ''))) return;
              wx.showToast({ title: '保存失败', icon: 'none' });
            },
          });
        },
        fail: () => wx.showToast({ title: '导出图片失败', icon: 'none' }),
      });
    });
  },
});
