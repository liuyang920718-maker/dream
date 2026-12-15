const { generateChart, PALETTE_DEMO } = require('../../utils/beads-core.js');

const GRID_OPTIONS = [
  { label: '16 格', value: 16 },
  { label: '32 格', value: 32 },
  { label: '48 格', value: 48 },
];

/**
 * 裁剪页回传的 crop 是原图坐标系；生成前把图缩到安全尺寸后
 * 需把 crop 同步换算到缩后坐标系（x/y/w/h 乘同一比例，再取整）。
 */
function scaleCrop(crop, k) {
  return {
    x: Math.round(crop.x * k),
    y: Math.round(crop.y * k),
    width: Math.round(crop.width * k),
    height: Math.round(crop.height * k),
  };
}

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
        // 选图后先进入裁剪页取景，crop 确认后再生成
        getApp().globalData.job = getApp().globalData.job || {};
        getApp().globalData.job.pendingImagePath = file.tempFilePath;
        getApp().globalData.job.crop = null;
        wx.navigateTo({
          url: `/pages/crop/crop?grid=${GRID_OPTIONS[this.data.gridIndex].value}`,
        });
      },
    });
  },

  /** 裁剪页回传后触发：带 crop 生成 */
  confirmCrop() {
    this.onGenerate();
  },

  /** 从裁剪流程同步预览图（返回首页时显示所选题图） */
  onShow() {
    const job = getApp().globalData.job || {};
    if (job.pendingImagePath && job.pendingImagePath !== this.data.imagePath) {
      this.setData({ imagePath: job.pendingImagePath });
    }
  },

  onGridChange(e) {
    this.setData({ gridIndex: Number(e.detail.value) });
  },

  onGenerate() {
    const { gridIndex, generating } = this.data;
    if (generating) return;
    const job = getApp().globalData.job || {};
    const imagePath = job.pendingImagePath;
    if (!imagePath) {
      wx.showToast({ title: '请先选择一张图片', icon: 'none' });
      return;
    }
    const grid = GRID_OPTIONS[gridIndex].value;
    const crop = job.crop || null;
    this.setData({ generating: true });

    // 代次守卫：每次生成递增；超时后晚到的回调（onload/onerror/exec）
    // 凭 ticket 比对识别自己已过期，不再写 chart / 跳结果页 / 复位按钮
    this.genTicket = (this.genTicket || 0) + 1;
    const ticket = this.genTicket;

    // 超时兑底：覆盖全链路（exec 回调不触发、解码挂起、像素读取卡死）。
    // 注意不在 exec 入口清理定时器——否则解码挂起时超时已被清掉、按钮永久转圈
    this.clearGenTimeout();
    this.genTimeout = setTimeout(() => {
      if (ticket !== this.genTicket) return; // 已被后续生成取代
      console.error('[index] 生成超时：解码/像素读取回调未在 10s 内完成', imagePath);
      this.setData({ generating: false });
      wx.showToast({ title: '生成超时，请重试；若反复出现请反馈控制台报错', icon: 'none' });
    }, 10000);

    const finish = (path) => this.decodeAndGenerate(path, { job, grid, crop, ticket, imagePath });

    // webp 预处理：微信 canvas createImage() 对 webp 解码存在兼容问题
    //（负责人实测 .webp 在隐藏 canvas 上 onload/onerror 均不触发）。
    // 先用 wx.compressImage 转成 jpg 再进解码链路；非 webp 直接解码。
    if (/\.webp(\?|$)/i.test(imagePath)) {
      console.log('[index] 检测到 webp，先转 jpg：', imagePath);
      wx.compressImage({
        src: imagePath,
        quality: 100, // 质量拉满，颜色量化前的压缩失真最小化
        success: (r) => {
          if (ticket !== this.genTicket) return;
          console.log('[index] webp 转换完成：', r.tempFilePath);
          finish(r.tempFilePath);
        },
        fail: (err) => {
          if (ticket !== this.genTicket) return;
          console.error('[index] webp 转换失败，尝试直接解码：', err);
          finish(imagePath); // 兑底：仍试原路径，解码挂起由超时兑底接住
        },
      });
    } else {
      finish(imagePath);
    }
  },

  /**
   * 解码 + 生成（原 onGenerate 主体拆出，供 webp 转换后的新路径复用）。
   * decodePath 可能与 job.pendingImagePath 不同（webp 转 jpg 后的临时文件）。
   */
  decodeAndGenerate(decodePath, { job, grid, crop, ticket, imagePath }) {
    // 通过离屏 canvas 拿到 ImageData，全程本地处理，不上传
    const query = wx.createSelectorQuery();
    query.select('#hidden-canvas').fields({ node: true, size: true }).exec((res) => {
      if (ticket !== this.genTicket) return; // 过期回调，丢弃
      const canvas = res[0] && res[0].node;
      console.log('[index] exec 返回：canvas=', canvas ? 'ok' : 'null',
        'size=', res[0] ? `${res[0].width}x${res[0].height}` : 'n/a',
        'path=', decodePath);
      if (!canvas) {
        this.clearGenTimeout();
        console.error('[index] hidden-canvas 查询失败：', JSON.stringify(res[0] || null));
        this.setData({ generating: false });
        wx.showToast({ title: '画布初始化失败，请重试', icon: 'none' });
        return;
      }
      const img = canvas.createImage();
      console.log('[index] 开始解码：', decodePath);
      img.onload = () => {
        if (ticket !== this.genTicket) return; // 过期回调（如超时后晚到），丢弃
        this.clearGenTimeout();
        console.log('[index] 解码完成：', img.width + 'x' + img.height);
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
          this.clearGenTimeout();
          console.error('[index] 读取像素失败：', err);
          this.setData({ generating: false });
          wx.showToast({ title: '读取像素失败', icon: 'none' });
          return;
        }
        const chart = generateChart(
          { width: w, height: h, data: imageData.data },
          PALETTE_DEMO,
          { grid, crop: crop ? scaleCrop(crop, w / img.width) : null }
        );
        // 写入生成结果：result 页 onLoad 读 job.chart（此前缺失，结果页拿不到数据）
        job.chart = chart;
        job.sourcePath = imagePath;
        this.setData({ generating: false });
        wx.navigateTo({ url: '/pages/result/result' });
      };
      img.onerror = () => {
        if (ticket !== this.genTicket) return; // 过期回调，丢弃
        this.clearGenTimeout();
        console.error('[index] 图片解码失败：', decodePath);
        this.setData({ generating: false });
        wx.showToast({ title: '图片无法识别，请换一张或重新选择', icon: 'none' });
      };
      img.src = decodePath;
    });
  },

  /** 清除生成超时定时器（成功/失败路径均需调用，避免误触发兜底提示） */
  clearGenTimeout() {
    if (this.genTimeout) {
      clearTimeout(this.genTimeout);
      this.genTimeout = null;
    }
  },
});
