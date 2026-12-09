"""Загрузка моделей faster-whisper без сети, если они уже в кэше.

WhisperModel по имени ("turbo", "tiny") зовёт snapshot_download, а тот на
каждом старте спрашивает Hugging Face о свежей ревизии, даже когда модель
давно лежит в кэше. Отсюда HTTP-запросы в логе при каждом запуске
диктовки, а без сети ещё и ожидание таймаута. Поэтому сначала берём модель
из кэша (local_files_only), и в сеть идём, только если её там нет: при
первом запуске на новой машине или после смены модели.
"""
import logging


def whisper_model(name, log=None, **kwargs):
    from faster_whisper import WhisperModel
    from huggingface_hub.utils import LocalEntryNotFoundError
    try:
        return WhisperModel(name, local_files_only=True, **kwargs)
    except LocalEntryNotFoundError:
        (log or logging.getLogger()).info("Model %s not in cache, downloading", name)
        return WhisperModel(name, **kwargs)
