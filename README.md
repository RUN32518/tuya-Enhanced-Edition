# 图压优化版 v1.0.0

**Tuya Optimized Edition** 是基于图压 0.4.1 的 Windows 图片批量压缩版本。v1.0.0 加快了大批量图片的导入和压缩，并增加了递归导入文件夹。

## 下载与使用

1. 打开 [Releases](https://github.com/RUN32518/tuya-Enhanced-Edition/releases)，在对应版本的 **Assets** 中下载 Windows ZIP。
2. 解压整个 ZIP，保留目录结构，然后双击「图压.exe」。
3. 点击「添加图片」选择多张图片，或点击「添加文件夹」导入指定目录及其各级子文件夹中的图片。导入后会按照当前设置开始压缩。

支持 JPG、JPEG、PNG、GIF 和 SVG。将保存路径设为「自定义文件夹」时，从文件夹导入的图片会在输出目录中保留原有的子目录结构，避免不同目录中的同名图片互相覆盖。选择「覆盖原文件」时，成功压缩的图片会替换原图。

## v1.0.0 改动

- 分批读取文件信息，导入过程中可以显示首批图片并开始处理。
- 复用压缩工作线程，根据 CPU 线程数和可用内存限制并发，减少大批量处理中的重复开销。
- 图片列表只渲染可见区域附近的行，改善长列表的滚动和进度刷新。
- 支持递归导入文件夹，并在自定义保存目录时保留来源的目录结构。

## 仓库源码

本仓库收录上述改动的可读源码。可执行版本基于原厂 Electron 发布包，完整的原厂应用源码和构建工程需另行取得。

| 源文件 | 用途 | 在 Windows ZIP 中的位置 |
| --- | --- | --- |
| [bulk-processing.js](src/bulk-processing.js) | 文件信息读取、压缩线程池、文件夹扫描和输出路径 | resources/app/dist/bulk-processing.js |
| [bulk-renderer.js](src/bulk-renderer.js) | 导入队列、添加文件夹按钮、任务状态和列表滚动 | resources/app/build/bulk-renderer.js |
| [bulk-renderer.css](src/bulk-renderer.css) | 大列表的表格和滚动样式 | resources/app/build/bulk-renderer.css |

修改源码后，可将相应文件复制到解压副本中的对应位置，再打开图压验证。
