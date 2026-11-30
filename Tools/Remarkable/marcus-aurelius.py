# -*- coding: utf-8 -*-
"""«Размышления» Марка Аврелия с ancientrome.ru в EPUB для Remarkable, по файлу на книгу.

Использование:
    python marcus-aurelius.py              # все двенадцать книг
    python marcus-aurelius.py 2 5          # выборочно
    python marcus-aurelius.py --out DIR    # куда класть, по умолчанию %TEMP%\\marcus\\out

Книга N лежит на https://ancientrome.ru/antlitr/mark-aur/libNN.htm, перевод
А. К. Гаврилова, страница в windows-1251. Глава - абзац вида
<p><a name="N">N.</a> текст</p>; приписки вроде «Писано в области квадов
близ Грана» - абзац по центру.

Номера глав остаются жирными: на «Размышления» ссылаются как IV.3, и номер
нужен, чтобы найти место. Стихотворные цитаты сайт верстает таблицей
(книга VII), они становятся абзацем со строками через перенос. Имя файла -
"02 - краткое содержание.epub": номер арабский с нулём, чтобы сортировалось,
и о чём книга из TITLES, словами перевода (II.1, III.10, IV.3, V.1, VI.30,
VII.21, VIII.47, IX.1, X.16, XI.18, XII.36). Remarkable берёт имя документа
из имени файла.

Сделан по образцу Tools\\OneOff\\seneca-letters.py.
"""
import argparse
import html
import os
import re
import sys
import tempfile
import urllib.request
import uuid
import zipfile

URL = "https://ancientrome.ru/antlitr/mark-aur/lib{:02d}.htm"
ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]

TITLES = {
    1: "Кому чем обязан",
    2: "С утра готовься к дурным людям",
    3: "Живём только в настоящем",
    4: "Уединяйся в себе",
    5: "Просыпайся на человеческое дело",
    6: "Гляди, не оцезарься",
    7: "Недалеко забвение",
    8: "Досаждает не вещь, а суждение о ней",
    9: "Несправедливый нечестив",
    10: "Не рассуждай о достойном человеке, будь им",
    11: "Девять положений против гнева",
    12: "Уходи с подмостков без обиды",
}


def fetch(n):
    req = urllib.request.Request(URL.format(n), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("cp1251")


def inline(s):
    s = s.replace("\u00ad", "")
    s = re.sub(r"(?i)<br\s*/?>", " ", s)
    s = re.sub(r"(?i)<(/?)(i|em)>", r"<\1i>", s)
    s = re.sub(r"(?i)<(/?)(b|strong)>", r"<\1b>", s)
    s = re.sub(r"(?i)<(?!/?[ib]>)[^>]+>", "", s)
    s = html.unescape(s)
    s = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    s = re.sub(r"&lt;(/?[ib])&gt;", r"<\1>", s)
    s = re.sub(r"[ \t\r\n]+", " ", s).strip()
    return re.sub(r"\s*\x01\s*", "<br/>", s)


def verse(m):
    """Стихотворная цитата свёрстана таблицей: номер главы в первой ячейке,
    строки стиха по ячейкам. Становится абзацем, строки через перенос."""
    rows = re.findall(r"(?is)<tr>(.*?)</tr>", m.group(1))
    anchor, lines = "", []
    for row in rows:
        cells = re.findall(r"(?is)<td[^>]*>(.*?)</td>", row)
        for c in cells:
            a = re.search(r'(?is)<a name="(\d+)">', c)
            if a and not anchor:
                anchor = f'<a name="{a.group(1)}">{a.group(1)}.</a>'
                continue
            text = re.sub(r"(?is)<[^>]+>", "", c).strip()
            if text:
                lines.append(c.strip())
    return "<p>" + anchor + " " + "\x01".join(lines) + "</p>"


def parse(page):
    """Список абзацев: ("note", текст) для приписок по центру, ("ch", номер, текст) для глав."""
    page = re.sub(r"(?is)(?:<p>\s*)?<table align=\s*\"center\"[^>]*>(.*?)</table>(?:\s*</p>)?", verse, page)
    start = page.find('<a name="1">')
    if start < 0:
        raise ValueError("не нашла первую главу")
    head = page[:start]
    notes = [inline(m) for m in re.findall(r'(?is)<p align="center">([^<]*(?:<(?!/p)[^<]*)*)</p>', head)]
    notes = [n for n in notes if n and not re.fullmatch(r"[\d\s]+", n)]
    out = [("note", n) for n in notes]
    body = page[page.rfind("<p", 0, start):]
    for m in re.finditer(r'(?is)<p(?:\s[^>]*)?>(.*?)</p>', body):
        chunk = m.group(1)
        num = re.match(r'(?is)\s*<a name="(\d+)">\s*\d+\.?(?:&nbsp;|\s)*</a>(.*)', chunk)
        if num:
            out.append(("ch", int(num.group(1)), inline(num.group(2))))
        elif out and out[-1][0] == "ch":
            text = inline(chunk)
            if text:
                out.append(("p", text))
        if re.search(r"(?i)<hr", body[m.end():m.end() + 40]):
            break
    if not any(x[0] == "ch" for x in out):
        raise ValueError("главы не разобраны")
    return out


# Вёрстка та же, что у писем Сенеки (Tools\OneOff\seneca-letters.py): её
# Мастер одобрил на планшете. Отличие одно - номер главы в начале абзаца.
#
# Шрифт вшит. Remarkable переводит EPUB в PDF своими шрифтами: Paper Pro
# вместо Times New Roman ставил Noto Serif (так выглядит Сенека), а rM2 -
# EB Garamond, у которого мелкие строчные, и тот же кегль кажется мельче.
# Noto Serif (лицензия OFL) лежит в FONT_DIR, в книгу идёт урезанным до
# латиницы, кириллицы и знаков препинания.
FONT_DIR = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Roll", "fonts", "NotoSerif")
FONTS = [("NotoSerif-Regular", "normal", "normal"), ("NotoSerif-Italic", "normal", "italic"),
         ("NotoSerif-Bold", "bold", "normal"), ("NotoSerif-BoldItalic", "bold", "italic")]
FONT_URL = "https://github.com/notofonts/notofonts.github.io/raw/main/fonts/NotoSerif/hinted/ttf/{}.ttf"
FACES = "".join(f"@font-face {{ font-family: 'Noto Serif'; font-weight: {w}; font-style: {st}; "
                f"src: url(fonts/{n}.ttf); }}\n" for n, w, st in FONTS)
CSS = FACES + """\
body { font-family: 'Noto Serif', serif; margin: 0 8pt 0 0; padding: 0; }
h1 { font-size: 1.5em; font-weight: bold; text-align: center; margin: 1em 0 0.3em 0; page-break-after: avoid; }
p.sub { text-align: center; font-style: italic; text-indent: 0; margin: 0 2em 1.5em 2em; }
p { text-indent: 1.5em; margin: 0; text-align: justify; }
p.place { text-align: center; font-style: italic; text-indent: 0; margin: 0 0 0.8em 0; }
p.verse { text-indent: 0; text-align: left; margin: 0.6em 0 0.6em 2em; }
b.n { font-weight: bold; }
"""


_subset = {}


def font_bytes(name):
    """Шрифт, урезанный до нужных знаков; качается, если его нет в FONT_DIR."""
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
    sub.populate(unicodes=list(range(0x20, 0x250)) + list(range(0x400, 0x530)) + list(range(0x2000, 0x2070)) + [0x2116])
    sub.subset(font)
    path = os.path.join(tempfile.gettempdir(), name + ".subset.ttf")
    subset.save_font(font, path, opts)
    with open(path, "rb") as f:
        _subset[name] = f.read()
    return _subset[name]


def build(n, out_dir):
    items = parse(fetch(n))
    title = TITLES[n]
    name = f"{n:02d} - {title}"
    book_title = f"Марк Аврелий. Наедине с собой. Книга {ROMAN[n]}"
    parts = [f"<h1>Книга {ROMAN[n]}</h1>", f'<p class="sub">{html.escape(title)}</p>']
    for it in items:
        if it[0] == "note":
            parts.append(f'<p class="place">{it[1]}</p>')
        elif it[0] == "ch":
            text = it[2]
            # Глава-стихи (VII.38, 40, 41, 50): номер отдельной строкой, стих с отступом.
            if "<br/>" in text and not re.search(r"[.!?…»]\s*\S", text.split("<br/>")[0]):
                parts.append(f'<p><b class="n">{it[1]}.</b></p>')
                parts.append(f'<p class="verse">{text}</p>')
            else:
                parts.append(f'<p><b class="n">{it[1]}.</b> {text}</p>')
        else:
            parts.append(f"<p>{it[1]}</p>")
    xhtml = ('<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n'
             '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ru"><head><meta charset="utf-8"/>'
             f'<title>{html.escape(book_title)}</title><link rel="stylesheet" href="style.css"/></head>'
             "<body>" + "\n".join(parts) + "</body></html>")
    uid = str(uuid.uuid5(uuid.NAMESPACE_URL, URL.format(n)))
    opf = ('<?xml version="1.0" encoding="utf-8"?>\n'
           '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">'
           '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
           f'<dc:identifier id="id">urn:uuid:{uid}</dc:identifier>'
           f"<dc:title>{html.escape(name)}</dc:title>"
           "<dc:creator>Марк Аврелий Антонин</dc:creator>\n"
           "<dc:contributor>Перевод А. К. Гаврилова</dc:contributor>"
           "<dc:language>ru</dc:language>"
           '<meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>'
           "</metadata><manifest>"
           '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
           '<item id="css" href="style.css" media-type="text/css"/>'
           '<item id="text" href="text.xhtml" media-type="application/xhtml+xml"/>'
           + "".join(f'<item id="f{i}" href="fonts/{f[0]}.ttf" media-type="font/ttf"/>' for i, f in enumerate(FONTS)) +
           '</manifest><spine><itemref idref="text"/></spine></package>')
    nav = ('<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n'
           '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><meta charset="utf-8"/><title>Оглавление</title></head>'
           f'<body><nav epub:type="toc"><ol><li><a href="text.xhtml">Книга {ROMAN[n]}</a></li></ol></nav></body></html>')
    container = ('<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                 '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, name + ".epub")
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/container.xml", container, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/content.opf", opf, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/nav.xhtml", nav, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/style.css", CSS, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("OEBPS/text.xhtml", xhtml, compress_type=zipfile.ZIP_DEFLATED)
        for f in FONTS:
            z.writestr(f"OEBPS/fonts/{f[0]}.ttf", font_bytes(f[0]), compress_type=zipfile.ZIP_DEFLATED)
        lic = os.path.join(FONT_DIR, "OFL.txt")
        if os.path.exists(lic):
            z.write(lic, "OEBPS/fonts/OFL.txt", compress_type=zipfile.ZIP_DEFLATED)
    chapters = sum(1 for x in items if x[0] == "ch")
    return path, chapters


# PDF под rM2. Его читалка EPUB всегда рисует своим EB Garamond, вшитый
# шрифт игнорирует. Сенека выглядит иначе только потому, что её PDF
# свёрстан ещё на Paper Pro (Noto Serif). Поэтому для rM2 книга идёт готовым
# PDF с теми же числами, что у Сенеки: страница 445x594 пт, поля 31,7 пт,
# кегль 12,1 пт, шаг строки 16,5 пт; справа ещё 8 пт, как margin у body.
PAGE = (445, 594)
MARGIN = 31.7


def build_pdf(n, out_dir):
    import fitz
    items = parse(fetch(n))
    title = TITLES[n]
    name = f"{n:02d} - {title}"
    parts = [f"<h1>Книга {ROMAN[n]}</h1>", f'<p class="sub">{html.escape(title)}</p>']
    for it in items:
        if it[0] == "note":
            parts.append(f'<p class="place">{it[1]}</p>')
        elif it[0] == "ch":
            text = it[2]
            if "<br/>" in text and not re.search(r"[.!?…»]\s*\S", text.split("<br/>")[0]):
                parts.append(f'<p><b>{it[1]}.</b></p>')
                parts.append(f'<p class="verse">{text}</p>')
            else:
                parts.append(f'<p><b>{it[1]}.</b> {text}</p>')
        else:
            parts.append(f"<p>{it[1]}</p>")
    for f in FONTS:
        font_bytes(f[0])
    css = ("".join(f"@font-face {{ font-family: NotoSerif; font-weight: {w}; font-style: {st}; src: url({nm}.subset.ttf); }}\n"
                   for nm, w, st in FONTS) +
           "body { font-family: NotoSerif; font-size: 12.1pt; line-height: 16.5pt; margin: 0; }\n"
           "h1 { font-size: 24.1pt; line-height: 30pt; font-weight: bold; text-align: center; margin: 0 0 6pt 0; }\n"
           "p { text-indent: 18pt; margin: 0; text-align: justify; }\n"
           "p.sub { text-align: center; font-style: italic; text-indent: 0; margin: 0 24pt 18pt 24pt; }\n"
           "p.place { text-align: center; font-style: italic; text-indent: 0; margin: 0 0 10pt 0; }\n"
           "p.verse { text-indent: 0; text-align: left; margin: 7pt 0 7pt 24pt; }\n")
    story = fitz.Story(html="<body>" + "\n".join(parts) + "</body>", user_css=css,
                       archive=fitz.Archive(tempfile.gettempdir()))
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, name + ".pdf")
    writer = fitz.DocumentWriter(path)
    rect = fitz.Rect(0, 0, *PAGE)
    where = fitz.Rect(MARGIN, MARGIN, PAGE[0] - MARGIN - 8, PAGE[1] - MARGIN)
    more = True
    while more:
        dev = writer.begin_page(rect)
        more, _ = story.place(where)
        story.draw(dev)
        writer.end_page()
    writer.close()
    doc = fitz.open(path)
    doc.set_metadata({"title": name, "author": "Марк Аврелий Антонин", "subject": "Наедине с собой. Перевод А. К. Гаврилова"})
    doc.saveIncr()
    return path, doc.page_count


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("books", nargs="*", type=int)
    ap.add_argument("--out", default=os.path.join(tempfile.gettempdir(), "marcus", "out"))
    ap.add_argument("--pdf", action="store_true", help="готовый PDF для rM2 вместо EPUB")
    a = ap.parse_args()
    for n in a.books or range(1, 13):
        if a.pdf:
            path, pages = build_pdf(n, a.out)
            print(f"{os.path.basename(path)}  страниц {pages}")
        else:
            path, chapters = build(n, a.out)
            print(f"{os.path.basename(path)}  глав {chapters}")


if __name__ == "__main__":
    main()
