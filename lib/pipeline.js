'use strict';
const fs = require('fs');
const path = require('path');
const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch (e) {}
const { spawnSync } = require('child_process');
const FF = process.env.FFMPEG_PATH || require('ffmpeg-static');
const FONT = process.env.MD_FONT || 'Microsoft YaHei';
const voiceTts = require('./tts');

// 2026-11-19：配音改微软（更好听），style 名和声音见 tts.js
const STYLES = {
  ad:      { rate: 0,   pitch: 0,  altRate: -6,  altPitch: -4, lastRate: -12, lastPitch: -8 },
  female:  { rate: -4,  pitch: 2,  altRate: -10, altPitch: -2, lastRate: -16, lastPitch: -6 },
  recite:  { rate: -12, pitch: -6, altRate: -12, altPitch: -6, lastRate: -20, lastPitch: -10 },
  steady:  { rate: 0,   pitch: -6, altRate: 0,   altPitch: -6, lastRate: -10, lastPitch: -10 },
  young:   { rate: -4,  pitch: -2, altRate: -8,  altPitch: -2, lastRate: -12, lastPitch: -8 },
  dongbei: { rate: 0,   pitch: 0,  altRate: -4,  altPitch: -2, lastRate: -8,  lastPitch: -4 },
};
const XFADE = 0.3;
const PAD_BEFORE = 0.4;
const PAD_AFTER = 0.4;
const BGM = path.join(__dirname, 'assets', 'bgm.wav');
const BG_PANEL = path.join(__dirname, 'assets', 'bg_su.png');
const IMG_RE = /\.(jpe?g|png|webp|bmp)$/i;
const VID_RE = /\.(mp4|mov|m4v|avi)$/i;
const AUD_RE = /\.(mp3|wav|m4a|aac|ogg|flac|amr|wma|opus|webm|3gp)$/i;

// 2026-11-23：画幅支持。916=竖屏（抖音/视频号），169=横屏（网站/视频号横版）
const ASPECTS = {
  '916': { w: 1080, h: 1920, font: 78, marginV: 430, marginLR: 60 },
  '169': { w: 1920, h: 1080, font: 64, marginV: 120, marginLR: 120 },
};
function aspectOf(a) { return ASPECTS[a === '169' ? '169' : '916']; }
// 2026-11-23 力哥：字幕一行放不下就自动换行，不许顶出屏幕外
function subMaxChars(A) {
  const fit = Math.floor((A.w - 2 * A.marginLR) / A.font); // 按字宽算一行最多几个字
  return Math.min(16, Math.max(8, fit));                   // 竖屏约12字，横屏最多16字
}
function wrapSub(text, maxChars) {
  let rest = String(text || '').trim();
  if (!rest) return rest;
  const out = [];
  while (rest.length > maxChars) {
    let cut = maxChars;
    const win = rest.slice(0, maxChars + 1);
    const m = win.match(/.*[，。！？；：、,.!?;:]/); // 尽量断在标点后面
    if (m && m[0].length >= Math.ceil(maxChars * 0.6)) cut = m[0].length;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  out.push(rest);
  return out.join('\\N');
}

function run(args, opts = {}) {
  const r = spawnSync(FF, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) throw new Error('ffmpeg failed (exit ' + r.status + (r.signal ? ', signal ' + r.signal : '') + '): ' + (r.stderr || '').slice(-800));
  return r;
}

function duration(file) {
  const r = spawnSync(FF, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const m = /Duration:\s+(\d+):(\d+):(\d+\.\d+)/.exec(r.stderr || '');
  if (!m) throw new Error('no duration: ' + file);
  return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
}

function dims(file) {
  const r = spawnSync(FF, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const m = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(r.stderr || '');
  if (!m) return null;
  return { w: +m[1], h: +m[2] };
}

function makePoster(video, dir) {
  try {
    run(['-y', '-loglevel', 'error', '-i', video, '-frames:v', '1', '-q:v', '3', path.join(dir, 'poster.jpg')]);
  } catch (e) {}
}

function makePreview(video, dir) {
  try {
    run(['-y', '-loglevel', 'error', '-i', video,
      '-vf', 'scale=640:-2', '-c:v', 'libx264', '-crf', '28', '-maxrate', '700k', '-bufsize', '1400k',
      '-preset', 'veryfast', '-c:a', 'copy', '-movflags', '+faststart', path.join(dir, 'preview.mp4')]);
    return fs.existsSync(path.join(dir, 'preview.mp4'));
  } catch (e) { return false; }
}

// 力哥 2026-11-19：照片播放顺序 = 上传顺序（media/order.json 由服务端按上传先后写）
function scanMedia(dir) {
  const all = fs.readdirSync(dir).filter((f) => (IMG_RE.test(f) || VID_RE.test(f) || AUD_RE.test(f)) && !/\.thumb\.(jpg|jpeg|png)$/i.test(f) && !f.startsWith('.'));
  let ordered = [];
  try {
    const o = JSON.parse(fs.readFileSync(path.join(dir, 'order.json'), 'utf8'));
    if (Array.isArray(o)) ordered = o.map((s) => path.basename(String(s)));
  } catch (e) {}
  const files = ordered.filter((f) => all.includes(f));
  all.filter((f) => !files.includes(f)).sort((a, b) => a.localeCompare(b)).forEach((f) => files.push(f));
  return {
    images: files.filter((f) => IMG_RE.test(f)).map((f) => path.join(dir, f)),
    videos: files.filter((f) => VID_RE.test(f)).map((f) => path.join(dir, f)),
    audios: files.filter((f) => AUD_RE.test(f)).map((f) => path.join(dir, f)),
  };
}

// 镜头顺序 = 上传顺序；视频放在最后几个镜头（开头永远留照片）
function planOrders(media, count) {
  const imgs = media.images;
  const vids = media.videos;
  if (!imgs.length) throw new Error('至少要有照片（支持 jpg / png / webp）');
  const arr = [];
  for (let i = 0; i < count; i++) arr.push(imgs[i % imgs.length]);
  const maxVid = Math.min(vids.length, Math.max(0, count - 1));
  for (let k = 0; k < maxVid; k++) arr[count - 1 - k] = vids[vids.length - 1 - k];
  return [arr];
}

function typeOf(file) {
  return IMG_RE.test(file) ? 'image' : 'video';
}

// 力哥 2026-11-19：照片全用上、按上传顺序；一句可以铺多张，每张至少露 0.6 秒
const MIN_SHOW = 0.6;
function groupForLines(items, segDur) {
  const n = segDur.length;
  const total = segDur.reduce((a, b) => a + b, 0);
  const cap = Math.max(n, Math.min(items.length, Math.floor(total / MIN_SHOW)));
  // 素材太多放不下时，均匀抽（第一张和最后一张一定保留），不是只取前几张
  let use = items;
  if (items.length > cap) {
    use = [];
    for (let k = 0; k < cap; k++) {
      use.push(items[Math.round(k * (items.length - 1) / Math.max(1, cap - 1))]);
    }
  }
  const groups = [];
  let prev = 0;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += segDur[i];
    let end = i === n - 1 ? use.length : Math.round(use.length * acc / total);
    if (end < prev + 1) end = prev + 1;
    if (end > use.length) end = use.length;
    groups.push(use.slice(prev, end));
    prev = end;
  }
  if (prev < use.length) groups[n - 1] = groups[n - 1].concat(use.slice(prev));
  return groups;
}

function buildBrief({ product, brand, features }, n) {
  const shotN = n || 5;
  const seq = shotN === 5
    ? '标题 → 细节一 → 细节二 → 使用场景 → 品牌落款'
    : `标题 → 依次展开内容（共 ${shotN - 2} 句）→ 品牌落款`;
  return `产品：${product}，${brand || product}出品。
可见特征：${features}。
硬要求：只写看得见的事实；不写招财、辟邪、养生等功效；不写"几十年老店"之类无法确认的话。
请写 1 条短视频口播，共 ${shotN} 句，对应 ${shotN} 个镜头，顺序是：${seq}。
每句不超过 16 个汉字，口语，不要标点符号，不要引号。
只返回 JSON 数组，形如 ["寿山石手串","一珠一色 颗颗不同"]，必须 ${shotN} 句。`;
}

function normalizeLines(data) {
  return data.map((lines) => lines.map((s) => String(s).replace(/[{}]/g, '').trim()).filter(Boolean));
}

async function writeScriptOnce(cfg, shotN) {
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key },
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: buildBrief(cfg, shotN) }],
      temperature: 0.8,
      max_tokens: Math.max(500, shotN * 70),
    }),
  });
  const j = await res.json();
  if (!j.choices) throw new Error('文案接口返回异常：' + JSON.stringify(j).slice(0, 300));
  const text = j.choices[0].message.content.trim();
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) throw new Error('模型没返回 JSON: ' + text);
  return JSON.parse(m[0]);
}

async function writeScript(cfg, n) {
  const shotN = n || 5;
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const data = await writeScriptOnce(cfg, shotN);
    last = data;
    if (Array.isArray(data) && Array.isArray(data[0]) && Array.isArray(data[1])) last = data[0];
    if (Array.isArray(last) && last.length >= 2 && last.length === shotN) {
      return [normalizeLines([last])[0]];
    }
  }
  if (Array.isArray(last) && last.length >= 2 && last.length <= 20) {
    return [normalizeLines([last])[0]];
  }
  throw new Error('文案句数不对: ' + JSON.stringify(last).slice(0, 200));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 一句配音（微软优先，失败自动退回阿里云，见 tts.js）
async function tts(text, outFile, prosody, style) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await voiceTts.synth({
        text,
        outFile,
        style: style || 'ad',
        ratePct: prosody ? prosody.rate : 0,
        pitchHz: prosody ? prosody.pitch : 0,
      });
      if (r.engine === 'aliyun') console.log('[tts] 微软没连上，这条用阿里云：' + text.slice(0, 12));
      return r;
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await sleep(1200 * (attempt + 1) + Math.random() * 500);
    }
  }
  const msg = String((lastErr && lastErr.message) || lastErr);
  throw new Error('配音没出来，稍后再点一次出片即可（失败不扣积分）：' + msg.slice(0, 120));
}

function silence(sec, outFile) {
  run(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
    `anullsrc=r=24000:cl=mono`, '-t', String(sec), '-c:a', 'pcm_s16le', outFile]);
}

const MID_MOVES = ['pull', 'panR', 'tiltD', 'panL'];

function choreography(n) {
  const moves = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) moves.push('pushFast');
    else if (i === n - 1) moves.push('sweepIn');
    else moves.push(MID_MOVES[(i - 1) % MID_MOVES.length]);
  }
  return moves;
}

function motion(move, d) {
  const centerX = 'iw/2-(iw/zoom/2)';
  const centerY = 'ih/2-(ih/zoom/2)';
  const panZoom = '1.05';              // 2026-11-23：摇移幅度从 8% 收到 5%，别把画面切掉
  const slow = (0.06 / d).toFixed(8);
  switch (move) {
    case 'pushFast':
      return { z: `min(1+${(0.12 / d).toFixed(8)}*on,1.12)`, x: centerX, y: centerY };
    case 'sweepIn':
      return { z: `min(1+${(0.15 / (d * 0.6)).toFixed(8)}*on,1.15)`, x: centerX, y: centerY };
    case 'sweepOut':
      return { z: `max(1.15-${(0.15 / (d * 0.6)).toFixed(8)}*max(on-${Math.round(d * 0.4)},0),1)`, x: centerX, y: centerY };
    case 'pull':
      return { z: `max(1.06-${slow}*on,1)`, x: centerX, y: centerY };
    case 'panR':
      return { z: panZoom, x: `(iw-iw/zoom)*on/${d}`, y: centerY };
    case 'panL':
      return { z: panZoom, x: `(iw-iw/zoom)*(1-on/${d})`, y: centerY };
    case 'tiltD':
      return { z: panZoom, x: centerX, y: `(ih-ih/zoom)*on/${d}` };
    case 'tiltU':
      return { z: panZoom, x: centerX, y: `(ih-ih/zoom)*(1-on/${d})` };
    default:
      return { z: `min(1+${(0.08 / d).toFixed(8)}*on,1.08)`, x: centerX, y: centerY };
  }
}

// 2026-11-23 力哥：照片不摇不移，只做很轻的推/拉（最多 6%），整页表格、单据不会被切掉一半
function imageMotion(move, d) {
  const centerX = 'iw/2-(iw/zoom/2)';
  const centerY = 'ih/2-(ih/zoom/2)';
  const back = move === 'pull' || move === 'sweepOut';
  return back
    ? { z: `max(1.06-${(0.06 / d).toFixed(8)}*on,1)`, x: centerX, y: centerY }
    : { z: `min(1+${(0.06 / d).toFixed(8)}*on,1.06)`, x: centerX, y: centerY };
}

function videoSeg(file, type, seconds, outFile, move, aspect) {
  const A = aspectOf(aspect);
  const W = A.w, H = A.h;
  const d = Math.max(2, Math.round(seconds * 30));
  const dm = dims(file);
  const srcAspect = dm && dm.h ? dm.w / dm.h : W / H;
  const dstAspect = W / H;
  const mismatch = Math.max(srcAspect / dstAspect, dstAspect / srcAspect);
  // 2026-11-23 力哥：素材比例跟画幅差得多（横片进竖屏、方图、整页表格）→ 整幅显示 + 同源模糊底，不裁边
  // 照片阈值 1.2、视频 1.35；照片不摇不移，只轻推拉
  const fit = mismatch >= (type === 'image' ? 1.2 : 1.35);
  const m = fit
    ? { z: '1', x: 'iw/2-(iw/zoom/2)', y: 'ih/2-(ih/zoom/2)' }
    : (type === 'image' ? imageMotion(move, d) : motion(move, d));
  const bgFit = `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},boxblur=10:2,eq=brightness=-0.12:saturation=1.05`;
  const fgFit = `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
  const fgCover = `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}`;
  if (type === 'image') {
    // 2026-11-23：整幅模式不再放大 2 倍、不走 zoompan（静态画面用不上），服务器只有 1.8G 内存，别把 ffmpeg 撑死
    const vf = fit
      ? `[0:v]split=2[sb][sf];[sb]${bgFit}[bg];[sf]${fgFit}[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,scale=${W}:${H}:flags=lanczos,fps=30`
      : `[0:v]${fgCover},scale=${Math.round(W * 1.25)}:${Math.round(H * 1.25)}:flags=lanczos,zoompan=z='${m.z}':x='${m.x}':y='${m.y}':d=${d}:s=${W}x${H}:fps=30`;
    // 单张图必须循环成视频流：整幅模式没有 zoompan 了，不循环会出 0 帧的空片
    run(['-y', '-loglevel', 'error', '-loop', '1', '-i', file, '-filter_complex',
      `${vf},setsar=1,format=yuv420p[v]`,
      '-map', '[v]', '-t', String(seconds), '-an',
      '-c:v', 'libx264', '-crf', '18', '-preset', 'ultrafast', outFile]);
  } else {
    const vf = fit
      ? `[0:v]split=2[sb][sf];[sb]${bgFit}[bg];[sf]${fgFit}[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,fps=30,scale=${W}:${H}:flags=lanczos`
      : `[0:v]${fgCover},fps=30,scale=${Math.round(W * 1.25)}:${Math.round(H * 1.25)}:flags=lanczos,zoompan=z='${m.z}':x='${m.x}':y='${m.y}':d=1:s=${W}x${H}:fps=30`;
    run(['-y', '-loglevel', 'error', '-stream_loop', '-1', '-i', file, '-filter_complex',
      `${vf},setsar=1,format=yuv420p[v]`,
      '-map', '[v]', '-t', String(seconds), '-an',
      '-c:v', 'libx264', '-crf', '18', '-preset', 'ultrafast', outFile]);
  }
}

const XCHUNK = 4;

// 分段合成：每轮最多 4 段一起解码，避免小内存机器 OOM（11 段同时解码会吃 1.5G 内存）
function xfadeStage(files, durs, outFile) {
  const inputs = [];
  files.forEach((f) => inputs.push('-i', f));
  let chain = '';
  for (let i = 1; i < files.length; i++) {
    const offset = durs.slice(0, i).reduce((a, b) => a + b, 0) - XFADE * i;
    chain += `${i === 1 ? '[0:v][1:v]' : `[x${i - 1}][${i}:v]`}xfade=transition=fade:duration=${XFADE}:offset=${offset.toFixed(3)}[x${i}];`;
  }
  const lastV = files.length > 1 ? `[x${files.length - 1}]` : '[0:v]';
  chain += `${lastV}setsar=1,format=yuv420p[v]`;
  run(['-y', '-loglevel', 'error', ...inputs, '-filter_complex', chain, '-map', '[v]', '-an',
    '-c:v', 'libx264', '-crf', '16', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', outFile]);
}

function reduceClips(clips, segDur, dir, log) {
  let files = clips.slice();
  let durs = segDur.slice();
  let round = 0;
  while (files.length > XCHUNK) {
    const nf = [];
    const nd = [];
    for (let i = 0; i < files.length; i += XCHUNK) {
      const gf = files.slice(i, i + XCHUNK);
      const gd = durs.slice(i, i + XCHUNK);
      if (gf.length === 1) { nf.push(gf[0]); nd.push(gd[0]); continue; }
      const out = path.join(dir, `x${round}_${i}.mp4`);
      if (log) log(`合并分段 ${i + 1}-${i + gf.length}／${files.length}`);
      xfadeStage(gf, gd, out);
      nf.push(out);
      nd.push(gd.reduce((a, b) => a + b, 0) - XFADE * (gf.length - 1));
    }
    files = nf;
    durs = nd;
    round++;
  }
  return { files, durs };
}

function assTime(t) {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

async function buildOne(lines, order, dir, log, style, aspect) {
  fs.mkdirSync(dir, { recursive: true });
  const st = STYLES[style] || STYLES.ad;
  const A = aspectOf(aspect);
  const subMax = subMaxChars(A);

  const voiceDur = [];
  for (let i = 0; i < lines.length; i++) {
    log(`配音 ${i + 1}/${lines.length}`);
    const f = path.join(dir, `v${i}.mp3`);
    const last = i === lines.length - 1;
    const prosody = last
      ? { rate: st.lastRate, pitch: st.lastPitch }
      : (i % 2 === 1 ? { rate: st.altRate, pitch: st.altPitch } : { rate: st.rate, pitch: st.pitch });
    await tts(lines[i], f, prosody, style);
    const vw = path.join(dir, `v${i}.wav`);
    run(['-y', '-loglevel', 'error', '-i', f, '-af',
      'areverse,silenceremove=start_periods=1:start_threshold=-55dB:start_silence=0.2,areverse',
      '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', vw]);
    voiceDur.push(duration(vw));
  }

  const audioParts = [];
  const segDur = [];
  for (let i = 0; i < lines.length; i++) {
    segDur.push(PAD_BEFORE + voiceDur[i] + PAD_AFTER);
    const s1 = path.join(dir, 's_before.wav');
    const s2 = path.join(dir, 's_after.wav');
    silence(PAD_BEFORE, s1);
    silence(PAD_AFTER, s2);
    const vw = path.join(dir, `v${i}.wav`);
    const ap = path.join(dir, `a${i}.wav`);
    run(['-y', '-loglevel', 'error', '-i', s1, '-i', vw, '-i', s2,
      '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1[a]', '-map', '[a]',
      '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', ap]);
    audioParts.push(ap);
  }
  const audioInputs = [];
  audioParts.forEach((f) => audioInputs.push('-i', f));
  let af = '';
  let prev = '[0:a]';
  for (let i = 1; i < audioParts.length; i++) {
    const out = i === audioParts.length - 1 ? '[aout]' : `[af${i}]`;
    af += `${prev}[${i}:a]acrossfade=d=${XFADE}:c1=tri:c2=tri${out};`;
    prev = out;
  }
  if (!af) { af = '[0:a]acopy[aout]'; }
  const fullAudio = path.join(dir, 'full.wav');
  run(['-y', '-loglevel', 'error', ...audioInputs, '-filter_complex', af,
    '-map', '[aout]', '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', fullAudio]);

  const moves = choreography(lines.length);
  const clips = [];
  const groups = groupForLines(order, segDur);
  for (let i = 0; i < lines.length; i++) {
    const g = groups[i] && groups[i].length ? groups[i] : [order[Math.min(i, order.length - 1)]];
    log(`画面 ${i + 1}/${lines.length}` + (g.length > 1 ? `（${g.length} 张）` : ''));
    const c = path.join(dir, `c${i}.mp4`);
    if (g.length === 1) {
      videoSeg(g[0], typeOf(g[0]), segDur[i], c, moves[i], aspect);
    } else {
      const sub = segDur[i] / g.length;
      const parts = [];
      g.forEach((f, j) => {
        const pj = path.join(dir, `c${i}_${j}.mp4`);
        videoSeg(f, typeOf(f), sub, pj, moves[i], aspect);
        parts.push(pj);
      });
      const list = path.join(dir, `c${i}.txt`);
      fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
      run(['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', c]);
      parts.forEach((p) => { try { fs.unlinkSync(p); } catch (e) {} });
    }
    clips.push(c);
  }

  let start = 0;
  const events = [];
  for (let i = 0; i < lines.length; i++) {
    const activeStart = i === 0 ? 0 : start + PAD_BEFORE - 0.15;
    const activeEnd = start + PAD_BEFORE + voiceDur[i] + 0.25;
    const openEffect = i === 0 ? '\\fscx92\\fscy92\\t(0,220,\\fscx100\\fscy100)' : '\\fad(220,180)\\fscx92\\fscy92\\t(0,220,\\fscx100\\fscy100)';
    events.push(`Dialogue: 0,${assTime(activeStart)},${assTime(activeEnd)},Main,,0,0,0,,{${openEffect}}${wrapSub(lines[i], subMax)}`);
    start += segDur[i] - (i === lines.length - 1 ? 0 : XFADE);
  }
  const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: ${A.w}
PlayResY: ${A.h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Main,${FONT},${A.font},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,2,0,1,5,3,2,${A.marginLR},${A.marginLR},${A.marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
  const assFile = path.join(dir, 'subs.ass');
  fs.writeFileSync(assFile, ass, 'utf8');

  const red = reduceClips(clips, segDur, dir, log);
  const vfiles = red.files;
  const vdurs = red.durs;
  const inputs = [];
  vfiles.forEach((c) => inputs.push('-i', c));
  let chain = '';
  for (let i = 1; i < vfiles.length; i++) {
    const offset = vdurs.slice(0, i).reduce((a, b) => a + b, 0) - XFADE * i;
    chain += `${i === 1 ? '[0:v][1:v]' : `[x${i - 1}][${i}:v]`}xfade=transition=fade:duration=${XFADE}:offset=${offset.toFixed(3)}[x${i}];`;
  }
  const relAss = path.relative(process.cwd(), assFile).replace(/\\/g, '/');
  const lastV = vfiles.length > 1 ? `[x${vfiles.length - 1}]` : '[0:v]';
  chain += `${lastV}subtitles=${relAss},setsar=1,format=yuv420p[v]`;

  const totalSec = segDur.reduce((a, b) => a + b, 0) - XFADE * (segDur.length - 1);
  const aIdx = vfiles.length;
  const bIdx = vfiles.length + 1;
  chain += `;[${aIdx}:a]acompressor=threshold=0.08:ratio=3:attack=8:release=160:makeup=4,` +
    `asplit=2[V1][V2];[${bIdx}:a]atrim=0:${totalSec.toFixed(2)},` +
    `afade=t=in:st=0:d=1.0,afade=t=out:st=${Math.max(0, totalSec - 2).toFixed(2)}:d=2,` +
    `volume=0.42,equalizer=f=70:t=q:w=1:g=2,equalizer=f=2800:t=q:w=1.2:g=1,` +
    `acompressor=threshold=0.2:ratio=3:attack=20:release=250:makeup=1.2[BG];` +
    `[BG][V1]sidechaincompress=threshold=0.04:ratio=4:attack=12:release=380[BGD];` +
    `[BGD][V2]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-13:TP=-1.0:LRA=9,alimiter=limit=0.85:level=disabled[aout]`;

  log('合成成片');
  const finalFile = path.join(dir, 'final.mp4');
  run(['-y', '-loglevel', 'error', ...inputs, '-i', fullAudio,
    '-stream_loop', '-1', '-i', BGM, '-filter_complex', chain,
    '-map', '[v]', '-map', '[aout]', '-c:v', 'libx264', '-crf', '23',
    '-maxrate', '2400k', '-bufsize', '4800k', '-profile:v', 'high', '-level', '4.0',
    '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', finalFile]);

  vfiles.forEach((p) => { if (/[\/]x\d+_\d+\.mp4$/.test(p)) { try { fs.unlinkSync(p); } catch (e) {} } });
  makePoster(finalFile, dir);
  makePreview(finalFile, dir);
  return { file: finalFile, total: totalSec, voiceDur, preview: path.join(dir, 'preview.mp4') };
}

async function buildOneOwn(audioIn, order, dir, log, lines = [], aspect) {
  fs.mkdirSync(dir, { recursive: true });
  const A = aspectOf(aspect);
  const subMax = subMaxChars(A);
  const vw = path.join(dir, 'voice.wav');
  run(['-y', '-loglevel', 'error', '-i', audioIn, '-af',
    'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.3,' +
    'areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.3,areverse,' +
    'adelay=250|250,apad=pad_dur=0.35',
    '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', vw]);
  const total = duration(vw);
  // 每张至少露 0.6 秒；素材太多就均匀抽几张
  let items = order;
  const maxN = Math.max(1, Math.floor(total / MIN_SHOW));
  if (items.length > maxN) {
    const picked = [];
    for (let k = 0; k < maxN; k++) {
      picked.push(items[Math.round(k * (items.length - 1) / Math.max(1, maxN - 1))]);
    }
    items = picked;
  }
  const n = items.length;
  const seg = (total + XFADE * (n - 1)) / n;
  if (!(n > 0)) throw new Error('至少要有照片（支持 jpg / png / webp）');

  const moves = choreography(n);
  const clips = [];
  for (let i = 0; i < n; i++) {
    log(`画面 ${i + 1}/${n}`);
    const c = path.join(dir, `c${i}.mp4`);
    videoSeg(items[i], typeOf(items[i]), seg, c, moves[i], aspect);
    clips.push(c);
  }

  const red = reduceClips(clips, new Array(clips.length).fill(seg), dir, log);
  const vfiles = red.files;
  const inputs = [];
  vfiles.forEach((c) => inputs.push('-i', c));
  let chain = '';
  for (let i = 1; i < vfiles.length; i++) {
    const offset = red.durs.slice(0, i).reduce((a, b) => a + b, 0) - XFADE * i;
    chain += `${i === 1 ? '[0:v][1:v]' : `[x${i - 1}][${i}:v]`}xfade=transition=fade:duration=${XFADE}:offset=${offset.toFixed(3)}[x${i}];`;
  }
  const subs = lines.map((s) => String(s).replace(/[{}]/g, '').trim()).filter(Boolean);
  let assFile = '';
  if (subs.length) {
    const weights = subs.map((s) => Math.max(1, s.length));
    const sumW = weights.reduce((a, b) => a + b, 0);
    let t = 0;
    const events = subs.map((s, i) => {
      const st = t;
      t += total * weights[i] / sumW;
      const openEffect = i === 0 ? '\\fscx92\\fscy92\\t(0,220,\\fscx100\\fscy100)' : '\\fad(220,180)\\fscx92\\fscy92\\t(0,220,\\fscx100\\fscy100)';
      return `Dialogue: 0,${assTime(st)},${assTime(Math.min(total, t))},Main,,0,0,0,,{${openEffect}}${wrapSub(s, subMax)}`;
    });
    const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: ${A.w}
PlayResY: ${A.h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Main,${FONT},${A.font},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,2,0,1,5,3,2,${A.marginLR},${A.marginLR},${A.marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
    assFile = path.join(dir, 'subs.ass');
    fs.writeFileSync(assFile, ass, 'utf8');
  }
  const lastV = vfiles.length > 1 ? `[x${vfiles.length - 1}]` : '[0:v]';
  if (assFile) {
    const relAss = path.relative(process.cwd(), assFile).replace(/\\/g, '/');
    chain += `${lastV}subtitles=${relAss},setsar=1,format=yuv420p[v]`;
  } else {
    chain += `${lastV}setsar=1,format=yuv420p[v]`;
  }

  const aIdx = vfiles.length;
  const bIdx = vfiles.length + 1;
  chain += `;[${aIdx}:a]acompressor=threshold=0.08:ratio=3:attack=8:release=160:makeup=4,` +
    `asplit=2[V1][V2];[${bIdx}:a]atrim=0:${total.toFixed(2)},` +
    `afade=t=in:st=0:d=1.0,afade=t=out:st=${Math.max(0, total - 2).toFixed(2)}:d=2,` +
    `volume=0.42,equalizer=f=70:t=q:w=1:g=2,equalizer=f=2800:t=q:w=1.2:g=1,` +
    `acompressor=threshold=0.2:ratio=3:attack=20:release=250:makeup=1.2[BG];` +
    `[BG][V1]sidechaincompress=threshold=0.04:ratio=4:attack=12:release=380[BGD];` +
    `[BGD][V2]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-13:TP=-1.0:LRA=9,alimiter=limit=0.85:level=disabled[aout]`;

  log('合成成片');
  const finalFile = path.join(dir, 'final.mp4');
  run(['-y', '-loglevel', 'error', ...inputs, '-i', vw,
    '-stream_loop', '-1', '-i', BGM, '-filter_complex', chain,
    '-map', '[v]', '-map', '[aout]', '-c:v', 'libx264', '-crf', '23',
    '-maxrate', '2400k', '-bufsize', '4800k', '-profile:v', 'high', '-level', '4.0',
    '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', finalFile]);

  vfiles.forEach((p) => { if (/[\/]x\d+_\d+\.mp4$/.test(p)) { try { fs.unlinkSync(p); } catch (e) {} } });
  makePoster(finalFile, dir);
  makePreview(finalFile, dir);
  return { file: finalFile, total, voiceDur: [total], preview: path.join(dir, 'preview.mp4') };
}

// 力哥 2026-11-19：一条就是一条，不再出 A/B 两条一样的
async function runJob(cfg, log) {
  fs.mkdirSync(cfg.outDir, { recursive: true });
  const aspect = cfg.aspect === '169' ? '169' : '916'; // 2026-11-23：画幅，默认竖屏
  const media = scanMedia(cfg.mediaDir);
  log(`找到 ${media.images.length} 张图片、${media.videos.length} 个视频`);

  if (cfg.voice === 'own') {
    const audio = cfg.audioFile && fs.existsSync(cfg.audioFile) ? cfg.audioFile : media.audios[0];
    if (!audio) throw new Error('没有录音文件（mp3 / m4a / wav）');
    log(`用你的录音：${path.basename(audio)}`);
    const order = media.images.concat(media.videos);
    if (!order.length) throw new Error('至少要有照片（支持 jpg / png / webp）');
    const ownLines = (Array.isArray(cfg.lines) ? cfg.lines : [])
      .map((s) => String(s).replace(/[{}]/g, '').trim())
      .filter(Boolean);
    if (ownLines.length) log(`字幕：${ownLines.join(' / ')}`);
    const dir = path.join(cfg.outDir, 'run1');
    const r = await buildOneOwn(audio, order, dir, (m) => log('  ' + m), ownLines, aspect);
    fs.writeFileSync(path.join(cfg.outDir, 'lines.json'), JSON.stringify([ownLines], null, 2));
    return [Object.assign({ lines: ownLines }, r)];
  }

  let lines;
  if (Array.isArray(cfg.lines) && cfg.lines.length) {
    lines = cfg.lines.map((s) => String(s).replace(/[{}]/g, '').trim()).filter(Boolean);
    if (lines.length < 2) throw new Error('文案至少要两句');
    if (lines.length > 20) throw new Error('文案最多二十句');
    log(`使用你的文案（${lines.length} 句）：${lines.join(' / ')}`);
  } else {
    const shotN = Math.max(5, Math.min(12, media.images.length + media.videos.length));
    log(`按 ${shotN} 个镜头写文案（素材 ${media.images.length} 图 + ${media.videos.length} 视频）`);
    const variants = await writeScript(cfg, shotN);
    lines = variants[0];
    log(`文案：${lines.join(' / ')}`);
  }
  const order = media.images.concat(media.videos);
  if (!order.length) throw new Error('至少要有照片（支持 jpg / png / webp）');

  const dir = path.join(cfg.outDir, 'run1');
  const r = await buildOne(lines, order, dir, (m) => log('  ' + m), cfg.style, aspect);
  fs.writeFileSync(path.join(cfg.outDir, 'lines.json'), JSON.stringify([lines], null, 2));
  return [Object.assign({ lines }, r)];
}

function makeReporter(statusFile) {
  const state = { stage: 'start', msg: '', log: [], done: false, error: null, files: [], seconds: 0 };
  const write = () => { try { fs.writeFileSync(statusFile, JSON.stringify(state, null, 2)); } catch (e) {} };
  write();
  return {
    log(msg) { if (msg) { state.msg = msg; state.log.push(msg); } write(); },
    stage(s, msg) { state.stage = s; if (msg) { state.msg = msg; state.log.push(msg); } write(); },
    setSeconds(sec) { state.seconds = Math.round(Number(sec) || 0); write(); },
    done(files) { state.done = true; state.stage = 'done'; state.msg = '出片完成'; state.files = files; state.log.push('全部完成'); write(); },
    fail(err) { state.done = true; state.error = String((err && err.message) || err); state.msg = '出错了'; state.log.push('出错：' + state.error); write(); },
  };
}

if (require.main === module) {
  const jobFile = process.argv[2];
  const job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
  const rep = makeReporter(path.join(path.dirname(jobFile), 'status.json'));
  rep.stage('start', '开始出片');
  runJob(job, (m) => rep.log(m)).then((results) => {
    const name = job.product || '秒导演';
    const sec = Math.max.apply(null, results.map((r) => r.total || 0));
    rep.setSeconds(sec);
    try {
      fs.writeFileSync(path.join(job.outDir, 'stats.json'), JSON.stringify({
        seconds: Math.round(sec), lines: (results[0] && results[0].lines) || [],
      }, null, 2), 'utf8');
    } catch (e) {}
    rep.done([
      { path: 'run1/final.mp4', preview: 'run1/preview.mp4', name: `${name}.mp4`, label: '成片' },
    ]);
  }).catch((e) => {
    rep.fail(e);
    process.exit(1);
  });
}

module.exports = { runJob, scanMedia, planOrders, groupForLines, writeScript, buildOne, videoSeg, STYLES };
