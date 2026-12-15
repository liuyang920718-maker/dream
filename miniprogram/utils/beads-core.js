/**
 * 拼豆图纸核心算法（纯函数，与 UI 无关）
 *
 * 设计目标：
 *  - 同一输入（ImageData + 尺寸 + 色卡 + 参数）永远得到同一输出（可复现）
 *  - 覆盖：缩放采样、网格映射、固定色卡匹配、逐色数量统计
 *  - 无外部依赖，浏览器小程序 / Node 测试环境通用
 */

/**
 * 固定 16 色演示色卡。
 * 注意：与浏览器原型同为 16 色演示卡，但具体色值不同（演示用途）；
 * 阶段 4 将统一替换为实体品牌色卡，色号尚未对应实物。
 */
const PALETTE_DEMO = [
  { code: 'P01', name: '雪白', r: 248, g: 248, b: 248 },
  { code: 'P02', name: '奶油', r: 255, g: 244, b: 194 },
  { code: 'P03', name: '柠檬黄', r: 247, g: 224, b: 45 },
  { code: 'P04', name: '橙黄', r: 255, g: 166, b: 45 },
  { code: 'P05', name: '橘红', r: 242, g: 89, b: 30 },
  { code: 'P06', name: '莓红', r: 194, g: 24, b: 59 },
  { code: 'P07', name: '正红', r: 235, g: 41, b: 76 },
  { code: 'P08', name: '粉樱', r: 249, g: 158, b: 178 },
  { code: 'P09', name: '浅棕', r: 178, g: 118, b: 87 },
  { code: 'P10', name: '深棕', r: 115, g: 67, b: 41 },
  { code: 'P11', name: '松绿', r: 85, g: 161, b: 74 },
  { code: 'P12', name: '墨绿', r: 38, g: 92, b: 45 },
  { code: 'P13', name: '湖蓝', r: 68, g: 174, b: 227 },
  { code: 'P14', name: '深蓝', r: 35, g: 68, b: 155 },
  { code: 'P15', name: '浅灰', r: 167, g: 169, b: 172 },
  { code: 'P16', name: '炭黑', r: 38, g: 40, b: 43 },
];

/**
 * 网格映射：把一张 (width × height) 的图像数据映射为网格。
 * 与已验证原型一致，以【长边】对齐目标格数（保留全图 · 长边为准）：
 * 例：80×40 图选 32 格 → 32×16 格、共 512 颗。
 * 若传入 crop（裁剪区域 {x, y, width, height}，图像坐标系），则只对裁剪区
 * 做长边对齐映射（对应原型的裁剪后生成；crop 越界时自动夹紧修正）。
 * 每格在源图对应矩形区域内取 8×8 均匀采样点求均值，
 * 透明区域按白底计入（alpha < 128 视为透明）。
 *
 * @param {object} img { width, height, data: Uint8ClampedArray(RGBA) }
 * @param {object} opts { grid: 目标长边格数, transparentToWhite: 默认 true,
 *                       crop: {x, y, width, height} 可选 }
 * @returns {{cols: number, rows: number, cells: Array<{r,g,b}>}}
 */
function mapToGrid(img, opts) {
  const grid = (opts && opts.grid) || 32;
  const transparentToWhite = !opts || opts.transparentToWhite !== false;
  let { width, height, data } = img;
  let offsetX = 0;
  let offsetY = 0;
  if (opts && opts.crop) {
    // 裁剪区域夹紧到图像范围内，尺寸至少 1 像素
    const c = opts.crop;
    const imgW = img.width;
    const imgH = img.height;
    let cw = Math.max(1, Math.round(c.width || imgW));
    let ch = Math.max(1, Math.round(c.height || imgH));
    cw = Math.min(cw, imgW);
    ch = Math.min(ch, imgH);
    offsetX = Math.max(0, Math.min(imgW - cw, Math.round(c.x || 0)));
    offsetY = Math.max(0, Math.min(imgH - ch, Math.round(c.y || 0)));
    // 坐标系平移到裁剪区（不复制像素，采样时加偏移）
    width = cw;
    height = ch;
  }
  const scale = Math.max(width, height) / grid; // 长边对齐格数（与原型一致）
  const cols = Math.max(1, Math.round(width / scale));
  const rows = Math.max(1, Math.round(height / scale));
  const SAMPLE = 8;
  const cells = [];
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      let r = 0, g = 0, b = 0, n = 0;
      const x0 = Math.floor(gx * scale);
      const y0 = Math.floor(gy * scale);
      const cw = Math.max(1, Math.round((gx + 1) * scale) - x0);
      const ch = Math.max(1, Math.round((gy + 1) * scale) - y0);
      for (let sy = 0; sy < SAMPLE; sy++) {
        for (let sx = 0; sx < SAMPLE; sx++) {
          const px = Math.min(width - 1, x0 + Math.floor(((sx + 0.5) / SAMPLE) * cw));
          const py = Math.min(height - 1, y0 + Math.floor(((sy + 0.5) / SAMPLE) * ch));
          const i = ((offsetY + py) * img.width + (offsetX + px)) * 4;
          const a = data[i + 3];
          if (a < 128) {
            if (transparentToWhite) { r += 255; g += 255; b += 255; n++; }
            continue;
          }
          // 若像素半透明，与白色合成（简化处理，结果确定性）
          const alpha = a / 255;
          r += data[i] * alpha + 255 * (1 - alpha);
          g += data[i + 1] * alpha + 255 * (1 - alpha);
          b += data[i + 2] * alpha + 255 * (1 - alpha);
          n++;
        }
      }
      cells.push(n > 0
        ? { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) }
        : { r: 255, g: 255, b: 255 });
    }
  }
  return { cols, rows, cells };
}

/**
 * 色卡匹配：为每个网格颜色找 RGB 欧氏距离最近的色卡颜色。
 * @param {Array<{r,g,b}>} cells
 * @param {Array<{code,name,r,g,b}>} palette
 * @returns {Array<string>} 与 cells 等长的色号数组
 */
function matchPalette(cells, palette) {
  return cells.map((c) => {
    let best = palette[0];
    let bestD = Infinity;
    for (const p of palette) {
      const dr = c.r - p.r, dg = c.g - p.g, db = c.b - p.b;
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) { bestD = d; best = p; }
    }
    return best.code;
  });
}

/**
 * 统计：逐色数量 + 总豆数。
 * @param {Array<string>} codes
 * @param {Array<{code,name,r,g,b}>} palette
 */
function countBeads(codes, palette) {
  const byCode = {};
  for (const p of palette) byCode[p.code] = { code: p.code, name: p.name, count: 0, r: p.r, g: p.g, b: p.b };
  for (const c of codes) byCode[c].count++;
  const counts = Object.values(byCode).filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  const total = codes.length;
  return { counts, total };
}

/**
 * 一步式生成：网格映射 → 色卡匹配 → 统计。
 * @returns {{cols, rows, gridCodes, counts, total, params}}
 */
function generateChart(img, palette, opts) {
  const grid = (opts && opts.grid) || 32;
  const pal = palette || PALETTE_DEMO;
  const g = mapToGrid(img, { grid, crop: opts && opts.crop });
  const gridCodes = matchPalette(g.cells, pal);
  const { counts, total } = countBeads(gridCodes, pal);
  return {
    cols: g.cols,
    rows: g.rows,
    gridCodes,
    counts,
    total,
    params: {
      grid,
      paletteId: (opts && opts.paletteId) || 'demo16',
      crop: opts && opts.crop ? { ...opts.crop } : null,
    },
  };
}

module.exports = {
  PALETTE_DEMO,
  mapToGrid,
  matchPalette,
  countBeads,
  generateChart,
};
