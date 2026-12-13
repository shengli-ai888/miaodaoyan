#!/usr/bin/env node
'use strict';
/**
 * 秒导演 · 开源版
 * 传几张照片，出一条带字幕、配音、转场的短视频。
 *
 * 用法：
 *   node make-video.js <照片文件夹> --key sk-xxxx
 *
 * 例：
 *   node make-video.js ./media --key sk-xxxx
 *   node make-video.js ./media --key sk-xxxx --product 寿山石手串 --brand 某某斋
 *   node make-video.js ./media --lines "寿山石手串|一珠一色 颗颗不同|福运常在"
 *   node make-video.js ./media --voice 我的录音.m4a
 *
 * 说明：不写 --lines 就用 AI 自动写文案（需要 DeepSeek Key）；
 *       不写 --voice 就用微软 TTS 免费配音；全部在本机跑，ffmpeg 已内置。
 */
const fs = require('fs');
const path = require('path');

function die(msg) { console.error('\n[出错了] ' + msg + '\n'); process.exit(1); }

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = (argv[i + 1] && !argv[i + 1].startsWith('--')) ? argv[++i] : '1';
      args[k] = v;
    } else args._.push(a);
  }
  return args;
}

function loadKey(args) {
  if (args.key) return String(args.key).trim();
  if (process.env.DS_KEY) return String(process.env.DS_KEY).trim();
  const local = path.join(__dirname, 'config.local.json');
  if (fs.existsSync(local)) {
    try {
      const c = JSON.parse(fs.readFileSync(local, 'utf8'));
      if (c.DS_KEY) return String(c.DS_KEY).trim();
    } catch (e) {}
  }
  return '';
}

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const mediaDir = path.resolve(args._[0] || './media');
  if (!fs.existsSync(mediaDir)) {
    console.log('\n用法：node make-video.js <照片文件夹> --key sk-xxxx');
    console.log('  先在文件夹里放 2~10 张照片（jpg / png / webp 都行），再跑这条命令。\n');
    die('找不到文件夹：' + mediaDir);
  }

  const lines = args.lines ? String(args.lines).split(/[|｜]/).map(s => s.trim()).filter(Boolean) : null;
  const key = loadKey(args);
  if (!lines && !key) {
    die('没给文案，也没给 DeepSeek Key。\n' +
        '  要么加 --key sk-xxxx（去 platform.deepseek.com 申请，10 块钱能出很多条）\n' +
        '  要么自己写文案：--lines "第一句|第二句|第三句"');
  }
  if (!lines && !args.voice && !key) die('自动写文案需要 --key');

  const cfg = {
    key,
    product: args.product || path.basename(mediaDir),
    brand: args.brand || '',
    features: args.features || '',
    mediaDir,
    outDir: path.resolve(args.out || path.join(mediaDir, 'output')),
    style: args.style || 'ad',
    aspect: args.aspect === '169' ? '169' : '916',
    lines: lines || undefined,
    voice: args.voice ? 'own' : undefined,
    audioFile: args.voice ? path.resolve(args.voice) : undefined,
  };

  console.log('\n秒导演 · 开拍');
  console.log(' 素材：' + mediaDir);
  console.log(' 画幅：' + (cfg.aspect === '169' ? '横屏 1920x1080' : '竖屏 1080x1920'));
  console.log(' 输出：' + cfg.outDir + '\n');

  const t0 = Date.now();
  const pipeline = require('./lib/pipeline');
  const results = await pipeline.runJob(cfg, (m) => console.log(' · ' + m));

  const final = path.join(cfg.outDir, 'run1', 'final.mp4');
  const sizes = results.map(r => r.total).filter(Boolean);
  const sec = Math.round(Math.max.apply(null, sizes.concat(0)));
  console.log('\n✅ 出片完成：' + final);
  console.log('   时长约 ' + sec + ' 秒，耗时 ' + Math.round((Date.now() - t0) / 1000) + ' 秒');
  if (results[0] && results[0].lines && results[0].lines.length) {
    console.log('   文案：' + results[0].lines.join(' / '));
  }
  console.log('\n想要更精细的成片（4K、精修、多版本）？README 里有联系方式。\n');
})().catch(e => die(String((e && e.message) || e)));
