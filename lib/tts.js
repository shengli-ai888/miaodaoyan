'use strict';
// 配音：优先微软（Edge Read Aloud，免费、音色好），失败自动退回阿里云
const fs = require('fs');
const path = require('path');
const dns = require('dns');
try { dns.setDefaultResultOrder('ipv4first'); } catch (e) {} // 这台服务器 IPv6 走不通，必须走 IPv4

const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
let aliyun = null;
try { aliyun = require('./tts-aliyun'); } catch (e) { aliyun = null; }

// 力哥 2026-11-19：微软的声音比国内阿里云好听多了
const MS_VOICES = {
  ad:      { name: 'zh-CN-YunjianNeural',            rate: '+8%',  pitch: '+0Hz' },
  female:  { name: 'zh-CN-XiaoxiaoNeural',           rate: '+0%',  pitch: '+2Hz' },
  recite:  { name: 'zh-CN-YunyangNeural',              rate: '-10%', pitch: '+0Hz' },
  steady:  { name: 'zh-CN-YunyangNeural',            rate: '+0%',  pitch: '-2Hz' },
  young:   { name: 'zh-CN-YunxiNeural',              rate: '+5%',  pitch: '+0Hz' },
  dongbei: { name: 'zh-CN-liaoning-XiaobeiNeural',   rate: '+3%',  pitch: '+0Hz' },
};
const ALI_VOICES = { ad: 'aixiang', female: 'aijia', recite: 'aide', steady: 'aixiang', young: 'aishu', dongbei: 'aixiang' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pct(n) {
  const v = Math.round(Number(n) || 0);
  return (v >= 0 ? '+' : '') + v + '%';
}
function hz(n) {
  const v = Math.round(Number(n) || 0);
  return (v >= 0 ? '+' : '') + v + 'Hz';
}

async function msOnce(text, outFile, style, ratePct, pitchHz) {
  const v = MS_VOICES[style] || MS_VOICES.ad;
  const tts = new MsEdgeTTS();
  const tmpDir = outFile + '.d' + Math.floor(Math.random() * 100000);
  try {
    fs.mkdirSync(tmpDir, { recursive: true });
    await tts.setMetadata(v.name, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const r = await tts.toFile(tmpDir, text, {
      rate: ratePct == null ? v.rate : pct(ratePct),
      pitch: pitchHz == null ? v.pitch : hz(pitchHz),
    });
    const size = fs.statSync(r.audioFilePath).size;
    if (!size || size < 500) throw new Error('配音文件异常（' + size + ' 字节）');
    fs.renameSync(r.audioFilePath, outFile);
    return size;
  } finally {
    try { tts.close(); } catch (e) {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
  }
}

// text：一句；outFile：mp3；style：ad/female/recite/steady/young/dongbei
async function synth(opts) {
  const text = String(opts.text || '').trim();
  const outFile = opts.outFile;
  const style = MS_VOICES[opts.style] ? opts.style : 'ad';
  if (!text) throw new Error('空的一句，配音没法做');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });

  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const size = await msOnce(text, outFile, style, opts.ratePct, opts.pitchHz);
      return { engine: 'ms', size };
    } catch (e) {
      lastErr = e;
      if (attempt < 3) await sleep(500 * Math.pow(1.8, attempt) + Math.random() * 400);
    }
  }
  // 2026-12-07：主音色被微软下线时，换云扬再试一次，避免整条片失败
  try {
    const size2 = await msOnce(text, outFile, "steady", opts.ratePct, opts.pitchHz);
    return { engine: "ms", size: size2 };
  } catch (e) { lastErr = e; }

  // 微软连不上时退回阿里云，先保证有片子
  if (aliyun && typeof aliyun.synth === 'function') {
    try {
      const clamp = (n) => Math.max(-450, Math.min(450, n));
      const size = await aliyun.synth({
        text,
        voice: ALI_VOICES[style] || 'aixiang',
        speechRate: clamp(Math.round((Number(opts.ratePct) || 0) * 15)),
        pitchRate: clamp(Math.round((Number(opts.pitchHz) || 0) * 8)),
        outFile,
      });
      if (!size || size < 800) throw new Error('配音文件异常（' + size + ' 字节）');
      return { engine: 'aliyun', size };
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error('配音没出来：' + String((lastErr && lastErr.message) || lastErr).slice(0, 120));
}

module.exports = { synth, MS_VOICES };
