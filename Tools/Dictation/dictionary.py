"""Словарь диктовки этой машины: замены слов после распознавания.

Файл dictionary.txt лежит рядом с логом, в %LOCALAPPDATA%\\Roll\\dictation, а
не в репозитории: на рабочей машине нужны рабочие термины, дома - свои.
ptt.py перечитывает его перед каждой фразой, перезапуск не нужен.

Строка файла - одно правило:

    ru: so, соу, сау => SAW

Слева через запятую - как модель пишет слово, справа - как надо. Слова
сравниваются целиком и без учёта регистра. Приставка ru: или en: ограничивает
правило фразами на этом языке; без неё правило действует везде. Пустые
строки и строки с # пропускаются.

Подсказать слово модели не получается: SAW на слух и есть "so", и Whisper
пишет SO и с этим словом в промпте, и с hotwords (замер 10 декабря 2026 на
двух записях). Поэтому словарь правит готовый текст, а приставка языка
нужна, чтобы не трогать обычное английское "so" в английских фразах.
"""
import os
import re

TEMPLATE = """\
# Словарь диктовки этой машины, см. Tools\\Dictation\\dictionary.py.
# Строка: как модель пишет слово => как надо. Варианты слева через запятую,
# слова целиком, регистр не важен. ru: или en: в начале - только во фразах
# на этом языке. Правки действуют со следующей фразы.
#
# ru: so, соу, сау => SAW
"""

CYRILLIC = re.compile(r"[а-яё]", re.IGNORECASE)
LATIN = re.compile(r"[a-z]", re.IGNORECASE)


def phrase_language(text):
    """ru или en по тому, каких букв во фразе больше."""
    return "ru" if len(CYRILLIC.findall(text)) >= len(LATIN.findall(text)) else "en"


class Dictionary:
    def __init__(self, path, log):
        self.path = path
        self.log = log
        self.mtime = None
        self.rules = []
        if not os.path.exists(path):
            try:
                with open(path, "w", encoding="utf-8") as f:
                    f.write(TEMPLATE)
            except OSError:
                pass

    def reload(self):
        try:
            mtime = os.path.getmtime(self.path)
        except OSError:
            self.rules, self.mtime = [], None
            return
        if mtime == self.mtime:
            return
        self.mtime = mtime
        rules = []
        with open(self.path, encoding="utf-8-sig") as f:
            for number, line in enumerate(f, 1):
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                scope = None
                m = re.match(r"(ru|en)\s*:\s*(.*)", line, re.IGNORECASE)
                if m:
                    scope, line = m.group(1).lower(), m.group(2)
                left, sep, right = line.partition("=>")
                words = [w.strip() for w in left.split(",") if w.strip()]
                if not sep or not words or not right.strip():
                    self.log.info("Dictionary line %d skipped: %s", number, line)
                    continue
                pattern = re.compile(r"(?<![\w-])(?:%s)(?![\w-])" % "|".join(map(re.escape, words)),
                                     re.IGNORECASE)
                rules.append((scope, pattern, right.strip()))
        self.rules = rules
        self.log.info("Dictionary: %d rules from %s", len(rules), self.path)

    def apply(self, text, language=None):
        self.reload()
        if not self.rules or not text:
            return text
        language = language or phrase_language(text)
        for scope, pattern, replacement in self.rules:
            if scope in (None, language):
                text = pattern.sub(lambda _: replacement, text)
        return text
