# 秒导演 · 开源版

**会拍照，就会当导演。**

传几张照片，它自动写文案、配音、配字幕、加转场和背景音乐，几分钟出一条能发朋友圈、能发抖音的短视频。

不用学剪辑，不用买软件，不用请团队。一条命令，出片。

🎬 看效果：[docs/demo.mp4](docs/demo.mp4)

> 这是我们自家在用的产品「秒导演」的核心引擎。现在完整开源 —— 拿去用、拿去改、拿去商用，都行（MIT 协议）。
>
> 自己会鼓捣电脑：按下面「三步」自己跑，完全免费。
> 不想折腾：加我微信，200 块一条帮你做，扫这里 👉 [docs/contact.jpg](docs/contact.jpg)

---

## 它到底做了什么

```
你的照片 ──▶ AI 写 3~10 句口播文案 ──▶ 配音 ──▶ 排镜头、加转场 ──▶ 配字幕 + 背景音乐 ──▶ 成片 mp4
```

- **一条龙全自动**：照片进去，mp4 出来，中间不用动手
- **不用会写文案**：AI 看着你的照片写（只写看得见的，不瞎吹功效）
- **配音免费**：用微软 TTS，中文声音很自然，一分钱不收
- **本机合成**：ffmpeg 已打包，不传服务器、不花流量钱
- **竖屏横屏都行**：竖屏 1080×1920（抖音/视频号），横屏 1920×1080（网站/公众号）
- **全流程只花一样钱**：AI 写文案那一下，几分钱一条

---

## 三步跑起来

**前提**：电脑装了 [Node.js](https://nodejs.org/)（18 或更新版本），会打开命令行窗口就行。

### 第一步：下载并安装

```bash
git clone https://github.com/你的用户名/miaodaoyan.git
cd miaodaoyan
npm install
```

### 第二步：准备照片 + 一个 AI Key

1. 新建一个文件夹，比如 `media`，把 **2 到 10 张照片** 丢进去（jpg / png / webp 都行）
2. 去 [platform.deepseek.com](https://platform.deepseek.com/) 注册，申请一个 API Key（充 10 块钱，够出很多条）

### 第三步：出片

```bash
node make-video.js ./media --key sk-你的key
```

等几分钟，成片在这里：`media/output/run1/final.mp4`

完事。就这么简单。

---

## 想更准一点？加几个参数

```bash
# 告诉它这是什么、什么牌子（文案会更贴）
node make-video.js ./media --key sk-xxx --product 寿山石手串 --brand 某某斋 --features "圆润 油亮 手工打磨"

# 文案自己写好（不花 AI 的钱）
node make-video.js ./media --lines "寿山石手串|一珠一色 颗颗不同|盘出好福气"

# 用自己的录音当配音
node make-video.js ./media --voice 我的录音.m4a --lines "第一句|第二句|第三句"

# 横屏 + 稳重语气
node make-video.js ./media --key sk-xxx --aspect 169 --style steady
```

全部参数：

| 参数 | 说明 | 默认 |
|---|---|---|
| `--key sk-xxx` | DeepSeek API Key | 环境变量 `DS_KEY` 或 `config.local.json` |
| `--lines "句1\|句2\|句3"` | 自带文案，用竖线分隔 | 不填就 AI 自动写 |
| `--voice 录音.m4a` | 自带配音 | 不填就微软 TTS 免费配音 |
| `--product 名称` | 产品/服务名 | 文件夹名 |
| `--brand 名称` | 品牌/店名 | 空 |
| `--features "…"` | 照片里看得见的特征 | 空 |
| `--style` | `ad` / `female` / `recite` / `steady` / `young` / `dongbei` | `ad` |
| `--aspect` | `916` 竖屏 / `169` 横屏 | `916` |
| `--shots 5` | 镜头数 | 按素材数量，最少 5 |
| `--out 目录` | 输出位置 | 素材文件夹里的 `output/` |

---

## 常见问题

**要花多少钱？**
AI 写文案用 DeepSeek，一条几分钱；配音（微软）、合成（ffmpeg）、素材处理全免费。自己写文案的话，**一分钱不花**。

**照片会被传到哪里？**
不传。照片、配音、合成全在你自己的电脑上跑。只有「写文案」这一步会把你的产品描述发给 DeepSeek——不想发也行，自己写 `--lines` 就完全离线。

**Linux / Mac 能用吗？**
能。Linux 上默认字体换一下即可：装个中文字体（比如 `fonts-noto-cjk`），然后 `MD_FONT="Noto Sans CJK SC" node make-video.js ...`。

**ffmpeg 下载慢 / 失败？**
`ffmpeg-static` 装不上时，自己装一个 ffmpeg，然后指定路径：`FFMPEG_PATH=/usr/bin/ffmpeg node make-video.js ...`。

**能商用吗？**
可以，MIT 协议，随便用、随便改、随便卖。

**能出多长？**
按口播句数走，一般 15~60 秒。想更长就多写几句（最多 20 句）。

---

## 为什么开源

我们做的每个产品（云中街、太清宫、御马场、秒导演）都打算陆续开源。原因很简单：

- **好东西不该锁着**：能帮一个人省下几千块剪辑费，就值
- **看得见才信得过**：代码全在这，没有后门，不收订阅费
- **想交朋友**：用着顺手，给颗 ⭐；要做精修版、要商用定制，随时找我

用着好，回来点个星。用不好，提个 issue，骂也行。

---

## 关于我们

盛力 · 沈阳。做 AI 出片、企业档案、数字街区这些东西。

不会弄、没空弄、要一条能拿得出手的片：**加微信，一条 200 帮你做；精修 4K 800 起。**

📱 扫码：[docs/contact.jpg](docs/contact.jpg)

---

*MIT License · Copyright (c) 2026 盛力*
