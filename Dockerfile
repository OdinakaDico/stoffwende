FROM mcr.microsoft.com/devcontainers/python:1-3.11-bookworm
WORKDIR /workspaces/stoffwende
COPY requirements*.txt ./
RUN python -m pip install --no-cache-dir -r requirements-dev.txt
COPY backend ./backend
RUN mkdir -p /data && chown vscode:vscode /data
USER vscode
CMD ["sh", "-ec", "python -m backend.demo_start && exec python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload --reload-dir backend"]
