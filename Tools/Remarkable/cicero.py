# -*- coding: utf-8 -*-
"""Цицерон с ancientrome.ru целиком в PDF для Remarkable, деревом папок.

Использование:
    python cicero.py                         # всё
    python cicero.py --only Речи Письма      # выборочно, по разделам
    python cicero.py --out DIR               # по умолчанию %TEMP%\\cicero\\out

На выходе дерево, которое booklib.upload_tree зальёт на планшет как есть:
    Философия\\NN - трактат.pdf, многотомные - папкой NN - трактат\\Книга K.pdf
    Об ораторском искусстве\\ так же
    Речи\\NN - речь.pdf, по хронологии
    Письма\\NN - годы, письма A-B.pdf, по годам, большие годы частями;
           Фрагменты писем.pdf

Страница сайта - t.htm?a=<id> в windows-1251, все тексты свёрстаны одним
движком. Текст - div.otext. До первой разметки параграфа (<a name="001">)
у трактатов и речей стоит редакционное предисловие, его отрезаем по
последнему <div class=hr> перед ним. Примечания (div.prim, li id="nN")
встают прямо в текст на место сноски, курсивом в квадратных скобках, как в
письмах Сенеки (Tools\\OneOff\\seneca-letters.py); текстологические
пометки [1] (id="tba") выброшены. Сноска бывает и на целую фразу (a class="l2"),
тогда примечание встаёт после фразы. Номера глав и параграфов «(II, 3)»
остаются: по ним Цицерона цитируют. Стихи из таблиц - p.verse.

Страницы кэшируются в %TEMP%\\cicero-cache. Вёрстка и шрифт - booklib.py.
"""
import argparse
import html
import json
import os
import re
import shutil
import sys
import tempfile
import time
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from booklib import render_pdf  # noqa: E402

URL = "https://ancientrome.ru/antlitr/t.htm?a={}"
AUTHOR = "Марк Туллий Цицерон"
CACHE = os.path.join(tempfile.gettempdir(), "cicero-cache")

# Трактат: (название, подзаголовок, [(id, книга или None, подзаголовок книги)]).
PHILOSOPHY = [
    ("О государстве", None, [(1414870001 + i, i + 1, None) for i in range(6)]),
    ("О законах", None, [(1414880001 + i, i + 1, None) for i in range(3)]),
    ("Парадоксы стоиков", None, [(1422278248, None, None)]),
    ("Учение академиков", None, [(1435230001, 1, "вторая редакция"),
                                 (1435230002, 2, "Лукулл. Первая редакция")]),
    ("О пределах блага и зла", None, [(1414890001 + i, i + 1, None) for i in range(5)]),
    ("Тускуланские беседы", None, [(1422368001 + i, i + 1, sub) for i, sub in enumerate(
        ["О презрении к смерти", "О преодолении боли", "Об утешении в горе", "О страстях",
         "О самодовлеющей добродетели"])]),
    ("О природе богов", None, [(1422369001 + i, i + 1, None) for i in range(3)]),
    ("О дивинации", None, [(1407606590, 1, None), (1407678638, 2, None)]),
    ("О судьбе", None, [(1422970723, None, None)]),
    ("О старости", "Катон Старший", [(1423060633, None, None)]),
    ("О дружбе", "Лелий", [(1423774816, None, None)]),
    ("Об обязанностях", None, [(1423775001 + i, i + 1, None) for i in range(3)]),
]

ORATORY = [
    ("Об ораторе", None, [(1423777001 + i, i + 1, None) for i in range(3)]),
    ("Брут", "или О знаменитых ораторах", [(1423777004, None, None)]),
    ("Оратор", None, [(1423777005, None, None)]),
    ("О наилучшем роде ораторов", "О переводчиках", [(1285148370, None, None)]),
    ("Топика", None, [(1285866898, None, None)]),
]

# Речи двух переводов сайта сведены в одну хронологию.
SPEECHES = [
    (1267351001, "За Публия Квинкция", "81 г."),
    (1267350001, "В защиту Секста Росция из Америй", "80 г."),
    (1267351003, "За Квинта Росция, актёра", "ок. 76 г."),
    (1267351011, "За Марка Туллия", "71 г."),
    (1267351004, "Дивинация против Квинта Цецилия", "70 г."),
    (1267350002, "Против Верреса. Первая сессия", "70 г."),
    (1267351006, "Против Верреса. Вторая сессия, речь 1. О городской претуре", "70 г."),
    (1267351007, "Против Верреса. Вторая сессия, речь 2. О сицилийском наместничестве", "70 г."),
    (1267351008, "Против Верреса. Вторая сессия, речь 3. О хлебном деле", "70 г."),
    (1267350003, "Против Верреса. Вторая сессия, речь 4. О предметах искусства", "70 г."),
    (1267350004, "Против Верреса. Вторая сессия, речь 5. О казнях", "70 г."),
    (1267351012, "За Марка Фонтея", "69 г."),
    (1267351013, "За Авла Цецину", "69 г."),
    (1267350005, "О Манилиевом законе", "66 г."),
    (1267350006, "В защиту Авла Клуенция Габита", "66 г."),
    (1267351016, "Первая аграрная речь", "63 г."),
    (1267350007, "Вторая аграрная речь", "63 г."),
    (1267351018, "Третья аграрная речь", "63 г."),
    (1267350008, "В защиту Гая Рабирия", "63 г."),
    (1267350009, "Первая речь против Катилины", "63 г."),
    (1267350010, "Вторая речь против Катилины", "63 г."),
    (1267350011, "Третья речь против Катилины", "63 г."),
    (1267350012, "Четвёртая речь против Катилины", "63 г."),
    (1267350013, "В защиту Луция Лициния Мурены", "63 г."),
    (1267350014, "В защиту Публия Корнелия Суллы", "62 г."),
    (1267350015, "В защиту поэта Авла Лициния Архия", "62 г."),
    (1414665440, "В защиту Луция Валерия Флакка", "59 г."),
    (1267350016, "В сенате по возвращении из изгнания", "57 г."),
    (1266867701, "К народу по возвращении из изгнания", "57 г."),
    (1267350017, "О своём доме", "57 г."),
    (1267350018, "В защиту Публия Сестия", "56 г."),
    (1267350019, "В защиту Марка Целия Руфа", "56 г."),
    (1267350020, "Об ответах гаруспиков", "56 г."),
    (1267350021, "О консульских провинциях", "56 г."),
    (1414760387, "В защиту Луция Корнелия Бальба", "56 г."),
    (1267350022, "В защиту Тита Анния Милона", "52 г."),
    (1267350023, "По поводу возвращения Марка Клавдия Марцелла", "46 г."),
    (1267350024, "В защиту Квинта Лигария", "46 г."),
    (1597582963, "В защиту царя Дейотара", "45 г."),
    (1267350025, "Первая филиппика против Марка Антония", "44 г."),
    (1267350026, "Вторая филиппика против Марка Антония", "44 г."),
    (1267350027, "Четырнадцатая филиппика против Марка Антония", "43 г."),
    (1365953675, "Инвектива против Гая Саллюстия Криспа", "приписывается Цицерону"),
]

LETTER_FIRST = 1345960001
FRAGMENTS = [1345970001 + i for i in range(16)]
BUNDLE_MIN, BUNDLE_MAX = 15, 40
# С письма 916 издание собирает письма, датированные приблизительно (61-43 гг.).
UNDATED_FROM = 916


def fetch(page_id):
    path = os.path.join(CACHE, f"{page_id}.html")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            text = f.read()
        if "</html>" in text[-2000:]:
            return text
    req = urllib.request.Request(URL.format(page_id), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = r.read().decode("cp1251")
    os.makedirs(CACHE, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    time.sleep(0.3)
    return text


NOTE_REF = re.compile(r'(?is)<sup>\s*<a href="#n(\w+)"[^>]*>\s*\w+\s*</a>\s*</sup>')
# Сноска на фразу: <a class="l2" href="#nN">фраза</a>; примечание встаёт после фразы.
NOTE_SPAN = re.compile(r'(?is)<a class="?l2"? href="#n(\w+)"[^>]*>(.*?)</a>')
NOTE_STAR = re.compile(r'(?is)<a href="#n(\w+)"[^>]*>\s*\*\s*</a>')


def clean(s, notes=None):
    """Строчная разметка: оставить i, b, br; сноску заменить примечанием."""
    s = s.replace("\u00ad", "").replace("&shy;", "")
    if notes is not None:
        s = NOTE_SPAN.sub(lambda m: f"{m.group(2)}\x04{m.group(1)}\x05", s)
        s = NOTE_REF.sub(lambda m: f"\x04{m.group(1)}\x05", s)
        s = NOTE_STAR.sub(lambda m: f"\x04{m.group(1)}\x05", s)
    s = re.sub(r'(?is)<font class="?ud"?>.*?</font>', "", s)
    s = re.sub(r"(?is)<sup>.*?</sup>", "", s)
    s = re.sub(r'(?is)<a [^>]*href="#n\w*"[^>]*>.*?</a>', "", s)
    s = re.sub(r"(?is)<div align=\"?right\"?>(.*?)</div>", r"\1<br>", s)
    s = re.sub(r"(?i)<br\s*/?>", "\x01", s)
    s = re.sub(r"(?i)<(/?)(i|em)\b[^>]*>", "\x02\\1i\x03", s)
    s = re.sub(r"(?i)<(/?)(b|strong)\b[^>]*>", "\x02\\1b\x03", s)
    s = re.sub(r"(?s)<[^>]+>", "", s)
    s = html.unescape(s).replace("\u0301", "")
    s = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    s = s.replace("\x02", "<").replace("\x03", ">")
    s = re.sub(r"[ \t\r\n]+", " ", s)
    s = re.sub(r" ?\x01 ?", "<br/>", s).strip()
    s = re.sub(r"^(<br/>)+|(<br/>)+$", "", s)
    s = re.sub(r"<i>\s*</i>", "", s)
    if notes is not None:
        def note(m):
            text = notes.get(m.group(1))
            return f' <span class="note">[{text}]</span>' if text else ""
        s = re.sub(r"\s*\x04(\w+)\x05", note, s)
    return s.replace("\x04", "").replace("\x05", "")


def parse_notes(page):
    notes = {}
    i = page.find('class="prim"')
    if i < 0:
        return notes
    prim = page[i:page.find('<div class="ignored">', i)]
    # Нынешняя разметка - <li id="nN">, в снимках 2015-2018 годов из веб-архива
    # - <p><sup><a href="#tN" name="nN">N</a></sup>...</p>.
    found = list(re.finditer(r'(?is)<li id="?n(\w+)"?>(.*?)(?=<li id=|</div>|$)', prim)) or \
        list(re.finditer(r'(?is)<p>\s*<sup><a href="#t\w+" name="?n(\w+)"?>\w+</a></sup>(.*?)</p>', prim))
    for m in found:
        text = re.sub(r"(?is)^\s*<sup>.*?</sup>", "", m.group(2))
        text = re.sub(r"(?is)</li>\s*$", "", text.strip())
        text = clean(text)
        if text:
            notes[m.group(1)] = text
    return notes


def table(m, notes):
    """Стихи и цитаты сайт верстает таблицей: в первой ячейке бывает номер
    параграфа, в остальных строки стиха, внизу подпись переводчика."""
    out = []
    for cell in re.finditer(r"(?is)<td([^>]*)>(.*?)</td>", m.group(0)):
        attrs, inner = cell.group(1), cell.group(2)
        text = clean(inner, notes)
        if not text:
            continue
        if "citaut" in attrs:
            out.append(f'\n<p class="citaut" data-c>{text}</p>\n')
        elif re.fullmatch(r"\([^)]{1,30}\)", text):
            out.append(f'\n<p class="p0" data-c>{text}</p>\n')
        else:
            out.append(f'\n<p class="verse" data-c>{text}</p>\n')
    return "".join(out)


def body(page, letter=False):
    """HTML тела страницы: p, h2 (письмо), h4 (раздел внутри книги)."""
    notes = parse_notes(page)
    s = page.find('<div class="otext">')
    e = page.find('<div class="ignored">', s)
    if s < 0 or e < 0:
        raise ValueError("не нашла текст на странице")
    t = page[s + len('<div class="otext">'):e].replace("&shy;", "")
    first = re.search(r'<a name="?0*1"?>', t)
    if first and not letter:
        cut = t.rfind("<div class=hr>", 0, first.start())
        if cut >= 0:
            t = t[cut:]
    t = re.sub(r"(?is)<div class=\"?ogl\"?>.*?</div>", "", t)
    t = re.sub(r"(?is)<table.*?</table>", lambda m: table(m, notes), t)
    t = re.sub(r"(?is)<div class=\"?hr\"?></div>", "", t)
    if letter:
        t = re.sub(r"(?is)<h3>\s*ФРАГМЕНТЫ ПИСЕМ\s*</h3>", "", t)
        t = re.sub(r"(?is)<h3>(.*?)</h3>", lambda m: f"\n<h2>{clean(m.group(1))}</h2>\n", t)
        t = re.sub(r"(?is)<div class=\"?h7\"?>(.*?)</div>", lambda m: f'\n<p class="ref" data-c>{clean(m.group(1))}</p>\n', t)
        t = re.sub(r"(?is)<h4>(.*?)</h4>", lambda m: f'\n<p class="date" data-c>{clean(m.group(1), notes)}</p>\n', t)
        t = re.sub(r"(?is)<blockquote>(.*?)</(?:blockquote|p)>", lambda m: f'\n<p class="greet" data-c>{clean(m.group(1), notes)}</p>\n', t)
    t = re.sub(r"(?is)<h[34]>(.*?)</h[34]>|<div class=\"?h4\"?>(.*?)</div>",
               lambda m: f"\n<h4>{clean(m.group(1) or m.group(2))}</h4>\n", t)
    t = re.sub(r"(?is)<center>(.*?)</center>", lambda m: f'\n<p class="center" data-c>{clean(m.group(1), notes)}</p>\n', t)
    t = re.sub(r"(?is)<div align=\"?center\"?>(.*?)</div>",
               lambda m: f'\n<p class="center" data-c>{clean(m.group(1), notes)}</p>\n', t)
    t = re.sub(r"(?is)<div class=\"?cit\"?>", '<p class="cit">', t)
    t = re.sub(r"(?is)<div class=\"?s05\"?>", "<p>", t)
    t = re.sub(r"(?i)</div>", "", t)

    out = []
    for m in re.finditer(r'(?is)<(p|h2|h4)((?:\s[^>]*)?)>(.*?)(?=<p[\s>]|<h2>|<h4>|\Z)', t):
        tag, attrs, inner = m.group(1).lower(), m.group(2), m.group(3)
        inner = re.sub(r"(?is)</(p|h2|h4)>\s*$", "", inner.strip())
        if tag in ("h2", "h4"):
            text = clean(inner)
            if text:
                out.append(f"<{tag}>{text}</{tag}>")
            continue
        cls = re.search(r'class="?(\w+)', attrs)
        cls = cls.group(1) if cls else ""
        text = inner.split("</p>")[0].strip() if "data-c" in attrs else clean(inner, notes)
        if not text:
            continue
        if cls in ("verse", "citaut", "center", "cit", "p0", "ref", "date", "greet"):
            out.append(f'<p class="{cls}">{text}</p>')
        else:
            out.append(f"<p>{text}</p>")
    if not out:
        raise ValueError("текст не разобран")
    return out


def head(title, sub):
    parts = [f"<h1>{html.escape(title)}</h1>"]
    parts.append(f'<p class="sub">{html.escape(sub) if sub else "&#160;"}</p>')
    return parts


def build_works(works, folder, out):
    made = []
    for n, (title, sub, books) in enumerate(works, 1):
        if len(books) == 1:
            page_id, _, bsub = books[0]
            name = f"{n:02d} - {title}"
            path = os.path.join(out, folder, name + ".pdf")
            parts = head(title, sub or bsub) + body(fetch(page_id))
            made.append((path, render_pdf("\n".join(parts), path, title, AUTHOR, title)))
            continue
        for page_id, book, bsub in books:
            name = f"{title}. Книга {book}"
            path = os.path.join(out, folder, f"{n:02d} - {title}", name + ".pdf")
            parts = head(title, ", ".join(x for x in [f"Книга {book}", bsub] if x)) + body(fetch(page_id))
            made.append((path, render_pdf("\n".join(parts), path, name, AUTHOR, title)))
    return made


def build_speeches(out):
    made = []
    for n, (page_id, title, when) in enumerate(SPEECHES, 1):
        path = os.path.join(out, "Речи", f"{n:02d} - {title}.pdf")
        parts = head(title, when) + body(fetch(page_id))
        made.append((path, render_pdf("\n".join(parts), path, title, AUTHOR, "Речи")))
    return made


def letter_ids():
    ids = json.load(open(os.path.join(CACHE, "_ids.json"), encoding="utf-8"))
    nums = sorted(int(a) - LETTER_FIRST + 1 for a in ids if a.startswith("134596") and a != "1345960000")
    return nums


def letter_year(parts, last):
    for p in parts:
        if 'class="date"' in p:
            years = re.findall(r"(\d{2,3})\s*г", p)
            if years:
                return int(years[-1])
    return last


def build_letters(out):
    letters, year = [], None
    for num in letter_ids():
        parts = body(fetch(LETTER_FIRST + num - 1), letter=True)
        year = letter_year(parts, year)
        letters.append((num, year, parts))

    bundles, cur = [], []
    for item in letters:
        if cur and (len(cur) >= BUNDLE_MAX or item[0] == UNDATED_FROM or
                    (item[1] != cur[-1][1] and len(cur) >= BUNDLE_MIN)):
            bundles.append(cur)
            cur = []
        cur.append(item)
    if cur:
        bundles.append(cur)

    made = []
    for n, b in enumerate(bundles, 1):
        y0, y1 = b[0][1], b[-1][1]
        years = f"{y0} г." if y0 == y1 else f"{y0}–{y1} гг."
        if b[0][0] >= UNDATED_FROM:
            years = "без точной даты"
        label = f"{years}, письма {b[0][0]}–{b[-1][0]}"
        path = os.path.join(out, "Письма", f"{n:02d} - {label}.pdf")
        era = "" if b[0][0] >= UNDATED_FROM else " до н. э."
        parts = head("Письма", f"{years}{era}, письма {b[0][0]}–{b[-1][0]}")
        for _, _, p in b:
            parts += p
        made.append((path, render_pdf("\n".join(parts), path, f"Письма, {label}", AUTHOR, "Письма")))

    parts = head("Фрагменты писем", None)
    for page_id in FRAGMENTS:
        parts += body(fetch(page_id), letter=True)
    path = os.path.join(out, "Письма", "Фрагменты писем.pdf")
    made.append((path, render_pdf("\n".join(parts), path, "Фрагменты писем", AUTHOR, "Письма")))
    return made


SECTIONS = {
    "Философия": lambda out: build_works(PHILOSOPHY, "Философия", out),
    "Об ораторском искусстве": lambda out: build_works(ORATORY, "Об ораторском искусстве", out),
    "Речи": build_speeches,
    "Письма": build_letters,
}


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", choices=list(SECTIONS))
    ap.add_argument("--out", default=os.path.join(tempfile.gettempdir(), "cicero", "out"))
    a = ap.parse_args()
    for name in a.only or SECTIONS:
        shutil.rmtree(os.path.join(a.out, name), ignore_errors=True)
        for path, pages in SECTIONS[name](a.out):
            print(f"{os.path.relpath(path, a.out)}  страниц {pages}", flush=True)


if __name__ == "__main__":
    main()
