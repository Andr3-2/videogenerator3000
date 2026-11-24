# Self-hosted music video studio: stack report

Nov 24, 2026 · @André

## Summary

Build VIDEO GENERATOR 3000 as a Next.js + TypeScript app with Remotion as the video engine, a Node worker for rendering and posting, and a small Python GPU worker for the audio analysis. Everything runs in Docker Compose on your PC. Remotion is the key choice: the browser preview and the exported MP4 come from the same code, so the editor shows exactly what gets exported. That is the same thing 0dB.studio promises.

| Part                 | Pick (#1)                                                                                            | Runner-up                                     |
|----------------------|------------------------------------------------------------------------------------------------------|-----------------------------------------------|
| Video rendering      | Remotion                                                                                             | Revideo (MIT)                                 |
| Editor               | Not in the MVP. Later: your own timeline on @remotion/player                                         | Remotion Editor Starter (\$600)               |
| Lyrics + word timing | WhisperX: times each word of lyrics you paste, or auto-transcribes into a text box for you to review | whisper.cpp via @remotion/install-whisper-cpp |
| Vocal isolation      | python-audio-separator                                                                               | Demucs                                        |
| Beat detection       | Beat This!                                                                                           | madmom                                        |
| Footage              | Your own clips + Pexels API                                                                          | Pixabay API                                   |
| Publishing           | Buffer API, free plan, called by the app: Instagram, then YouTube, then TikTok                       | Zernio (2 accounts free)                      |
| App + jobs           | Next.js + shadcn/ui, Postgres, Redis + BullMQ                                                        | pg-boss (no Redis)                            |

Three caveats shape the design:

1.  **Posting goes through Buffer's free API.** You don't need your own developer apps or approval from any platform. Instagram needs a Creator or Business account, and TikTok needs a Business profile.

2.  **Windows:** the GPU goes to the audio worker. Remotion renders start on the CPU.

3.  **Your PC must be on** for scheduled posts to go out.

## Architecture

![architecture · 6 containers, 1 queue](images/architecture.png)

architecture · 6 containers, 1 queue

When you upload a song, the web app queues an analysis job for the Python worker. That worker writes the word timings and beat grid to Postgres. Generating a batch queues render jobs for the Node worker. Scheduling a post queues a delayed job that the same worker sends out at the set time.

Use case diagrams for the MVP: Use cases

## 1. Video rendering engine

Remotion wins because one React composition drives both the live preview in your editor and the final MP4.

| Rank | Tool                                                      | Why                                                                                                                                                                                                                                                                                                    | Watch out for                                                                                                                                                                |
|------|-----------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1    | [Remotion](https://www.remotion.dev/docs/license/pricing) | Videos are React components, so it fits your Next.js/TS skills. Its Player component powers the preview. @remotion/captions has createTikTokStyleCaptions() for word-by-word captions. On Linux it can encode with NVENC on NVIDIA GPUs ([docs](https://www.remotion.dev/docs/hardware-acceleration)). | The license is free for individuals, including commercial use and automation. You need a paid license only if you become a company of 4 or more people.                      |
| 2    | [Revideo](https://github.com/redotvideo/revideo)          | MIT license. Built on Motion Canvas (HTML Canvas plus generator functions), with a React player and a headless render API.                                                                                                                                                                             | Smaller ecosystem. The repo now lives under Midrender, a company that uses Revideo for its own product, so check that it's still being actively maintained. Not React-based. |
| 3    | FFmpeg + ASS subtitles (direct)                           | The fastest renders and the fewest moving parts.                                                                                                                                                                                                                                                       | You'd need a separate preview path in the browser, so what you see in the editor would no longer match the export exactly.                                                   |

Remotion's headless Chrome turns the GPU off by default. To use the GPU, run renders in Chrome for Testing mode with --gl=vulkan ([GPU guide](https://www.remotion.dev/docs/miscellaneous/cloud-gpu)).

## 2. Editor (move cuts, retime words, change looks)

**Decision:** no editor in the MVP. Beat-matched batches come first. Add the editor only if you find yourself fixing videos by hand.

Build a focused editor yourself on top of @remotion/player. You need three tracks (clips, lyric words, look), not a full CapCut clone. A general-purpose editor would be more work to strip down than to write.

| Rank | Option                                                                              | Why                                                                                                                                                                | Watch out for                                                                                                                                                                                       |
|------|-------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1    | Your own timeline + @remotion/player                                                | The editor edits the same JSON "video spec" that the batch generator produces, and the Player previews it live. Drag handles via a library such as react-moveable. | The most code you'll write yourself, but it's code that fits exactly what you need.                                                                                                                 |
| 2    | [Remotion Editor Starter](https://www.remotion.dev/docs/editor-starter/buy)         | Official template, \$600 one-time. Includes a timeline, moving and resizing layers, and Whisper captions.                                                          | Built on React Router 7, not Next.js, and set up by default for rendering on AWS Lambda and transcribing with OpenAI Whisper. You'd have to swap those for local rendering and local transcription. |
| 3    | [designcombo/react-video-editor](https://github.com/designcombo/react-video-editor) | An open-source CapCut/Canva-style editor built on Remotion (about 1.8k stars).                                                                                     | It's a general editor, so expect to remove a lot. Check its license before you copy code: it points to a separate commercial license.                                                               |

Other options: Twick (a React timeline SDK) and OpenCut (MIT). Neither produces Remotion compositions, so you'd lose "what you see is what you export."

## 3. Lyrics: transcription, word timing, vocal isolation

**Decision:** paste the lyrics by default. If you don't have them, auto-transcribe fills the lyrics text box so you can correct it before the words are timed.

These are your own songs, so you already know the lyrics. Paste them in and use forced alignment to time each word. Speech recognition on sung vocals makes mistakes; aligning lyrics you already have avoids most of them. Auto-transcription stays as the fallback.

| Rank | Tool                                                                                           | Why                                                                                                                                                                                                                                  | Watch out for                                                                                                |
|------|------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------|
| 1    | [WhisperX](https://github.com/m-bain/whisperX) (Python, GPU)                                   | Whisper plus wav2vec2 forced alignment gives word-level timestamps. It can also align lyrics you paste in. Other projects use it exactly this way to time sung lyrics ([UltraSinger](https://github.com/MrDix/UltraSinger/pull/55)). | Python, so it runs in its own worker container.                                                              |
| 2    | [whisper.cpp via @remotion/install-whisper-cpp](https://remotion.dev/docs/install-whisper-cpp) | Stays in Node. Its output converts straight into Remotion captions.                                                                                                                                                                  | Its timestamps are rougher than forced alignment, and it can only transcribe, not align lyrics you paste in. |
| 3    | Cloud APIs (OpenAI Whisper, ElevenLabs)                                                        | No GPU work on your side.                                                                                                                                                                                                            | Not self-hosted, and you pay per minute of audio.                                                            |

**Vocal isolation:** [python-audio-separator](https://pypi.org/project/audio-separator/) runs the Ultimate Vocal Remover models (Roformer, MDX, Demucs) and has a CUDA Docker image. Test it both ways: one study found that feeding separated vocals to Whisper can [make long-form transcription worse](https://arxiv.org/html/2506.15514v1). Isolated vocals may help forced alignment more than transcription.

## 4. Beat detection (smart / steady / energy pacing)

Use a neural beat tracker for the beat grid, and a simple loudness or onset curve to drive "energy" pacing.

| Rank | Tool                                                | Why                                                                                                  | Watch out for                                                                                                                                 |
|------|-----------------------------------------------------|------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------|
| 1    | [Beat This!](https://pypi.org/project/beat-this/)   | ISMIR 2024 model with a CLI and a Python API. Uses the GPU automatically. Gives beats and downbeats. | Newer. On one crowdsourced benchmark across global music styles, [madmom agreed better with human tapping](https://arxiv.org/pdf/2611.11137). |
| 2    | [madmom](https://github.com/CPJKU/madmom)           | Proven tracker for beats, downbeats and tempo.                                                       | Older codebase and fiddly to install on recent Python versions.                                                                               |
| 3    | [Essentia / essentia.js](https://essentia.upf.edu/) | Beat tracking, onsets and segmentation, with JavaScript bindings.                                    | Its classic beat trackers are less accurate than the neural models above.                                                                     |

How the three pacing modes could work: **steady** cuts every N beats; **smart** cuts on downbeats and section changes; **energy** cuts more often when loudness or onset density rises.

## 5. Footage and templates

Keep one local clip library: your own clips plus stock clips you've downloaded, each tagged with a mood and grouped into collections. Batches draw only from that library and never call the stock APIs while rendering.

| Rank | Source                                                  | Limits and terms                                                                                      | Notes                                                                                       |
|------|---------------------------------------------------------|-------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------|
| 1    | Your own clips (a watched folder)                       | None                                                                                                  | Best for your brand. Generate a thumbnail and a short preview of each clip when it's added. |
| 2    | [Pexels API](https://www.pexels.com/api/documentation/) | Free. 200 requests/hour, 20,000/month. Show a prominent link to Pexels.                               | Search by keyword and portrait orientation, then download the clips into the library.       |
| 3    | [Pixabay API](https://pixabay.com/api/docs/)            | Free. About 100 requests/minute. Responses must be cached for 24 hours. No systematic mass downloads. | Good as a second pool when Pexels runs dry for a mood.                                      |

**Templates ("recipes"):** save each recipe as a JSON record: song section, collection(s), allowed caption styles, framings, pacing mode, and how many variations to make. **Caption styles** are presets for font, size, colors, stroke, position and word animation, and they can use uploaded fonts. Both feed the same video-spec JSON that Remotion renders.

## 6. Publishing to TikTok, Instagram, YouTube

**Decision:** posting goes through [Buffer's API](https://buffer.com/pricing) on the free plan, in this order: Instagram, YouTube, TikTok.

Your app keeps the calendar and the scheduler. At the scheduled time, the Node worker sends the MP4 to Buffer and asks it to publish right away. Buffer's own queue isn't used, so the free plan's cap of 10 queued posts per channel doesn't matter. Put all posting behind one publishVideo() function, so switching providers later only changes one file.

| Buffer free plan     | Detail                                                                                                                       |
|----------------------|------------------------------------------------------------------------------------------------------------------------------|
| Channels             | Instagram (Creator or Business account), YouTube Shorts, TikTok (Business profile)                                           |
| API                  | 1 key, 3,000 requests/month, at most 100 per 15 minutes and 250 per 24 hours                                                 |
| Queue                | 10 scheduled posts per channel at a time (not used: your app schedules)                                                      |
| Tested (24 Nov 2026) | All three platforms connect on the free plan, and test videos posted by themselves, not as Buffer's "reminder notifications" |

| Rank | Option                                              | Cost                                                    | When to use it                                                                                                                                               |
|------|-----------------------------------------------------|---------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1    | [Buffer](https://buffer.com/pricing), free plan     | €0                                                      | Current pick                                                                                                                                                 |
| 2    | [Zernio](https://zernio.com/pricing)                | First 2 accounts free, then \$6/month per extra account | If Buffer's free plan stops covering what you need                                                                                                           |
| 3    | [Postiz Cloud](https://docs.postiz.com/cloud/plans) | From \$29/month for 5 channels                          | If you want its calendar and the option to self-host later with the same API                                                                                 |
| 4    | Native APIs or self-hosted Postiz                   | Free                                                    | Only if you want no middleman: you need your own developer apps and platform approval, and TikTok stays limited to inbox drafts until TikTok audits your app |

## 7. App framework, database, queue, storage

Use a Next.js app for the screens and the API, a separate worker for anything long-running, and a job queue between them.

| Part      | Pick                                                    | Alternative                | Why                                                                                     |
|-----------|---------------------------------------------------------|----------------------------|-----------------------------------------------------------------------------------------|
| Web app   | Next.js (App Router) + TypeScript                       | Vite + Hono                | You named it, and it serves both the UI and the API routes.                             |
| Long jobs | A Node worker container (renders, posting, scheduler)   | Next.js route handlers     | Renders take minutes, which is too long for web requests.                               |
| Job queue | BullMQ + Redis                                          | pg-boss (runs on Postgres) | Delayed and repeatable jobs work as the scheduler, with retries and progress reporting. |
| Database  | Postgres + Drizzle ORM                                  | SQLite + Drizzle           | Stores songs, lyric timings, recipes, batches, videos and posts.                        |
| Files     | A Docker volume on your disk                            | MinIO (S3-compatible)      | You're the only user, so plain files are simplest.                                      |
| Sign-in   | One user, password-protected (e.g. Auth.js credentials) | None, local network only   | Needed if a tunnel makes the app reachable from outside.                                |

This section is my recommendation from experience; these pieces weren't researched separately like the ones above.

**UI components: shadcn/ui** (decided). It's a set of React components built on Tailwind CSS and Radix, and the code is copied into your project rather than installed as a package, so you can restyle anything. It works with Next.js out of the box. How it maps to the screens:

| Screen                        | shadcn/ui components                                                                                 |
|-------------------------------|------------------------------------------------------------------------------------------------------|
| Caption designer              | Tabs (Font / Motion), Slider, Toggle Group (Appear, Placement, Lines), Select (font face)            |
| Mood tags and stock browser   | Command / Combobox for tag autocomplete, Badge for tags, Dialog for the large preview                |
| Start screen and results wall | Card (Batch / Single), Skeleton while videos render, Progress for batch status                       |
| Posting and calendar          | Switch (platform toggles), Calendar + Popover (pick date and time), Sonner toasts ("Sent to Buffer") |
| Dashboard                     | Table, Chart (built on Recharts)                                                                     |

You'll build two pieces yourself on top of shadcn/ui: the colour swatch picker and the waveform cutter. The waveform can come from a library such as wavesurfer.js.

## 8. Your Windows PC: Docker, GPU, sign-in callbacks

On Windows, everything runs in Docker Desktop with the WSL2 backend. CUDA works there, so the Python worker gets the GPU. Plan on Remotion rendering on the CPU at first; short vertical clips render fine that way.

- Docker Desktop on Windows [only supports the GPU with the WSL2 backend](https://docs.docker.com/desktop/features/gpu/). Check it works with docker run --rm -it --gpus=all nvcr.io/nvidia/k8s/cuda-sample:nbody nbody -gpu -benchmark.

- Install only the normal Windows NVIDIA driver. [Don't install a Linux display driver inside WSL2](https://docs.nvidia.com/cuda/archive/11.4.0/wsl-user-guide/index.html).

- **Python worker:** give it the GPU in compose (deploy.resources.reservations.devices with driver: nvidia). audio-separator, WhisperX and Beat This! all run on CUDA.

- **Remotion renders:** start on the CPU. NVIDIA's Windows driver [does expose NVENC/NVDEC to WSL2 and Docker](https://jellyfin.org/docs/general/post-install/transcoding/hardware-acceleration/nvidia), but people still [report hardware decoding failing under WSL2](https://forums.developer.nvidia.com/t/deepstream-8-0-wsl2-docker-s-ext-ctrls-for-cuda-gpu-id-failed-hardware-decoding-not-working/354059). Try hardwareAcceleration: 'if-possible' and treat any speedup as a bonus.

- Keep songs, clips and renders in a Docker named volume, inside WSL2. Files on C:\\ mounted into containers are much slower to read.

- If renders are too slow, run the Node render worker directly on Windows (Remotion supports Windows x64) and keep everything else in Docker.

- **Remote access (optional):** posting no longer needs a public address, because you connect your social accounts on Buffer's website. Add a cloudflared tunnel only if you want to open the app away from home, with the app's own login in front of it.

- Scheduled posts only go out while the PC is on. Set Docker Desktop to start at login and stop Windows from sleeping. BullMQ keeps jobs missed while the PC was off and runs them when it's back.

## Decisions and MVP build order

- [x] Does the PC run Linux or Windows (WSL2)? This decides how hard GPU rendering will be.

  - [ ] Windows

- [x] Paste lyrics and align them (recommended), or auto-transcribe every song?

  - [ ] Paste lyrics and align them default, and add a auto transcribe option if i don't have the lyrics, put it in the text area for me to review it

- [x] Your own posters or Postiz for publishing?

  - [ ] own posters built into the APP

- [x] Is the \$600 Editor Starter worth it to skip editor work, given you'd have to adapt it to Next.js and local rendering?

  - [ ] No its not, but for the MVP we wont implement the editor. If the beat maching is good we maybe dont need it yet.

MVP build order, updated for your answers. Each step gives you something usable:

1.  **Song analysis:** upload a song, paste the lyrics (or auto-transcribe into the text box and review), mark emphasis words, then run the Python GPU worker for vocals, word timings and beats.

2.  **Caption designer:** the Font, Emphasis and Motion panels, with a live Player preview and the platform overlays.

3.  **Single video:** auto and step by step, rendered by the Node worker on the CPU.

4.  **Clip library:** watched folder, tags, collections, Pexels/Pixabay import.

5.  **Batches:** recipes, the batch generator, and a results wall where you pick your favourites.

6.  **Posting through Buffer** with per-video platform switches, a posting rhythm per platform, the scheduler, the month calendar and the Settings screen. Instagram first, then YouTube, then TikTok.

7.  **Dashboard:** views and links per platform from Buffer's metrics, once the open questions are settled.

See the Features tab for how each one works.

After the MVP: the editor, if beat-matched batches still need manual fixes.

## Sources

- [0dB.studio](https://www.0db.studio/) (feature reference)

- [Remotion license and pricing](https://www.remotion.dev/docs/license/pricing) · [License FAQ](https://www.remotion.dev/docs/license/faq) · [Hardware acceleration](https://www.remotion.dev/docs/hardware-acceleration) · [GPU in the cloud](https://www.remotion.dev/docs/miscellaneous/cloud-gpu) · [Transcribing audio](https://www.remotion.dev/docs/captions/transcribing) · [Editor Starter](https://www.remotion.dev/docs/editor-starter/buy)

- [Revideo](https://github.com/redotvideo/revideo) · [designcombo/react-video-editor](https://github.com/designcombo/react-video-editor)

- [WhisperX paper](https://arxiv.org/html/2303.00747v2) · [Source separation for lyrics transcription](https://arxiv.org/html/2506.15514v1) · [python-audio-separator](https://pypi.org/project/audio-separator/)

- [Beat This!](https://pypi.org/project/beat-this/) · [GlobalTap benchmark](https://arxiv.org/pdf/2611.11137) · [Essentia](https://essentia.upf.edu/)

- [Pexels API](https://www.pexels.com/api/documentation/) · [Pixabay API](https://pixabay.com/api/docs/)

- [TikTok upload API](https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video) · [TikTok content sharing guidelines](https://developers.tiktok.com/docs/en/content-sharing-guidelines) · [Instagram content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) · [YouTube videos.insert](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert)

- [Postiz](https://github.com/gitroomhq/postiz-app) · [Postiz specs](https://xcloud.host/what-is-postiz/)

&nbsp;

- [Buffer pricing and API limits](https://buffer.com/pricing) · [Buffer on multi-platform posting APIs](https://buffer.com/resources/social-media-api-multi-platform-posting/) · [Zernio pricing](https://zernio.com/pricing) · [Postiz Cloud plans](https://docs.postiz.com/cloud/plans)

- [Docker Desktop GPU support](https://docs.docker.com/desktop/features/gpu/) · [Jellyfin on NVIDIA under WSL2](https://jellyfin.org/docs/general/post-install/transcoding/hardware-acceleration/nvidia)
