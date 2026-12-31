"""Turns recordings into text. Runs as a process of its own, started by server.py.

Reads one job per line from stdin and answers with lines of JSON. When it ends, all of
its memory goes back to the server, which is why it ends after a while without work.
"""

import gc
import json
import os
import sys
import time

# Before the libraries load: they must not write between the answers.
answers = os.fdopen(os.dup(1), "w", encoding="utf-8")
os.dup2(2, 1)

SAMPLE_RATE = 16_000
MAX_SECONDS = int(os.environ.get("MAX_SECONDS", "660"))
THREADS = int(os.environ.get("WHISPER_THREADS", "2"))
MODEL = os.environ.get("MODEL_DIR", "/model")
PROMPT = "Ein Kochrezept mit Zutaten, Mengen in Gramm und Milliliter."


class Refused(Exception):
    """The recording itself is the problem. Trying again would not help."""


def answer(**fields) -> None:
    print(json.dumps(fields, ensure_ascii=False), file=answers, flush=True)


def decode(file: str):
    """Like decode_audio of faster-whisper, but stops at the limit instead of filling the memory."""
    import av
    import numpy as np

    limit = MAX_SECONDS * SAMPLE_RATE
    parts = []
    samples = 0
    try:
        with av.open(file, mode="r", metadata_errors="ignore") as container:
            if not container.streams.audio:
                raise Refused("unreadable")
            resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
            frames = container.decode(audio=0)
            while True:
                try:
                    frame = next(frames, None)
                except av.error.InvalidDataError:
                    # Cut off or damaged in one place. The rest is still worth it.
                    continue
                for piece in resampler.resample(frame):
                    part = piece.to_ndarray().reshape(-1)
                    parts.append(part.copy())
                    samples += part.size
                if samples > limit:
                    raise Refused("too_long")
                if frame is None:
                    break
    except av.error.FFmpegError as error:
        if samples == 0:
            raise Refused("unreadable") from error
    if samples == 0:
        raise Refused("unreadable")
    audio = np.concatenate(parts).astype(np.float32) / 32768.0
    parts.clear()
    gc.collect()
    return audio


def transcribe(model, audio, hotwords: str) -> None:
    duration = len(audio) / SAMPLE_RATE
    started = time.monotonic()
    answer(type="progress", done=0, duration=round(duration, 1), seconds=0)
    segments, _ = model.transcribe(
        audio,
        language="de",
        beam_size=5,
        vad_filter=True,
        initial_prompt=PROMPT,
        hotwords=hotwords or None,
    )
    texts = []
    for segment in segments:
        texts.append(segment.text.strip())
        answer(
            type="progress",
            done=round(min(segment.end, duration), 1),
            duration=round(duration, 1),
            seconds=round(time.monotonic() - started, 1),
        )
    text = " ".join(part for part in texts if part)
    # With hardly any speech Whisper likes to repeat what it was given to read.
    if text.strip(" .") in PROMPT:
        text = ""
    answer(type="result", text=text, duration=round(duration, 1), seconds=round(time.monotonic() - started, 1))


def main() -> None:
    model = None
    for line in sys.stdin:
        job = json.loads(line)
        try:
            # First the recording: a damaged one needs no model.
            audio = decode(job["file"])
            if model is None:
                from faster_whisper import WhisperModel

                model = WhisperModel(MODEL, device="cpu", compute_type="int8", cpu_threads=THREADS)
            transcribe(model, audio, job.get("hotwords", ""))
        except Refused as reason:
            answer(type="error", code=str(reason))


if __name__ == "__main__":
    main()
