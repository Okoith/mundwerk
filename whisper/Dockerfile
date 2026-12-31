FROM python:3.12.16-slim-trixie
# What ctranslate2 needs for its threads.
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
WORKDIR /whisper
COPY requirements.txt .
RUN pip install --no-cache-dir --no-compile --disable-pip-version-check --root-user-action ignore -r requirements.txt

# 1.6 GB. Comes before the code and depends on nothing in this repository except these
# two lines and the script, so an update of the app never loads it again.
ARG WHISPER_MODEL=dropbox-dash/faster-whisper-large-v3-turbo
ARG WHISPER_REVISION=0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf
COPY download_model.py .
RUN python download_model.py "$WHISPER_MODEL" "$WHISPER_REVISION" /model

ENV HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/tmp
COPY server.py worker.py ./
USER 1000:1000
EXPOSE 8000
CMD ["python", "server.py"]
