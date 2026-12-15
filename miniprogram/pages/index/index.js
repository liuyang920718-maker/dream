const { generateChart, PALETTE_DEMO } = require('../../utils/beads-core.js');

const GRID_OPTIONS = [
  { label: '16 格', value: 16 },
  { label: '32 格', value: 32 },
  { label: '48 格', value: 48 },
];

Page({
  data: {
    gridOptions: GRID_OPTIONS,
    gridIndex: 1, // 默认 32 格
    imagePath: '',
    imgInfo: null,
    generating: false,
  },

  onChooseImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const file = res.tempFiles[0];
        if (file.size > 10 * 1024 * 1024) {
          wx.showToast({ title: '图片需小于 10MB', icon: 'none' });
          return;
        }
        this.setData({ imagePath: file.tempFilePath, imgInfo: null });
        this.loadImageData(file.tempFilePath);
      },
    });
  },

  loadImageData(path) {
    wx.getImageInfo({
      src: path,
      success: (info) => {
        this.setData({ imgInfo: info });
      },
      fail: () => {
        wx.showToast({ title: '无法读取图片', icon: 'none' });
        this.setData({ imagePath: '', imgInfo: null });
      },
    });
  },

  onGridChange(e) {
    this.setData({ gridIndex: Number(e.detail.value) });
  },

  onGenerate() {
    const { imagePath, imgInfo, gridIndex, generating } = this.data;
    if (generating) return;
    if (!imagePath || !imgInfo) {
      wx.showToast({ title: '请先选择一张图片', icon: 'none' });
      return;
    }
    const grid = GRID_OPTIONS[gridIndex].value;
    this.setData({ generating: true });

    // 通过离屏 canvas 拿到 ImageData，全程本地处理，不上传
    const query = wx.createSelectorQuery();
    query.select('#hidden-canvas').fields({ node: true, size: true }).exec((res) => {
      const canvas = res[0] && res[0].node;
      if (!canvas) {
        this.setData({ generating: false });
        wx.showToast({ title: '画布初始化失败', icon: 'none' });
        return;
      }
      const img = canvas.createImage();
      img.onload = () => {
        // 缩到安全工作尺寸再取像素，避免大图内存问题（短边 >512 时等比缩小）
        const k = Math.min(1, 512 / Math.min(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * k));
        const h = Math.max(1, Math.round(img.height * k));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, w, h);
        // 近邻取样缩放（imageSmoothingEnabled=false），与原型的缩图方式一致
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, w, h);
        let imageData;
        try {
          imageData = ctx.getImageData(0, 0, w, h);
        } catch (err) {
          this.setData({ generating: false });
          wx.showToast({ title: '读取像素失败', icon: 'none' });
          return;
        }
        const chart = generateChart(
          { width: w, height: h, data: imageData.data },
          PALETTE_DEMO,
          { grid }
        );
        getApp().globalData.job = { chart, sourcePath: imagePath };
        this.setData({ generating: false });
        wx.navigateTo({ url: '/pages/result/result' });
      };
      img.onerror = () => {
        this.setData({ generating: false });
        wx.showToast({ title: '图片解码失败', icon: 'none' });
      };
      img.src = imagePath;
    });
  },
});
