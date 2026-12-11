# -*- coding: utf-8 -*-
"""Проверка своего мода .qmd.in по исходникам интерфейса до пробы на планшете.

    python check-qmd.py <мод.qmd.in> <папка qrc прошивки>

Ошибка QML в моде (например, присвоение свойству только для чтения) не видна
при загрузке мода: интерфейс падает позже, когда строит экран с изменённым
файлом, и падает целиком. Скрипт ищет такие места заранее, эвристикой: для
каждого типа, который мод создаёт во вставке ({...} после INSERT или WITH),
собирает по исходникам прошивки, какие свойства у этого типа задают
стандартные экраны и сам файл типа. Свойство, которое мод задаёт, а прошивка
нигде, - подозрительное: так 10 декабря 2026 нашлось бы "type" у ToolbarTool
в 3.30. Свойства, объявленные в самой вставке (property ...), и id не
проверяются. Чистый вывод не значит, что мод верен, - только что этого класса
ошибок нет. Исходники достаёт extract-qrc.py, см. скилл remarkable-mods.
"""
import os
import re
import sys
from collections import defaultdict

OPEN = re.compile(r"^\s*([A-Z][\w.]*)\s*\{\s*$")
ASSIGN = re.compile(r"^\s*([a-z_][\w.]*)\s*:(?!:)")
PROP = re.compile(r"^\s*(?:readonly\s+|required\s+|default\s+)*property\s+[\w<>.]+\s+(\w+)")
SKIP = {"id"}


def plain(text):
    text = re.sub(r"~&([\w.]+)&~", r"\1", text)
    return re.sub(r"\[\[\"?([^\]]+)\]\]", r"\1", text)


def walk(lines, on_assign, on_prop=None):
    """Обход блоков QML: прямые члены блока "Тип {" отдаются с именем типа."""
    stack = []  # (глубина, на которой открыт блок, тип)
    depth = 0
    for line in lines:
        code = re.sub(r"//.*$", "", re.sub(r'"(?:[^"\\]|\\.)*"', '""', line))
        m = OPEN.match(code)
        if m:
            stack.append((depth, m.group(1)))
        elif stack and depth == stack[-1][0] + 1:
            owner = stack[-1][1]
            prop = PROP.match(code)
            if prop:
                if on_prop:
                    on_prop(owner, prop.group(1))
            else:
                a = ASSIGN.match(code)
                if a:
                    on_assign(owner, a.group(1).split(".")[0], line.strip())
        depth += code.count("{") - code.count("}")
        while stack and depth <= stack[-1][0]:
            stack.pop()


def stock_props(qrc):
    """Тип -> свойства, которые прошивка ему задаёт или объявляет. Свойства
    корня файла Name.qml засчитываются и типу Name."""
    known = defaultdict(set)
    for base, _, files in os.walk(qrc):
        for f in files:
            if not f.endswith(".qml"):
                continue
            lines = open(os.path.join(base, f), encoding="utf-8", errors="replace").read().splitlines()
            first = next((l for l in lines if OPEN.match(l)), None)
            if first is None:
                continue
            own, root = f[:-4], OPEN.match(first).group(1)
            known[own]

            def add(t, p, *_):
                known[t.split(".")[-1]].add(p)
                if t == root:
                    known[own].add(p)
            walk(lines, add, add)
    return known


def inserts(text):
    """Куски кода вставок: от "{" после INSERT/WITH до парной "}"."""
    for m in re.finditer(r"\b(?:INSERT|WITH)\s*\{", text):
        i, depth = m.end(), 1
        while depth and i < len(text):
            depth += {"{": 1, "}": -1}.get(text[i], 0)
            i += 1
        yield text[text.rfind("\n", 0, m.start()) + 1:m.start()], text[m.end():i - 1]


def main():
    src, qrc = sys.argv[1:3]
    known = stock_props(qrc)
    text = plain(open(src, encoding="utf-8").read())
    issues = []
    for head, body in inserts(text):
        declared = set(PROP.findall(body))
        def check(t, p, line):
            if t is None or p in SKIP or p in declared or p.startswith("on") and p[2:3].isupper():
                return
            short = t.split(".")[-1]
            if short not in known:
                issues.append(f"тип {t} не найден в прошивке: {line}")
            elif p not in known[short]:
                issues.append(f"{t}.{p} нигде не задаётся в прошивке: {line}")
        walk(body.splitlines(), check)
    for i in issues:
        print("ПОДОЗРИТЕЛЬНО:", i)
    print("проверено вставок:", sum(1 for _ in inserts(text)), "замечаний:", len(issues))
    sys.exit(1 if issues else 0)


if __name__ == "__main__":
    main()
