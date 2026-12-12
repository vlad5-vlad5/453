#!/usr/bin/env python3
"""
Генератор списка треков music_website/tracks/tracks.json.
Сканирует папки tracks/chanson, disco, discodacha, deephouse, ruspop, other, guests,
подтягивает обложки
и метаданные из tracks/metadata.json.
"""

import json
import re
import wave
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
TRACKS_DIR = BASE_DIR / "tracks"
METADATA_FILE = TRACKS_DIR / "metadata.json"
INDEX_FILE = TRACKS_DIR / "tracks.json"

GENRES = ("chanson", "disco", "discodacha", "deephouse", "ruspop", "other", "guests")
AUDIO_EXTS = {".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac", ".opus", ".webm"}
IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".svg", ".gif")


def load_metadata() -> dict:
    if not METADATA_FILE.exists():
        return {}
    try:
        return json.loads(METADATA_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def normalize_lookup(value: str) -> str:
    """Ключ для сравнения путей: NFC, прямые слэши, нижний регистр."""
    import unicodedata

    return unicodedata.normalize("NFC", str(value or "").replace("\\", "/")).lower()


def metadata_key_candidates(rel_path: str) -> list[str]:
    """Возможные ключи трека в metadata.json.

    В файле исторически встречаются оба вида: «music_website/tracks/...»
    (так пишет сайт с GitHub Pages) и «tracks/...». Если искать только один,
    названия и исполнители из metadata.json просто игнорируются — именно
    из-за этого треки уезжали с «Моя коллекция» и старыми названиями.
    """
    rel = str(rel_path or "").replace("\\", "/").lstrip("/")
    if rel.startswith("music_website/"):
        rel = rel[len("music_website/"):]
    return [f"music_website/{rel}", rel]


def find_metadata_key(meta: dict, rel_path: str) -> str | None:
    for key in metadata_key_candidates(rel_path):
        if key in meta:
            return key
    # Точного совпадения нет — сравниваем без учёта регистра и NFC/NFD
    wanted = {normalize_lookup(k) for k in metadata_key_candidates(rel_path)}
    for key in meta:
        if normalize_lookup(key) in wanted:
            return key
    return None


def format_duration(seconds: float) -> str:
    if seconds < 0:
        return "--:--"
    total = int(round(seconds))
    mins, secs = divmod(total, 60)
    return f"{mins}:{secs:02d}"


def probe_wav_duration(path: Path) -> str | None:
    if path.suffix.lower() != ".wav":
        return None
    try:
        with wave.open(str(path), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            if rate > 0:
                return format_duration(frames / rate)
    except Exception:
        pass
    return None


# Таблицы разбора кадров MPEG-аудио. Раньше длительность умели читать только
# у .wav — из-за этого у всех mp3 в tracks.json стояло «--:--», а сайт не мог
# понять, доиграл трек до конца или нет. Это ломало восстановление очереди
# после автообновления: вместо следующей песни включалась та же на паузе.
_BITRATES = {
    # (версия, слой) -> кбит/с по индексу в заголовке кадра
    ("1", "1"): [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
    ("1", "2"): [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    ("1", "3"): [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    ("2", "1"): [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    ("2", "2"): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    ("2", "3"): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
}
_SAMPLE_RATES = {
    "1": [44100, 48000, 32000],
    "2": [22050, 24000, 16000],
    "25": [11025, 12000, 8000],
}
_VERSION_BITS = {3: "1", 2: "2", 0: "25"}
_LAYER_BITS = {3: "1", 2: "2", 1: "3"}
# Сколько сэмплов в одном кадре
_SAMPLES_PER_FRAME = {
    ("1", "1"): 384,
    ("1", "2"): 1152,
    ("1", "3"): 1152,
    ("2", "1"): 384,
    ("2", "2"): 1152,
    ("2", "3"): 576,
    ("25", "1"): 384,
    ("25", "2"): 1152,
    ("25", "3"): 576,
}


def _id3v2_size(data: bytes) -> int:
    """Длина тега ID3v2 в начале файла (0, если тега нет)."""
    if len(data) < 10 or data[:3] != b"ID3":
        return 0
    size = (
        ((data[6] & 0x7F) << 21)
        | ((data[7] & 0x7F) << 14)
        | ((data[8] & 0x7F) << 7)
        | (data[9] & 0x7F)
    )
    total = 10 + size
    if data[5] & 0x10:  # флаг подвала тега
        total += 10
    return total


def probe_mp3_duration(path: Path) -> str | None:
    """Длительность mp3: складываем кадры, пока они читаются подряд.

    Работает и с постоянным, и с переменным битрейтом: у каждого кадра
    своя частота дискретизации. Мусор и теги в конце пропускаем.
    """
    try:
        data = path.read_bytes()
    except Exception:
        return None

    pos = _id3v2_size(data)
    total_seconds = 0.0
    frames = 0

    while pos + 4 <= len(data):
        header = data[pos : pos + 4]
        # Синхрослово кадра
        if header[0] != 0xFF or (header[1] & 0xE0) != 0xE0:
            # Теги в конце файла: ID3v1 («TAG») и APE. Дальше кадров не будет.
            if data[pos : pos + 3] in (b"TAG", b"APE"):
                break
            pos += 1
            continue

        version = _VERSION_BITS.get((header[1] >> 3) & 0x03)
        layer = _LAYER_BITS.get((header[1] >> 1) & 0x03)
        bitrate_index = (header[2] >> 4) & 0x0F
        rate_index = (header[2] >> 2) & 0x03
        if version is None or layer is None:
            pos += 1
            continue
        if bitrate_index in (0, 15) or rate_index == 3:
            pos += 1
            continue

        bitrate = _BITRATES[(version if version != "25" else "2", layer)][bitrate_index] * 1000
        sample_rate = _SAMPLE_RATES[version][rate_index]
        if bitrate <= 0 or sample_rate <= 0:
            pos += 1
            continue

        padding = (header[2] >> 1) & 0x01
        if layer == "1":
            frame_length = (12 * bitrate // sample_rate + padding) * 4
        elif version == "1":
            frame_length = 144 * bitrate // sample_rate + padding
        else:
            frame_length = 72 * bitrate // sample_rate + padding

        if frame_length <= 4:
            pos += 1
            continue

        # Хвост файла короче кадра — это обрезанный мусор, не считаем
        if pos + frame_length > len(data):
            break

        total_seconds += _SAMPLES_PER_FRAME[(version, layer)] / sample_rate
        frames += 1
        pos += frame_length

    if frames == 0 or total_seconds <= 0:
        return None
    return format_duration(total_seconds)


def probe_audio_duration(path: Path) -> str | None:
    """Длительность любого поддерживаемого формата (пока wav и mp3)."""
    suffix = path.suffix.lower()
    if suffix == ".wav":
        return probe_wav_duration(path)
    if suffix == ".mp3":
        return probe_mp3_duration(path)
    return None


def clean_display_text(text: str) -> str:
    # Убираем технические теги вроде [sunodownloaderpro] из отображаемого названия
    cleaned = re.sub(r"\[[^\]]*\]", "", text)
    cleaned = re.sub(r"[_]+", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def parse_name(stem: str) -> tuple[str, str]:
    """Разбирает имя файла на исполнителя и название.

    Тире здесь — не только разделитель «исполнитель - название».
    Им заменяли запятую в названиях песен, потому что запятая в имени
    файла ломала отдачу с GitHub: сервер присылал два заголовка
    Content-Disposition, и Chrome выбрасывал ответ целиком
    (ERR_RESPONSE_HEADERS_MULTIPLE_CONTENT_DISPOSITION).

    Поэтому «Гуляй - душа» — это песня «Гуляй, душа», а не исполнитель
    «Гуляй». Отличить одно от другого по имени файла нельзя, значит
    не гадаем: возвращаем название целиком, без деления на исполнителя.
    Исполнитель всё равно берётся из metadata.json, а не отсюда.
    """
    cleaned_stem = clean_display_text(stem) or stem
    title = cleaned_stem[:1].upper() + cleaned_stem[1:] if cleaned_stem else stem
    return "Моя коллекция", title


def find_matching_cover(audio_path: Path) -> str | None:
    for ext in IMAGE_EXTS:
        candidate = audio_path.with_suffix(ext)
        if candidate.exists():
            return candidate.relative_to(BASE_DIR).as_posix()
    return None


def scan_tracks() -> list[dict]:
    meta = load_metadata()
    tracks = []

    for genre in GENRES:
        folder = TRACKS_DIR / genre
        folder.mkdir(parents=True, exist_ok=True)
        files = sorted(
            (p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in AUDIO_EXTS),
            key=lambda p: p.name.lower(),
        )
        for audio_path in files:
            rel_path = audio_path.relative_to(BASE_DIR).as_posix()
            entry = meta.get(find_metadata_key(meta, rel_path) or "", {})
            inferred_artist, inferred_title = parse_name(audio_path.stem)

            cover = entry.get("cover")
            if cover and not (BASE_DIR / cover).exists():
                cover = None
            if not cover:
                cover = find_matching_cover(audio_path)

            duration = entry.get("duration") or probe_audio_duration(audio_path)

            tracks.append(
                {
                    "id": rel_path,
                    "title": entry.get("title") or inferred_title,
                    "artist": entry.get("artist") or inferred_artist,
                    "genre": genre,
                    "src": rel_path,
                    "cover": cover,
                    "duration": duration or "--:--",
                }
            )
    return tracks


def load_existing_order() -> dict[str, int]:
    """Порядок песен, заданный владельцем через перетаскивание на сайте.

    Живёт в tracks.json полем order. При пересборке его нужно сохранить,
    иначе пересборка вернёт алфавит и труд владельца пропадёт.
    """
    if not INDEX_FILE.exists():
        return {}
    try:
        data = json.loads(INDEX_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}
    result = {}
    for entry in data.get("tracks", []):
        value = entry.get("order")
        if isinstance(value, (int, float)):
            key = normalize_lookup(entry.get("id") or entry.get("src") or "")
            if key:
                result[key] = int(value)
    return result


def apply_order(tracks: list[dict]) -> list[dict]:
    """Расставляет песни внутри каждого жанра по сохранённому order."""
    saved = load_existing_order()
    if not saved:
        return tracks

    by_genre: dict[str, list[dict]] = {}
    genre_sequence: list[str] = []
    for track in tracks:
        genre = track.get("genre") or "other"
        if genre not in by_genre:
            by_genre[genre] = []
            genre_sequence.append(genre)
        by_genre[genre].append(track)

    for genre, items in by_genre.items():
        def sort_key(t: dict):
            key = normalize_lookup(t.get("id") or t.get("src") or "")
            value = saved.get(key)
            # Треки без order остаются в конце, в прежнем порядке
            return (0, value) if value is not None else (1, 0)

        items.sort(key=sort_key)
        for index, item in enumerate(items):
            item["order"] = index

    result: list[dict] = []
    for genre in genre_sequence:
        result.extend(by_genre[genre])
    return result


def write_index() -> list[dict]:
    tracks = apply_order(scan_tracks())
    INDEX_FILE.write_text(
        json.dumps({"tracks": tracks}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return tracks


if __name__ == "__main__":
    result = write_index()
    print(f"Обновлён tracks.json: треков — {len(result)}")
