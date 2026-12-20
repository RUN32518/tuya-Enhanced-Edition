# 图压优化版 v1.1.1

**Tuya Enhanced Edition** 是基于图压 0.4.1 的 Windows 图片批量压缩版本。支持大批量压缩和递归导入文件夹。支持一次选择多个文件夹。

## 下载与使用

1. 打开 [Releases](https://github.com/RUN32518/tuya-Enhanced-Edition/releases)，在对应版本的 **Assets** 中下载 Windows ZIP。
2. 解压整个 ZIP，保留目录结构，然后双击「图压.exe」。
3. 点击「添加图片」选择多张图片，或点击「添加文件夹」，按住 Ctrl 或 Shift 选中多个文件夹，导入它们及各级子文件夹中的图片。导入后会按照当前设置开始压缩。

支持 JPG、JPEG、PNG、GIF 和 SVG。将保存路径设为「自定义文件夹」时，从文件夹导入的图片会在输出目录中保留原有的子目录结构。一次选择多个文件夹时，输出额外按来源文件夹分组。选择「覆盖原文件」时，成功压缩的图片会替换原图。

## v1.1.1 改动

- 按图片内容识别格式。针对已经使用调色板的索引 PNG，默认第 3 档改用 OxiPNG 的 libdeflater 模式无损重压，避免重复量化。其他 PNG 在按强度量化后未缩小时，也会尝试无损重压。
- 将 PNG 转为 JPG 或 WebP 时，跳过原先的 PNG 预量化，避免连续两次有损编码。
- 「原格式」配合「覆盖原文件」时保留输入路径，先写临时文件，成功后再替换。再次压缩会清除上一轮的结果。输出不比原文件小时仍跳过写入。
- 移除首页推广按钮、广告缓存读取和广告请求。

### 文件名是 JPG，内容却是 PNG 时怎么选？

- 要保留画面像素，选择「原格式」和「压缩强度 3」，不设置宽高。此建议适用于索引 PNG。普通真彩色 PNG 在第 3 档仍可能有损，追求无损时可用第 1 档。
- 要修正扩展名，选择「自定义文件夹」另存，输出文件会使用真实格式对应的扩展名，例如 `1_1.png`。选择「覆盖原文件」会沿用原来的 `1_1.jpg` 文件名和 PNG 内容格式。
- 要得到真正的 JPEG，请明确选择目标格式「JPG」。这是有损转换，建议另存。

## v1.1.0 改动

- 「添加文件夹」支持多选，并递归导入每个选中目录中的图片。
- 同时选中父目录和子目录时，重叠的图片只导入一次。
- 多选后使用自定义保存目录时，按来源文件夹分组，避免不同来源的同名图片互相覆盖。

## v1.0.0 改动

- 分批读取文件信息，导入过程中可以显示首批图片并开始处理。
- 复用压缩工作线程，根据 CPU 线程数和可用内存限制并发，减少大批量处理中的重复开销。
- 图片列表只渲染可见区域附近的行，改善长列表的滚动和进度刷新。
- 支持递归导入文件夹，并在自定义保存目录时保留来源的目录结构。

## 仓库源码

本仓库收录上述改动的可读源码。可执行版本基于原厂 Electron 发布包，完整的原厂应用源码和构建工程需另行取得。

| 源文件 | 用途 | 在 Windows ZIP 中的位置 |
| --- | --- | --- |
| [image-output.js](src/image-output.js) | PNG 编码选择与文件写入 | resources/app/dist/image-output.js |
| [bulk-processing.js](src/bulk-processing.js) | 文件信息读取、压缩线程池、文件夹扫描和输出路径 | resources/app/dist/bulk-processing.js |
| [bulk-renderer.js](src/bulk-renderer.js) | 导入队列、添加文件夹按钮、任务状态和列表滚动 | resources/app/build/bulk-renderer.js |
| [bulk-renderer.css](src/bulk-renderer.css) | 大列表的表格和滚动样式 | resources/app/build/bulk-renderer.css |

[build.py](build.py) 将批量处理代码接入原版主程序、压缩线程和界面，移除广告并打包。使用 Python 3.9 或更新版本，准备原始 `src/图压原版-0.4.1-Windows-x64.zip`（未纳入 Git），或通过 `--base` 指定该文件。目标文件夹下不能已有同名版本。测试使用 Node.js 18 或更新版本。

```powershell
python build.py dist
node --test tests/image-output.test.js
```
