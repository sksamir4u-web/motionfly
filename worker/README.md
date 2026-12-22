# Optional Local FFmpeg MP4 Renderer

Use `worker/Dockerfile` when you want server-side H.264/AAC MP4 rendering (`1080×1920`, 30 FPS, `yuv420p`, `+faststart`) with **Noto Sans Devanagari** fonts installed.

```bash
docker build -f worker/Dockerfile -t motionfly-ffmpeg .
```
