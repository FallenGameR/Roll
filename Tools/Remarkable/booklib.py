# -*- coding: utf-8 -*-
"""Общее для сборщиков книг под Remarkable: шрифт и вёрстка PDF.

Книги для планшетов идут готовым PDF, а не EPUB: EPUB планшет сам
перегоняет в PDF своим шрифтом (rM2 - EB Garamond, мелкий, и вшитый
@font-face он игнорирует). Вёрстка повторяет «Сенеку», которую Мастер
одобрил на планшете: Noto Serif 12,1 пт, шаг строки 16,5 пт, страница
445x594 пт, поля 31,7 пт и справа ещё 8 пт.

Сборщик готовит HTML тела книги (h1, p.sub, p, p.verse...) и зовёт
render_pdf. Подробности - скилл remarkable-mods, «Книга для планшета».
"""
import os
import tempfile
import urllib.request

FONT_DIR = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Roll", "fonts", "NotoSerif")
FONTS = [("NotoSerif-Regular", "normal", "normal"), ("NotoSerif-Italic", "normal", "italic"),
         ("NotoSerif-Bold", "bold", "normal"), ("NotoSerif-BoldItalic", "bold", "italic")]
FONT_URL = "https://github.com/notofonts/notofonts.github.io/raw/main/fonts/NotoSerif/hinted/ttf/{}.ttf"

# Латиница с диакритикой, греческий (и политонический), кириллица, знаки препинания.
UNICODES = (list(range(0x20, 0x250)) + list(range(0x370, 0x400)) + list(range(0x400, 0x530)) +
            list(range(0x1F00, 0x2000)) + list(range(0x2000, 0x2070)) + [0x2116])

PAGE = (445, 594)
MARGIN = 31.7

CSS = """\
body { font-family: NotoSerif; font-size: 12.1pt; line-height: 16.5pt; margin: 0; }
h1 { font-size: 24.1pt; line-height: 30pt; font-weight: bold; text-align: center; margin: 0 0 6pt 0; }
h4 { font-size: 12.1pt; font-weight: bold; text-align: center; margin: 12pt 0 6pt 0; }
p { text-indent: 18pt; margin: 0; text-align: justify; }
p.p0 { text-indent: 0; }
p.sub { text-align: center; font-style: italic; text-indent: 0; margin: 0 24pt 18pt 24pt; }
p.place, p.center { text-align: center; font-style: italic; text-indent: 0; margin: 0 0 10pt 0; }
p.verse { text-indent: 0; text-align: left; margin: 7pt 0 7pt 24pt; }
p.citaut { text-indent: 0; text-align: right; font-style: italic; margin: 0 0 7pt 0; }
p.cit { margin: 7pt 0 7pt 24pt; }
h2 { font-size: 14pt; line-height: 18pt; font-weight: bold; text-align: center; margin: 18pt 0 4pt 0; }
p.ref { text-indent: 0; text-align: center; font-size: 10pt; margin: 0; }
p.date { text-indent: 0; text-align: center; font-style: italic; margin: 0 0 6pt 0; }
p.greet { text-indent: 0; font-style: italic; margin: 0 0 4pt 0; }
span.note { font-style: italic; }
span.note i { font-style: normal; }
"""

_subset = {}


def font_path(name):
    """Путь к урезанному шрифту в %TEMP%; шрифт качается, если его нет в FONT_DIR."""
    if name in _subset:
        return _subset[name]
    from fontTools import subset
    os.makedirs(FONT_DIR, exist_ok=True)
    src = os.path.join(FONT_DIR, name + ".ttf")
    if not os.path.exists(src):
        urllib.request.urlretrieve(FONT_URL.format(name), src)
    opts = subset.Options()
    opts.layout_features = ["*"]
    font = subset.load_font(src, opts)
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=UNICODES)
    sub.subset(font)
    path = os.path.join(tempfile.gettempdir(), name + ".subset.ttf")
    subset.save_font(font, path, opts)
    _subset[name] = path
    return path


def font_bytes(name):
    with open(font_path(name), "rb") as f:
        return f.read()


def render_pdf(body_html, path, title, author, subject, toc=(1, 2, 4)):
    """Свёрстать HTML тела книги в PDF по меркам «Сенеки»; вернуть число страниц.

    Заголовки уровней из toc идут в оглавление PDF: h1 - первый уровень,
    остальные - второй. Шрифт в готовом файле урезается до использованных
    букв, иначе каждый PDF весит мегабайт."""
    import fitz
    faces = "".join(f"@font-face {{ font-family: NotoSerif; font-weight: {w}; font-style: {st}; "
                    f"src: url({os.path.basename(font_path(n))}); }}\n" for n, w, st in FONTS)
    story = fitz.Story(html="<body>" + body_html + "</body>", user_css=faces + CSS,
                       archive=fitz.Archive(tempfile.gettempdir()))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    marks = []

    def record(pos):
        if pos.heading in toc and pos.open_close & 1 and pos.text:
            marks.append([1 if pos.heading == 1 else 2, " ".join(pos.text.split()), pos.page + 1])

    import io
    raw = io.BytesIO()
    writer = fitz.DocumentWriter(raw)
    rect = fitz.Rect(0, 0, *PAGE)
    where = fitz.Rect(MARGIN, MARGIN, PAGE[0] - MARGIN - 8, PAGE[1] - MARGIN)
    more, page = True, 0
    while more:
        dev = writer.begin_page(rect)
        more, _ = story.place(where)
        story.element_positions(record, {"page": page})
        story.draw(dev)
        writer.end_page()
        page += 1
    writer.close()
    doc = fitz.open("pdf", raw.getvalue())
    if marks:
        if marks[0][0] != 1:
            marks.insert(0, [1, title, 1])
        doc.set_toc(marks)
    doc.set_metadata({"title": title, "author": author, "subject": subject})
    doc.subset_fonts()
    doc.save(path, garbage=3, deflate=True)
    count = doc.page_count
    doc.close()
    return count


XOCHITL = "/home/root/.local/share/remarkable/xochitl"


def upload_tree(local_dir, parent, host="10.11.99.1", folder=None, dry_run=None):
    """Залить дерево папок с PDF и EPUB на планшет по SSH: папка - коллекция,
    файл - документ, внутрь коллекции parent (UUID). С folder сначала
    заводится коллекция с этим именем, и дерево ложится в неё. Один tar
    потоком, потом перезапуск xochitl. dry_run - путь, куда положить tar
    вместо заливки. Вернуть [(путь, uuid)] созданного."""
    import io
    import json
    import subprocess
    import tarfile
    import time
    import uuid
    import fitz
    now = str(int(time.time() * 1000))
    buf = io.BytesIO()
    tar = tarfile.open(fileobj=buf, mode="w", format=tarfile.USTAR_FORMAT)
    made = []

    def add(name, data):
        ti = tarfile.TarInfo(name)
        ti.size = len(data)
        ti.mtime = time.time()
        tar.addfile(ti, io.BytesIO(data))

    def meta(u, name, parent_id, kind):
        add(u + ".metadata", json.dumps({
            "deleted": False, "lastModified": now, "createdTime": now, "metadatamodified": True,
            "modified": True, "parent": parent_id, "pinned": False, "synced": False, "type": kind,
            "version": 0, "visibleName": name, "new": True}, ensure_ascii=False).encode())

    def collection(name, parent_id, full):
        u = str(uuid.uuid4())
        meta(u, name, parent_id, "CollectionType")
        add(u + ".content", b'{"tags": []}')
        made.append((full, u))
        return u

    def walk(folder_path, parent_id):
        for entry in sorted(os.listdir(folder_path)):
            full = os.path.join(folder_path, entry)
            ext = os.path.splitext(entry)[1].lower()
            if os.path.isdir(full):
                walk(full, collection(entry, parent_id, full))
                continue
            if ext not in (".pdf", ".epub"):
                continue
            u = str(uuid.uuid4())
            with open(full, "rb") as f:
                data = f.read()
            add(u + ext, data)
            if ext == ".pdf":
                doc = fitz.open(full)
                # Слайды 16:9 открываются повёрнутыми, иначе на портретном
                # экране они узкой полосой посередине.
                wide = doc[0].rect.width > doc[0].rect.height
                content = {"fileType": "pdf", "coverPageNumber": 0,
                           "orientation": "landscape" if wide else "portrait",
                           "pageCount": doc.page_count, "extraMetadata": {}, "margins": 0,
                           "textScale": 1}
            else:
                # Остальное, включая разметку страниц, xochitl достроит сам.
                content = {"fileType": "epub"}
            add(u + ".content", json.dumps(content).encode())
            meta(u, entry[:-len(ext)], parent_id, "DocumentType")
            made.append((full, u))

    walk(local_dir, collection(folder, parent, local_dir) if folder else parent)
    tar.close()
    if dry_run:
        with open(dry_run, "wb") as f:
            f.write(buf.getvalue())
        return made
    subprocess.run(["ssh", f"root@{host}", f"cd {XOCHITL} && tar -xf - && systemctl restart xochitl"],
                   input=buf.getvalue(), check=True)
    return made
