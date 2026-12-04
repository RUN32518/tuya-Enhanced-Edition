# 图压 0.4.1 批量处理改动源码

这份目录包含 Windows 版图压的批量导入与压缩提速、递归导入文件夹两项本地改动。可执行版本单独打包为「图压-0.4.1-批量优化版-Windows.zip」。解压 ZIP 后打开文件夹里的「图压.exe」。

本机的图压以 Electron 发布包形式安装。这里提供三份可读的改动源码，原厂应用的完整源码和构建工程需要另行取得。

| 源文件 | 用途 | 在可执行包中的位置 |
| --- | --- | --- |
| src/bulk-processing.js | 批量读取文件信息、压缩工作线程池、递归扫描、自定义输出子目录 | resources/app/dist/bulk-processing.js |
| src/bulk-renderer.js | 导入队列、添加文件夹按钮、任务进度、列表虚拟滚动 | resources/app/build/bulk-renderer.js |
| src/bulk-renderer.css | 大列表的表格和滚动样式 | resources/app/build/bulk-renderer.css |

在解压后的可执行包里，启动入口、界面构建文件和 PNG 编码参数已经接好。维护上述三份源码时，可以用其更新对应位置，在解压副本中验证行为。打开图压前请保留解压目录的结构，程序会从中加载编解码器和界面资源。
