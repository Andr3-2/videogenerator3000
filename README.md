# VIDEO GENERATOR 3000

Turns your songs into captioned vertical videos (1080×1920) and posts them through Buffer.

**Built so far:**

1. **Songs:** upload a song, paste or auto-transcribe the lyrics, mark emphasis words, and analyse it. Analysis isolates the vocals, times every word and finds the beats.
2. **Caption styles:** design how captions look and move (Font, Emphasis and Motion panels) with a live preview of an analysed song or sample lyrics. "Preview as" draws TikTok, Instagram or YouTube's buttons over it, Safe zones shades the areas they cover, and the designer warns when a caption line sits behind them. Button areas are in `src/lib/platforms.ts`; edit them when an app changes its layout.

The other screens are placeholders for later steps. Caption fonts are bundled from Google Fonts / Fontsource (OFL; licences in `public/fonts/licences`), and you can upload your own.

## What runs

| Service | What it does |
|---|---|
| `web` | The app at http://localhost:3000 (Next.js). On start it updates the database tables and adds the default moods and fonts. |
| `worker` | Background jobs for rendering and posting (steps 2 and 6, not built yet). |
| `analyzer` | The GPU worker: vocal separation (audio-separator), lyric timing (WhisperX), beats (Beat This!). |
| `postgres`, `redis` | Database and job queue. |

Songs, vocals, clips and renders live in the Docker volume `vgdata`. Downloaded AI models (several GB) are cached there too, so they are only fetched once.

## Set up on Windows (one time)

1. Update the NVIDIA driver (Game Ready or Studio, recent). You don't need to install CUDA itself.
2. Install WSL2: in PowerShell as administrator, run `wsl --install`, then restart.
3. Install **Docker Desktop**. Under Settings → General, keep "Use the WSL 2 based engine" ticked.
4. Check that Docker can see the GPU:
   ```
   docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi
   ```
   You should see your graphics card listed.

## Start it

In the project folder:

```
copy .env.example .env
docker compose up -d --build
```

The first build takes a while (the analyzer image is large). Then open http://localhost:3000.

- The first analysis also downloads the models, so expect it to take several minutes. Later songs are much faster.
- Logs: `docker compose logs -f analyzer`
- Stop: `docker compose down`. Your data stays in the volumes.

## No NVIDIA GPU? (Linux, AMD laptops)

The analyzer can run on the CPU. It uses light models (Whisper `base`, the `Kim_Vocal_2` vocal model) so a laptop finishes in a few minutes. Timing is rougher than on the GPU, but it's fine for testing the flow.

```
cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.cpu.yml up -d --build
```

This needs Docker Compose 2.24 or newer (`docker compose version`). It uses at most 8 CPU threads so the laptop stays usable; change `ANALYZER_THREADS` and `cpus` in `docker-compose.cpu.yml` to adjust. For better timing on CPU, try `WHISPER_MODEL: small` in `docker-compose.cpu.yml`.

## Settings in `.env`

| Key | Default | Notes |
|---|---|---|
| `WHISPER_MODEL` | `large-v3` | Use `medium` if your GPU has under 8 GB of memory. |
| `ANALYZER_DEVICE` | `cuda` | Use `cpu` only for testing; it is very slow. |
| `SEPARATOR_MODEL` | (library default) | Any audio-separator model file name, for example `model_bs_roformer_ep_317_sdr_12.9755.ckpt`. |
| `POSTGRES_PASSWORD` | `vg` | If you change it, change `DATABASE_URL` to match. |

## Developing without Docker

You need Node 22, plus Postgres and Redis running locally.

```
npm install
npm run db:push && npm run db:seed
npm run dev        # the app
npm run worker     # the Node worker
```

The analyzer needs Python 3.11 and a CUDA GPU: `pip install -r analyzer/requirements.txt`, then `python analyzer/main.py`.
