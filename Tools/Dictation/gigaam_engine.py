"""GigaAM v4 от Сбера как второй движок распознавания для ptt.py и bench.py.

GigaAM v4 обучена на русском и английском вместе и, по замерам авторов,
точнее Whisper large-v3 на русском. Замер декабря 2026 на RTX 4090, пять
фраз по 8-12 с, у каждой своя длина, как в живой диктовке: около 0.08 с на
фразу против 0.16 с у turbo. Русский
текст почти тот же, но английские слова в русской фразе e2e-голова пишет
кириллицей: "canvas" выходит "кенвас". Поэтому GigaAM - не основной
движок, а для пробы, включается Start-Dictation -Engine gigaam или в пульте.

У модели две головы: e2e пишет со знаками препинания и заглавными, raw -
без них, строчными, но английские слова чаще оставляет латиницей. Диктовка
берёт e2e, raw доступна для замеров в bench.py.

Веса берутся с Hugging Face (ai-sage/GigaAM-v4, ветка rnnt), а не с CDN
Сбера, которым качает сам пакет gigaam: тот отдаёт 0.3 МБ/с против 13 МБ/с,
и 486 МБ шли бы 25 минут. Модель собирается из config.json и
model.safetensors тем же загрузчиком gigaam, что и его собственные .ckpt.
Как и Whisper, сперва ищем в кэше без сети.

На видеокарте Intel (Arc 140V, PyTorch 2.11 для XPU) GigaAM не быстрее
процессора, замер декабря 2026 на пяти живых фразах: каждую новую длину
звука XPU сперва компилирует, и фраза идёт около 1 с против 0.3-0.7 с на
процессоре; повтор той же длины равен процессору. У живых фраз длина всегда
новая, поэтому без NVIDIA GigaAM считается на процессоре.

Пакет gigaam читает звук из файла через ffmpeg. Диктовке нужен массив из
памяти, поэтому load_audio в gigaam.model подменяется: массив numpy идёт
прямо в модель, строка - как раньше, через ffmpeg.
"""
import json
import os

import numpy as np

REPO = "ai-sage/GigaAM-v4"
REVISION = "rnnt"
FILES = ["config.json", "model.safetensors", "*_tokenizer.model"]
SR = 16000
# gigaam.transcribe не берёт больше 30 с, а transcribe_longform требует
# отдельной модели VAD. Длинную фразу режем сами, по самому тихому месту в
# последних 5 с каждого куска, чтобы не разрубить слово.
CHUNK = 25 * SR
SEEK = 5 * SR


def _snapshot(log):
    from huggingface_hub import snapshot_download
    try:
        return snapshot_download(REPO, revision=REVISION, allow_patterns=FILES, local_files_only=True)
    except Exception:  # noqa: BLE001 - нет в кэше, первый запуск
        log.info("GigaAM %s not in cache, downloading", REPO)
        return snapshot_download(REPO, revision=REVISION, allow_patterns=FILES)


class GigaAM:
    def __init__(self, model, device, head):
        self.model = model
        self.device = device
        self.head = head
        self.speech = 0.0

    def transcribe(self, audio, head=None):
        """Текст фразы; сколько в ней речи, секунд, - в self.speech.

        Тишину отрезает тот же детектор речи Silero, что faster-whisper
        включает у Whisper (vad_filter=True), с теми же настройками. Без него
        GigaAM на двух секундах шума комнаты писала "Да.".
        """
        from faster_whisper.vad import get_speech_timestamps
        head = head or self.head
        audio = np.ascontiguousarray(audio, dtype=np.float32)
        spans = get_speech_timestamps(audio)
        self.speech = sum(s["end"] - s["start"] for s in spans) / SR
        if not spans:
            return ""
        speech = np.concatenate([audio[s["start"]:s["end"]] for s in spans])
        texts = []
        for piece in split(speech):
            text = self.model.transcribe(piece)[head].text.strip()
            if text:
                texts.append(text)
        return " ".join(texts)


def split(audio):
    start = 0
    while len(audio) - start > CHUNK:
        tail = audio[start + CHUNK - SEEK:start + CHUNK]
        frames = np.abs(tail[:len(tail) // 1600 * 1600]).reshape(-1, 1600).mean(axis=1)
        cut = start + CHUNK - SEEK + int(np.argmin(frames)) * 1600 + 800
        yield audio[start:cut]
        start = cut
    yield audio[start:]


def load_gigaam(log, head="e2e"):
    """GigaAM или None, если не поднялась; причина - в лог."""
    try:
        import torch
        import gigaam
        import gigaam.model
        from safetensors.torch import load_file
    except ImportError as exc:
        log.info("GigaAM off: %s - run Install-Dictation -GigaAM", exc)
        return None
    try:
        original = gigaam.model.load_audio
        gigaam.model.load_audio = lambda src, *a, **k: (
            torch.from_numpy(src) if isinstance(src, np.ndarray) else original(src, *a, **k))

        path = _snapshot(log)
        config = os.path.join(path, "config.json")
        with open(config, encoding="utf-8") as f:
            cfg = json.load(f)["cfg"]
        weights = {k.removeprefix("model."): v
                   for k, v in load_file(os.path.join(path, "model.safetensors")).items()}
        device = "cuda" if torch.cuda.is_available() else "cpu"
        # cuDNN 9 собирает ядро свёртки под каждую новую длину звука: первая
        # фраза каждой длины шла 0.4 с, повтор той же длины - 0.03 с. Длина
        # у живых фраз всегда новая, а свёртки PyTorch без cuDNN дают 0.03-0.04
        # с на любой. Флаг касается только torch, CTranslate2 у Whisper он не
        # задевает.
        torch.backends.cudnn.enabled = False
        # Частный загрузчик gigaam, тот же, что для его .ckpt: публичный
        # load_model умеет только имена со своего CDN и пути к .ckpt.
        model = gigaam._load_configured_model(
            None, config, True, False, torch.device(device), None,
            {"cfg": cfg, "state_dict": weights})
        engine = GigaAM(model, device.upper(), head)
        # Первый прогон ловит нехватку видеопамяти сразу, а не на первой
        # фразе. Тишину детектор речи отрезал бы, поэтому прямо в модель.
        model.transcribe(np.zeros(SR, dtype=np.float32))
        log.info("GigaAM v4 on %s ready (%s head)", engine.device, head)
        return engine
    except Exception as exc:  # noqa: BLE001
        log.info("GigaAM failed, using Whisper: %s", exc)
        return None
