"""Build the Windows edition from the unmodified Tuya 0.4.1 archive."""
import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

SRC = Path(__file__).resolve().parent / 'src'
BASE = SRC / '图压原版-0.4.1-Windows-x64.zip'
BASE_HASH = '126a3c5776bc7aee9284b318f649a92d75bd40931ba7ccb3421891303b7b458b'
VERSION = '1.1.1'


def replace(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f'Unexpected bundle at {old!r}')
    return text.replace(old, new, 1)


def span(text, start, end, new):
    """Replace from start up to, but excluding, end. Require unique anchors."""
    before, rest = text.split(start)
    _, after = rest.split(end)
    return before + new + end + after


def worker(js):
    js = replace(js, 'function compressPngWithLevel(t,c)', 'function compressPngWithLevel(t,c,threads,deflate)')
    js = replace(js, 'quality:c<=1?1:5', 'quality:c<=1?1:5,threads,deflate')
    js = replace(js, 'w.push("-o",t.quality));',
                 'w.push("-o",t.quality));t.threads&&w.push("--threads",String(t.threads));'
                 't.deflate&&w.push("-D","--nx");')
    js = replace(js, 'const doCompress=async t=>',
                 'const output=require("./image-output"),'
                 'compressPng=(buffer,level)=>output.compressPng(buffer,level,c,compressPngWithLevel);'
                 'const doCompress=async t=>')
    js = replace(js, 'await compressPngWithLevel(t,c.level)', 'await compressPng(t,c.level)')
    js = replace(js, 'compressWithMaxFileSize(t,c,compressPngWithLevel)', 'compressWithMaxFileSize(t,c,compressPng)')
    return span(js, 'const M=h.join(c.outputDir,', 'console.log("write file: "',
                'const M=output.save(t,c,T,D,P);return ')


def renderer(js):
    # Remove the promotion store, saved ads, remote request and clickable UI.
    js = span(js, 'Kt=(r(101),Et=', 'Wt=new(Ht=', '')
    js = replace(js, 'Object(pt.a)(this,"ads",It,this),', '')
    js = replace(js, ',this.ads=new Kt(this)', '')
    js = span(js, ',It=Object(mt.a)(Ht.prototype,"ads"', ',Ht),Ut=', '')
    js = replace(js, 'case 5:return e.next=7,t("TUYA_ADS",Wt.ads);case 7:', 'case 5:')
    js = span(js, ',yr.a.get("https://vitamin.h5r.cn/api/project/2"', '}),[]),s.a.createElement("div",{className:"App"}', '')
    js = replace(js, 'var e=Object(ft.b)((function(){return Wt.ads.data?Wt.ads.getPromote():null}));', '')
    js = span(js, ',e&&s.a.createElement(d.a,{style:{position:"absolute",bottom:18', '},gr=(r(117)', ')')

    js = span(js, 'Jt,Yt=r(24),qt=r(62)', ',Qt=(r(116)',
              '$t=Object(l.injectable)()(window.tuyaBatch.createTaskService({store:Wt,mobx:bt,'
              'Queue:r.n(r(62)).a,uuid:Zt.a,status:nt,logResults:rows=>_t(Or).log("compressed",{tasks:rows})})),'
              'FolderButton=window.tuyaBatch.createFolderButton({React:c,observer:ft.a,Button:d.a,FolderIcon:ut.Folder})')
    js = replace(js, 'justify-between",style:{borderTop:"1px solid #ECECEC"}},',
                 'justify-between",style:{borderTop:"1px solid #ECECEC"}},'
                 's.a.createElement("div",{className:"flex flex-row items-center"},')
    button = r'"\u6dfb\u52a0\u56fe\u7247")'
    js = replace(js, button, button + ',s.a.createElement(FolderButton,{service:t}))')
    js = replace(js, 'Wt.tasks.data=[]', 't.clearTasks()')
    js = replace(js, 'jr=function(){var e=_t(Or),t=Object(c.useMemo)',
                 'BatchFileList=window.tuyaBatch.createFileList({React:c,observer:ft.a,store:Wt}),'
                 'jr=function(){var t=Object(c.useMemo)')
    return span(js, ',r=Object(c.useCallback)((function(e){return e.uuid}', ',Er=Object(ft.a)',
                ';return s.a.createElement(BatchFileList,{columns:t})}')


def build(base, destination):
    if hashlib.sha256(base.read_bytes()).hexdigest() != BASE_HASH:
        raise ValueError('Expected the original Tuya 0.4.1 Windows x64 ZIP')
    folder = destination / f'图压优化版 v{VERSION}'
    folder.mkdir(parents=True, exist_ok=False)
    with ZipFile(base) as source:
        for entry in source.infolist():
            if entry.is_dir():
                continue
            file = folder / entry.filename.split('/', 1)[1]
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(source.read(entry))

    app = folder / 'resources/app'
    for part, name in [('dist', 'bulk-processing.js'), ('dist', 'image-output.js'),
                       ('build', 'bulk-renderer.js'), ('build', 'bulk-renderer.css')]:
        (app / part / name).write_bytes((SRC / name).read_bytes())
    script = '<script src="./static/js/main.ed005f90.chunk.js">'
    patches = {
        'build/index.html': lambda html: replace(html, script, '<link rel="stylesheet" href="./bulk-renderer.css">'
                                                 '<script src="./bulk-renderer.js"></script>' + script),
        'build/static/js/main.ed005f90.chunk.js': renderer,
        'dist/main.js': lambda js: span(js, 'l.on("compress_task",', 'l.on("getFileSize",',
                                        'require("./bulk-processing")(l,n),'),
        'dist/worker.js': worker,
    }
    for name, patch in patches.items():
        file = app / name
        file.write_bytes(patch(file.read_bytes().decode()).encode())

    archive = destination / (folder.name + '-Windows.zip')
    with ZipFile(archive, 'x', ZIP_DEFLATED) as out:
        for file in sorted(folder.rglob('*')):
            if file.is_file():
                out.write(file, file.relative_to(destination))
    print(archive)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--base', type=Path, default=BASE)
    args = parser.parse_args()
    build(args.base, args.destination)
