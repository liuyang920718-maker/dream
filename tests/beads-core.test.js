/**
 * 拼豆核心算法可复现性测试（Node 环境）
 * 用法：node tests/beads-core.test.js
 * 全部通过输出 "ALL PASS"；任一失败进程以非 0 退出。
 */
const path = require('path');
const { PALETTE_DEMO, mapToGrid, matchPalette, countBeads, generateChart } =
  require(path.join(__dirname, '..', 'miniprogram', 'utils', 'beads-core.js'));

let failed = 0;
function check(name, cond, detail) {
  if (cond) {
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name}${detail ? ' — ' + detail : ''}`);
  }
}

/** 生成确定性合成图：上红下蓝的 64×64 图 */
function synthImage() {
  const w = 64, h = 64;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (y < h / 2) { data[i] = 235; data[i + 1] = 41; data[i + 2] = 76; } // 正红
      else { data[i] = 35; data[i + 1] = 68; data[i + 2] = 155; } // 深蓝
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

/** 透明 + 半透明混合图 */
function synthTransparentImage() {
  const w = 32, h = 32;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = 85; data[i + 1] = 161; data[i + 2] = 74; // 松绿
      data[i + 3] = y < h / 2 ? 0 : 255; // 上半透明，下半不透明
    }
  }
  return { width: w, height: h, data };
}

// 1. 网格映射：尺寸与数量（长边对齐：与已验证原型一致）
const img = synthImage();
const g32 = mapToGrid(img, { grid: 32 });
check('32格映射为 32×32', g32.cols === 32 && g32.rows === 32, `${g32.cols}×${g32.rows}`);
check('32格映射共 1024 格', g32.cells.length === 1024, String(g32.cells.length));

const g16 = mapToGrid(img, { grid: 16 });
check('16格映射为 16×16', g16.cols === 16 && g16.rows === 16 && g16.cells.length === 256);

// 2. 色卡匹配：上半格应接近正红、下半接近深蓝
const codes = matchPalette(g32.cells, PALETTE_DEMO);
const upper = codes.slice(0, 512);
const lower = codes.slice(512);
check('上半全部匹配 P07 正红', upper.every((c) => c === 'P07'), upper.filter((c) => c !== 'P07').length + ' 个异常');
check('下半全部匹配 P14 深蓝', lower.every((c) => c === 'P14'), lower.filter((c) => c !== 'P14').length + ' 个异常');

// 3. 统计：正红 512 + 深蓝 512 = 1024
const stat = countBeads(codes, PALETTE_DEMO);
check('总豆数 1024', stat.total === 1024, String(stat.total));
const p07 = stat.counts.find((c) => c.code === 'P07');
const p14 = stat.counts.find((c) => c.code === 'P14');
check('P07 正红 512 颗', p07 && p07.count === 512, p07 ? String(p07.count) : 'missing');
check('P14 深蓝 512 颗', p14 && p14.count === 512, p14 ? String(p14.count) : 'missing');
check('统计仅含 2 种颜色', stat.counts.length === 2, String(stat.counts.length));

// 4. 可复现性：同一输入连续生成 5 次结果完全一致
let reproducible = true;
const first = JSON.stringify(generateChart(img, PALETTE_DEMO, { grid: 32 }));
for (let i = 0; i < 5; i++) {
  if (JSON.stringify(generateChart(img, PALETTE_DEMO, { grid: 32 })) !== first) reproducible = false;
}
check('同输入 5 次生成逐格一致', reproducible);

// 5. 透明处理：上半按白底计入
const tImg = synthTransparentImage();
const tChart = generateChart(tImg, PALETTE_DEMO, { grid: 16 });
check('透明图 16×16 共 256 颗', tChart.total === 256, String(tChart.total));
const tWhite = tChart.counts.find((c) => c.code === 'P01');
const tGreen = tChart.counts.find((c) => c.code === 'P11');
check('透明区按雪白 P01 计 128 颗', tWhite && tWhite.count === 128, tWhite ? String(tWhite.count) : 'missing');
check('不透明松绿 P11 计 128 颗', tGreen && tGreen.count === 128, tGreen ? String(tGreen.count) : 'missing');

// 6. 非正方形（长边对齐，与原型一致）：80×40 图选 32 格 → 32×16、512 颗
const rect = { width: 80, height: 40, data: (() => {
  const d = new Uint8ClampedArray(80 * 40 * 4);
  for (let i = 0; i < d.length; i += 4) { d[i] = 85; d[i + 1] = 161; d[i + 2] = 74; d[i + 3] = 255; }
  return d;
})() };
const rChart = generateChart(rect, PALETTE_DEMO, { grid: 32 });
check('80×40 图选 32 格映射为 32×16（长边对齐）', rChart.cols === 32 && rChart.rows === 16, `${rChart.cols}×${rChart.rows}`);
check('80×40 图选 32 格总豆数 512', rChart.total === 512, String(rChart.total));
check('非正方形全为 P11', rChart.gridCodes.every((c) => c === 'P11'));

// 6b. 竖图：40×80 图选 16 格 → 8×16
const rectV = { width: 40, height: 80, data: rect.data };
const vChart = generateChart(rectV, PALETTE_DEMO, { grid: 16 });
check('40×80 竖图选 16 格映射为 8×16', vChart.cols === 8 && vChart.rows === 16, `${vChart.cols}×${vChart.rows}`);
check('竖图总豆数 128', vChart.total === 128, String(vChart.total));

// 7. 参数记录：生成结果带参数，便于复现
check('结果记录 grid 参数', first.includes('"grid":32'));

// 8. 裁剪区域（阶段 3.1）：只对裁剪区做长边对齐映射
// 8.1 全图 crop 等价于不传 crop
const cropFull = generateChart(rect, PALETTE_DEMO, { grid: 32, crop: { x: 0, y: 0, width: 80, height: 40 } });
const noCrop = generateChart(rect, PALETTE_DEMO, { grid: 32 });
check('全图 crop 与不传 crop 等价', JSON.stringify(cropFull.gridCodes) === JSON.stringify(noCrop.gridCodes) && cropFull.total === noCrop.total);

// 8.2 裁左半：40×40 区域选 16 格 → 16×16、256 颗
const leftImg = { width: 80, height: 40, data: (() => {
  const d = new Uint8ClampedArray(80 * 40 * 4);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 80; x++) {
    const i = (y * 80 + x) * 4;
    if (x < 40) { d[i] = 194; d[i + 1] = 24; d[i + 2] = 59; } // 莓红 P06
    else { d[i] = 85; d[i + 1] = 161; d[i + 2] = 74; } // 松绿 P11
    d[i + 3] = 255;
  }
  return d;
})() };
const leftChart = generateChart(leftImg, PALETTE_DEMO, { grid: 16, crop: { x: 0, y: 0, width: 40, height: 40 } });
check('裁剪左半 40×40 选 16 格 → 16×16', leftChart.cols === 16 && leftChart.rows === 16, `${leftChart.cols}×${leftChart.rows}`);
check('裁剪左半总豆数 256', leftChart.total === 256, String(leftChart.total));
check('裁剪区全为莓红 P06', leftChart.gridCodes.every((c) => c === 'P06'), leftChart.counts.map((c) => c.code + ':' + c.count).join(','));

// 8.3 裁剪可复现
let cropRepro = true;
const cropFirst = JSON.stringify(generateChart(leftImg, PALETTE_DEMO, { grid: 16, crop: { x: 0, y: 0, width: 40, height: 40 } }));
for (let i = 0; i < 5; i++) {
  if (JSON.stringify(generateChart(leftImg, PALETTE_DEMO, { grid: 16, crop: { x: 0, y: 0, width: 40, height: 40 } })) !== cropFirst) cropRepro = false;
}
check('裁剪同输入 5 次逐格一致', cropRepro);

// 8.4 crop 越界自动夹紧：x 超出图像宽度时夹到右边界，不崩溃
const clamped = generateChart(leftImg, PALETTE_DEMO, { grid: 16, crop: { x: 70, y: 0, width: 40, height: 40 } });
check('crop 越界夹紧后仍生成 16×16', clamped.cols === 16 && clamped.rows === 16, `${clamped.cols}×${clamped.rows}`);
check('夹紧后裁剪区全为松绿 P11', clamped.gridCodes.every((c) => c === 'P11'));

// 8.5 参数记录包含 crop
check('结果记录 crop 参数', JSON.stringify(leftChart.params).includes('"crop"'));

// 9. 非正方形裁区（PR #3 审查建议固化）：40×20 裁区选 16 格 → 16×8、128 颗
const wideCrop = generateChart(leftImg, PALETTE_DEMO, { grid: 16, crop: { x: 0, y: 0, width: 40, height: 20 } });
check('非正方形裁区 40×20 选 16 格 → 16×8', wideCrop.cols === 16 && wideCrop.rows === 8, `${wideCrop.cols}×${wideCrop.rows}`);
check('非正方形裁区总豆数 128', wideCrop.total === 128, String(wideCrop.total));
check('非正方形裁区全为莓红 P06', wideCrop.gridCodes.every((c) => c === 'P06'));

// 10. crop 尺寸超界夹紧（PR #3 审查建议固化）：width 999 超图像宽 80，夹紧后不崩溃、结果正确
const oversizeCrop = generateChart(leftImg, PALETTE_DEMO, { grid: 16, crop: { x: 0, y: 0, width: 999, height: 999 } });
check('crop 尺寸超界夹紧后仍生成 16×8', oversizeCrop.cols === 16 && oversizeCrop.rows === 8, `${oversizeCrop.cols}×${oversizeCrop.rows}`);
check('crop 超界夹紧后总豆数 128', oversizeCrop.total === 128, String(oversizeCrop.total));
check('crop 超界夹紧后左半为莓红右半为松绿', oversizeCrop.counts.length === 2 && oversizeCrop.counts.some((c) => c.code === 'P06') && oversizeCrop.counts.some((c) => c.code === 'P11'), oversizeCrop.counts.map((c) => c.code + ':' + c.count).join(','));

if (failed > 0) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log('ALL PASS');
