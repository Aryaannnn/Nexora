FROM python:3.13-slim AS base
WORKDIR /srv
# Turns written words into sounds, for the voice. A separate program with the licence GPL 3.
RUN apt-get update && apt-get install -y --no-install-recommends espeak-ng \
  && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir uv==0.11.32
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PATH="/srv/.venv/bin:$PATH" PYTHONUNBUFFERED=1
# Copy only the package files first. Docker reuses this slow layer until they change.
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-dev
RUN useradd --create-home app
# The user of this container must own the folder, also on a new, empty volume.
RUN mkdir -p /data/documents /data/speech-model /data/voice-model && chown app:app /data/*
COPY app app
USER app

FROM base AS dev
CMD ["uvicorn", "app.main:create_production_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--reload", "--reload-dir", "app"]

FROM base AS prod
CMD ["uvicorn", "app.main:create_production_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
