# Service vocal de l'assistant. Contexte de construction : apps/voix.
FROM python:3.12-slim AS modele
ARG MODELE=sherpa-onnx-supertonic-3-tts-int8-2026-05-11
ARG SHA256=82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427
RUN python - <<PY
import hashlib, os, shutil, tarfile, time, urllib.request
url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/$MODELE.tar.bz2"
for essai in range(4):
    try:
        urllib.request.urlretrieve(url, "/tmp/m.tar.bz2")
        break
    except OSError:
        if essai == 3:
            raise
        time.sleep(5 * (essai + 1))
with open("/tmp/m.tar.bz2", "rb") as f:
    assert hashlib.file_digest(f, "sha256").hexdigest() == "$SHA256", "modele modifie"
with tarfile.open("/tmp/m.tar.bz2") as t:
    t.extractall("/tmp", filter="data")
shutil.move("/tmp/$MODELE", "/modele")
PY

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --from=modele /modele /modele
COPY serveur.py texte.py ./
USER nobody
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3002/sante', timeout=4)"
CMD ["python", "serveur.py"]
