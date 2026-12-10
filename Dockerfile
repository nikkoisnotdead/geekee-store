FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY backend ./backend
COPY *.html *.css *.js ./
COPY images ./images
CMD ["sh","-c","python -m backend.db && exec uvicorn backend.main:app --host 0.0.0.0 --port 8000"]
