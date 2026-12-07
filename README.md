# VIDEO GENERATOR 3000

Turns your songs into captioned vertical videos (1080×1920) and posts them through Buffer.

**Built so far:**

1. **Songs:** upload a song, paste or auto-transcribe the lyrics, mark emphasis words, and analyse it. Analysis isolates the vocals, times every word and finds the beats.
2. **Caption styles:** design how captions look and move (Font, Emphasis and Motion panels) with a live preview of an analysed song or sample lyrics. "Preview as" draws TikTok, Instagram or YouTube's buttons over it, Safe zones shades the areas they cover, and the designer warns when a caption line sits behind them. Button areas are in `src/lib/platforms.ts`; edit them when an app changes its layout.

3. **Single video:** from an analysed song, **Make a video**: cut the part on the waveform (handles snap to lyric lines and downbeats), choose auto or step by step and a caption style, and the worker renders a 1080 × 1920 MP4 with Remotion. Download it from the video page. Pick footage moods in the Look step and the video cuts between your clips on the beat.
4. **Clip library:** upload clips, drop them in the watched folder, or search Pexels, Pixabay and YouTube (or paste a YouTube link) and keep the ones you like. Tag each with moods. Any shape is converted to 1080 × 1920: crop to fill (choose the crop position) or fit with blurred edges. Cut a long clip (or a whole YouTube video, up to 15 minutes) into 5, 10 or 15-second clips: it becomes a source in the Library, with a page holding all its clips.
5. **Batches:** in Make a video, choose **Batch of videos** (5 to 20), tick several caption styles and a cut pace, and the app renders that many different versions one after another. The results wall shows them all with the app overlays: star the keepers, delete the rest, download the starred ones as a ZIP. Tick several saved parts in step 1 and the batch spreads its videos across them. Save your choices as a **recipe** to reuse them.
6. **Posting:** post starred videos from a batch's results wall, or one from its video page, to Instagram (Reels), YouTube (Shorts) and TikTok through Buffer: now, or on a rhythm per platform (every 1, 2, 3, 4 or 7 days at a time you choose), with a caption per platform and a YouTube title. The **Calendar** and **Posts** pages show what's scheduled, posted and failed; move, retry or remove posts there.

**Watched folder:** put clips in the `watch` folder in this project (or set `WATCH_DIR` in `.env` to another folder). They're imported within a minute, without moods; tag them in the Library.

**Stock footage:** add a free Pexels, Pixabay and/or YouTube API key in Settings. Keys stay in your local database.

**YouTube:** for a key, open Google Cloud, create a project, turn on "YouTube Data API v3" and create an API key (about 100 searches a day for free). Pasting a link works without a key. Only the part you choose (up to 60 s) is downloaded, with yt-dlp. Most YouTube videos are copyrighted: the Library marks each one **CC BY** (free to reuse with credit) or **Copyrighted**, and copyrighted footage in your posts can get them claimed, muted or taken down.

**Posting setup:** connect Instagram, YouTube and TikTok in Buffer, create a personal API key (Buffer → Settings → API → Personal Access → New Key) and paste it in **Settings → Buffer**. Buffer can't take uploads: it downloads each video from a public link when it posts. Set up video hosting in `.env` (the `MEDIA_S3_*` variables, see `.env.example`) with a Cloudflare R2 bucket (free tier) or other S3-compatible storage, and check it with **Test** in **Settings → Video hosting**: just before each post the app uploads the video there, gives Buffer that link and deletes the copy once the post is live, so your PC is never reachable from the internet. The app hands each post to Buffer at its time, so **keep the PC and Docker running at post times**; a post that couldn't go out within 12 hours is marked missed, to reschedule from the calendar.

Several bands can share the app: pick or add one under Search in the menu (each has its own songs, posts, Buffer account and numbers; the clip library and caption styles are shared). On the first run a setup guide walks you through connecting Buffer, adding clips and uploading a song. Press Ctrl+K to jump anywhere and ? for keyboard shortcuts; the theme (light, dark or system) is in Settings, and the bottom of the menu shows what the app is doing. The Dashboard shows each posted video's numbers from Buffer, synced every 6 hours (or with **Sync now**) and kept as daily snapshots. Caption fonts are bundled from Google Fonts / Fontsource (OFL; licences in `public/fonts/licences`), and you can upload your own.

## What runs

| Service | What it does |
|---|---|
| `web` | The app at http://localhost:3000 (Next.js). On start it updates the database tables and adds the default moods and fonts. |
| `worker` | Background jobs: renders videos, converts clips, watches the clip folder, and sends due posts to Buffer. Uploads each video to video hosting just before its post and deletes it once live. |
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
cp .env.example .env
docker compose up -d --build
```

The first build takes a while (the analyzer image is large). Then open http://localhost:3000.

- The first analysis also downloads the models, so expect it to take several minutes. Later songs are much faster.
- Logs: `docker compose logs -f analyzer`
- Stop: `docker compose down`. Your data stays in the volumes.

## Install on a Mac or Linux (one command)

1. Install Docker:
   - **Mac:** [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Apple chip or Intel chip, to match the Mac), and open it once.
   - **Linux:** [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin (`docker compose version` must work, 2.24 or newer), and your user in the `docker` group (`sudo usermod -aG docker $USER`, then log out and in). Docker Desktop for Linux works too.
2. In a terminal, run:

   ```
   curl -fsSL https://raw.githubusercontent.com/Andr3-2/videogenerator3000/main/scripts/install.sh | bash
   ```

It needs no GitHub account or git: it downloads the code into `~/vg3000` (another folder with `VG_DIR=...`), creates `.env` from `.env.example`, starts everything and opens the app at http://localhost:3000. On a Mac, and on Linux without an NVIDIA GPU, it uses the CPU setup below; on Linux with an NVIDIA GPU that Docker can use (the NVIDIA Container Toolkit), the GPU one (`VG_GPU=0` or `VG_GPU=1` before `bash` forces one). The first run takes a while. Run the same command again to update: it replaces the code and keeps `.env`, the `watch` folder and all data. It sets `ANALYZER_CPUS` in `.env` to what Docker has (at most 8). Give Docker Desktop at least 8 GB of memory (Settings → Resources) for the analyzer. The old Mac command (`scripts/install-mac.sh`) still works and runs this one.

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

## Updates and versions

The version is in the bottom-left corner; click it for what changed. The app checks GitHub (at most every 6 hours) and says when there's a newer version, with its changes and the command to update. It can't update itself, since it runs in Docker:

```
git pull && docker compose up -d --build                                                    # NVIDIA GPU
git pull && docker compose -f docker-compose.yml -f docker-compose.cpu.yml up -d --build    # CPU
```

Installed with the one command (Mac or Linux), run that command again. Your `.env`, songs, clips and videos stay.

While the repository is private, the check needs `GITHUB_TOKEN` in `.env`: a fine-grained token with read-only access to this repository's contents. Settings: `UPDATE_REPO`, `UPDATE_BRANCH`, `UPDATE_CHECK=off` (see `.env.example`).

**Releasing a version:** add a section at the top of `CHANGELOG.md` (`## 0.4.0 — 2027-01-15`, then `- ` lines written for the person using the app), set the same version with `npm version 0.4.0 --no-git-tag-version` (updates package.json and package-lock.json), commit and push. `npm test` fails if the two don't match.

## Tests

```
npm test                          # app: scheduling, post retries, handing posts to Buffer, video hosting (against a stand-in), timing edits, bulk dates
python -m pytest analyzer/tests   # analyzer: lyric timing with a stand-in aligner, replay of recorded analyses
```

`npm test` uses Node's built-in test runner with `tsx` (no extra packages); test files sit next to the code as `*.test.ts`, helpers in `src/test/`. The analyzer tests need only Python and `pip install pytest`, no GPU or models.

**When the analyzer gets a song wrong:** every analysis saves a debug file (what Whisper heard, every alignment, which step placed each word; the last 5 per song) in the data volume. See it with:

```
docker compose exec analyzer ls /data/debug
docker compose exec analyzer python replay.py /data/debug/<file>.json
```

The report lists each line, its time and how it was placed (heard by Whisper, re-aligned, timed from the lyrics, or GUESSED). To keep a song as a regression test, copy its file into `analyzer/tests/fixtures/` (`docker compose cp analyzer:/data/debug/<file>.json analyzer/tests/fixtures/`); pytest then replays it.

## Developing: the app in your terminal, the rest in Docker

Run Postgres, Redis, the analyzer and the render worker in Docker, and the Next.js app with `npm run dev` for hot reload. `.env.local` points the terminal app at localhost (Next.js reads it over `.env`);

```
printf 'DATABASE_URL=postgres://vg:vg@localhost:5432/vg\nREDIS_URL=redis://localhost:6379\nDATA_DIR=./.data\n' > .env.local   # once
npm run dev:docker                    # starts everything except the web container
npm run dev:db                        # once, and after schema changes: tables + default data
npm run dev                           # http://localhost:3000
```

- Stop the full `docker compose up` stack first (`docker compose down`): both use port 3000.
- In dev, songs, vocals and renders live in `./.data` (shared by your terminal app and the containers). Songs uploaded in the full Docker setup stay in its volume; upload them again in dev, or copy them over:
  `docker run --rm -v vg3000_vgdata:/from -v "$PWD/.data":/to alpine sh -c "cp -r /from/songs /from/vocals /to/"`
- Downloaded AI models stay in the Docker volume, so nothing downloads again.
- Back to the full setup: `docker compose -f docker-compose.yml -f docker-compose.dev.yml down`, then `docker compose up -d --build`.

## Developing without Docker

You need Node 22, plus Postgres and Redis running locally.

```
npm install
npm run db:push && npm run db:seed
npm run dev        # the app
npm run worker     # the Node worker
```

The analyzer needs Python 3.11 and a CUDA GPU: `pip install -r analyzer/requirements.txt`, then `python analyzer/main.py`.
