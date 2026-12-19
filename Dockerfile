FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY api_server.py sync_garmin_map.py ./
COPY config/routes.example.json ./config/routes.example.json
COPY www ./www

ENV MOJE_RUTE_BASE_DIR=/data \
    MOJE_RUTE_API_HOST=0.0.0.0 \
    MOJE_RUTE_API_PORT=8089 \
    MOJE_RUTE_SYNC_SCRIPT=/app/sync_garmin_map.py

RUN groupadd -g 10001 appuser && useradd -u 10001 -g appuser -m -s /usr/sbin/nologin appuser && \
    mkdir -p /data/www && chown -R appuser:appuser /app /data

USER appuser

EXPOSE 8089

CMD ["python", "/app/api_server.py"]
