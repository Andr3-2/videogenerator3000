# Features (MVP)

The app is called **VIDEO GENERATOR 3000** for now. These are its features and how each one gets built; the [mockups](mockups/) show every screen. Every preview uses the same Remotion composition as the export, so what you preview is exactly what gets posted.

## How the app is used

The app runs two separate loops. You fill the **library** once and keep adding to it over time. Then for each **build** you choose a song part, a mood and a mode, and the app reuses whatever footage in the library matches.

**First run:** a setup guide (`/setup`) opens by itself and walks through Buffer, stock keys, clips, a caption style and the first song, then desktop notifications. It can be skipped, and reopened from Settings, the quick search, or "Finish setup" in the menu while something is missing.

**Loop A: build the library (any time, independent of songs)**
Imported videos (uploads and the watched folder) arrive as sources: a page keeping the whole video, where you cut clips from it, several at once (5, 10 or 15 s) or one exact part. Videos are made from clips, never from a source itself.

1. Upload your own clips, or drop them into the watched folder.
2. Or search Pexels/Pixabay in the stock browser, preview, and tag the clips you like. Tagging downloads them.
3. Every clip carries one or more mood tags. It stays in the library and gets reused by every future build.

**Loop B: make videos (once per song part)**

1. **Song:** pick a song on the **Songs** page, or upload one with **New song**. A song is analysed only once (lyrics, word timings, beats, emphasis words); after that it's ready for any number of builds.
2. **Cut the part:** drag the start and end handles on the waveform. You can save the part with a name (e.g. "Chorus 1") to reuse it later.
3. **Mood:** pick one or more moods (multi-select). A clip with any of the chosen tags can be used, so Dark + Calm draws from both pools.
4. **Mode:** Batch (5, 10, 15 or 20 videos) or Single video (auto or step by step).
5. **Look:** choose the caption style(s), and for a batch, which ones it may shuffle between. Save these choices as a recipe if you want to repeat them.
6. **Build:** the app picks clips from the mood, cuts them on the beats, adds the captions and renders.
7. **Review and post:** preview with the platform overlays, keep the favourites, choose platforms, then post now or schedule.

**If a mood is short on footage:** clips may repeat across the videos of a batch, so the check is per video: before rendering, the app compares how many cuts one video needs with how many clips the chosen moods have. If there aren't enough, it warns you and offers to open the stock browser already searching that mood, so you can top it up in a minute.

So footage isn't chosen for each build: you curate the library once, and each build only picks a mood. In step-by-step single videos you can still swap individual clips by hand.

**Decided (24 Nov):**

- **Moods:** multi-select; a clip qualifies if it has any of the chosen moods.
- **Repeating clips:** a clip may appear in several videos of the same batch. Within a single video the app avoids using the same clip twice in a row.
- **Mixing sources:** clips cut from different videos (sources) are shared out evenly by source, not by clip count, so a source with 30 clips doesn't crowd out one with 3. A source comes back at most once in any 4 shots in a row; with fewer sources they take turns, and with one source the video uses it alone. A batch's videos also open on different sources. (`SOURCE_WINDOW` in `src/lib/cut-plan.ts`.)
- **Remembering choices:** each song remembers its last build: part, moods, mode, batch size and caption styles. The next build starts from those, and you change only what you want.

## 1. Caption designer, motion and emphasis words

A caption style is a named preset you build in a side panel while the preview plays next to it. The style is saved as JSON and passed straight into the Remotion composition, so every change shows up live. If no song is loaded, the preview loops some sample lyrics.

| Panel    | Setting        | Options                                                   |
|----------|----------------|-----------------------------------------------------------|
| Font     | Face           | 8 built-in presets (see section 6) plus fonts you upload  |
| Font     | Size, width    | Sliders                                                   |
| Font     | Spacing        | Letters (em), lines (×)                                   |
| Font     | Fill colour    | Swatches plus a colour picker                             |
| Font     | Outline        | Weight (off to thick), colour                             |
| Font     | Shadow         | Distance, softness, colour                                |
| Font     | Effects        | Glow strength                                             |
| Emphasis | Emphasis words | Size multiplier (e.g. 1.4×), own colour, optional pop animation |
| Motion   | Appear         | One word · Building up · Whole line                       |
| Motion   | Placement      | Stays put · Each line moves                               |
| Motion   | Lines          | One line · Stack                                          |

**How the motion stays in sync with the lyrics:** every word already has a start and end time from the song analysis. Lines come from the line breaks in your lyrics, so you control the phrasing.

- **One word:** only the word being sung is on screen.
- **Building up:** a line's words appear one by one as they're sung, and stay until the line ends.
- **Whole line:** the full line appears with its first word, and the word being sung is highlighted.
- **Each line moves:** every new line jumps to a different position from a preset list. **Stays put** keeps one position.
- **Stack:** the previous line stays above the current one, faded. **One line** clears it.

**Emphasis words:** in the lyrics review, click a word (or type it as `*word*`) to mark it. The style's Emphasis settings then draw it bigger and in its own colour. The marks belong to the song, so every video of that song uses them. Later, the app could suggest words such as the song title or the repeated hook, but it would never apply them without you.

## 2. Batch or single video

You choose Batch or Single on the "Mood and look" screen, next to the batch size; the start screen only picks the song. Both modes start the same way: pick a song, cut the part you want, then choose a mood. The video is exactly as long as that part, and both modes use the same recipe and render pipeline.

| Mode                       | What you get                        | How it works |
|----------------------------|-------------------------------------|--------------|
| Batch of videos            | Many shuffled versions to pick from | The recipe allows several caption styles, clip collections and framings. The batch generator mixes them into N variations, which land on the results wall. |
| Single video: auto         | One video                           | The app picks the section, clips and style from the recipe, then renders it. |
| Single video: step by step | One video                           | A guided wizard: cut the part → mood → clips → caption style → preview with platform overlay → render. Each step uses the same controls as the recipe, one choice at a time, so you don't need the timeline editor. |

## 3. Platform preview overlays

A "Preview as" toolbar above the Player lets you check that no caption sits behind an app's buttons. The overlay is drawn only in the preview and never ends up in the MP4.

- **Shape:** vertical 9:16 only.
- **Platform overlay:** TikTok, Instagram Reels, YouTube Shorts. Each one is a simplified drawing of that app's like/comment/share column, username, caption text and progress bar, using our own icons rather than copied artwork.
- **Safe-zone guides:** an on/off toggle that shades the areas the buttons cover.
- **Automatic warning:** the app compares where each caption line sits with the shaded areas and flags any overlap on the video card. You don't need to scrub through the video to find it.
- **Light and dark backgrounds.**

The apps change their layouts, so each platform's zone measurements live in one config file that you update by hand (`src/lib/platforms.ts`).

## 4. Choosing platforms when posting

On the review-and-post step, each starred video gets three switches: Instagram, YouTube, TikTok. Your defaults come from Settings. Then choose **Post now** or **Schedule**.

- **Each platform has its own rhythm.** For every platform that's switched on you pick the time between posts (2 days, 3 days, 4 days or 1 week) and a post time, so TikTok can post more often than Instagram. One start date applies to all of them.
- The panel lists the resulting dates per platform before you confirm.
- Each platform has its own caption field; YouTube also gets a title.
- Each video on each platform becomes one Buffer post, sent at its time by the scheduler.

## 5. Dashboard: numbers per video and platform

Buffer feeds the dashboard: its API returns metrics for each post through the personal key the app already uses. Each video becomes one Buffer post per platform, so the app stores the Buffer post IDs per video and adds the numbers up per video and per platform. The full table of what each platform reports is in [Buffer metrics](05-buffer-metrics.md).

- **Totals:** Audience, likes, comments, shares and videos posted, for the last 7 days, 30 days or all time.
- **Platform cards:** only the numbers each platform reports. Instagram: reach, impressions, likes, comments, saves, follows. TikTok: reach, likes, comments, shares. YouTube: views, likes, comments.
- **Per-video table:** Instagram reach, TikTok reach, YouTube views, likes, comments and shares, sortable, with per-platform details and an "Open in Buffer" link.
- **Audience** means reach on Instagram and TikTok and views on YouTube; there's no shared "views" number.
- **History:** the free plan keeps 30 days of post history, so the app saves a snapshot of every post's numbers once a day in its own database.
- New posts show "still syncing" until Buffer has numbers for them.

Open questions:

- [x] Does the API return the public link to each live post? Yes: `Post.externalLink`, saved as the post's public link once it's sent.
- [ ] Buffer marks its metrics queries "Experimental": check them with the first real posts.

## 6. Settings decided

| Setting                 | Decision                                                | Notes |
|-------------------------|---------------------------------------------------------|-------|
| Lyrics language         | English by default, with a language field on each song  | WhisperX aligns words with a model for each language, so adding another language later is a setting, not a rebuild. Test one song per new language first. |
| Batch size              | 5, 10, 15 or 20 videos                                  | Default 10. On the CPU, 20 takes about 4× as long as 5. |
| Footage moods           | 4 defaults plus your own, used like tags                | Defaults: Dark, Energetic, Dreamy, Calm. Type a new mood anywhere you tag a clip and it's created, with autocomplete so you don't end up with near-duplicates. A clip can have several moods, and you can rename or merge moods in settings. |
| Video length and shapes | As long as the part of the song you cut; 9:16 vertical  | You cut the part on a waveform with start and end handles. The handles snap to lyric lines and downbeats, so the cuts sound clean, and the part plays in a loop while you adjust it. |

**Caption font presets** (the same set 0dB.studio offers):

| Preset      | Font file                    | Licence |
|-------------|------------------------------|---------|
| TikTok Sans | TikTok Sans                  | [SIL Open Font License 1.1](https://developers.tiktok.com/blog/tiktok-sans-open-source), free for commercial use |
| Inter Bold  | Inter                        | Google Fonts (OFL) |
| Narrow      | Archivo Narrow (suggested)   | Google Fonts (OFL) |
| Bebas       | Bebas Neue                   | Google Fonts (OFL) |
| Rubik Mono  | Rubik Mono One               | Google Fonts (OFL) |
| Alte Haas   | Alte Haas Grotesk            | **Licence unclear: check before shipping it** (Schibsted Grotesk stands in) |
| Serif       | Instrument Serif (suggested) | Google Fonts (OFL) |
| Sans        | DM Sans (suggested)          | Google Fonts (OFL) |

[Google says](https://developers.google.com/fonts/faq) all Google Fonts can be used commercially. "Narrow", "Serif" and "Sans" are style names, not specific fonts, so the suggested fonts can be swapped. Alte Haas Grotesk is a free font from 2007 by Yann Le Coroller, but no official licence page was found for it. Download it from his own site and read the licence that comes with it, or use a Google Fonts alternative such as Schibsted Grotesk.

## 7. Stock clip browser: search, preview, tag to keep

You find stock footage inside the app. A clip is downloaded only once you tag it, so your library holds only clips you chose.

1. **Search** Pexels and Pixabay together from one search box. A Shape filter (Any, Vertical, Square, Horizontal) defaults to Any, and each result keeps its real shape.
2. **Preview:** hovering plays a clip muted, and clicking opens it larger, with your current song part playing over it.
3. **Tag to keep:** give the clip one or more moods (existing or new). That downloads the best vertical file into your library and saves where it came from.
4. Tagged clips then appear in the library and in recipes, exactly like your own clips.

**Any shape, saved at 1080 × 1920.** Every clip in the library is stored vertical at 1080 × 1920, including your own uploads. For square or horizontal clips you choose how they become vertical: **Crop to fill** (drag to choose what stays in frame) or **Fit + blurred edges** (the whole shot, with a blurred copy filling top and bottom).

Rules from the two sites that the browser follows:

- Pexels requires a [prominent link to Pexels](https://www.pexels.com/api/documentation/) wherever results are shown, so the results grid carries a "Videos by Pexels" credit. Its free key allows 200 requests per hour and 20,000 per month.
- [Pixabay](https://pixabay.com/api/docs/) asks that search results be cached for 24 hours and doesn't allow systematic mass downloads. Downloading one clip at a time when you tag it fits that rule.
- The app saves each clip's source and author, so you can check the licence later if you need to.

## 8. Calendar

A month view of everything posted and scheduled.

- Each day shows a tag per post with the platform, the time and the video number. Each platform has its own colour; scheduled posts are solid and posted ones faded.
- Platform filters show one platform's schedule on its own.
- Clicking a day lists its posts: scheduled ones can change time or be removed, posted ones link to their numbers on the dashboard.
- Later: drag a post to another day to move it.

## 9. Settings

- **Buffer:** the API key, a Test connection button, the channels Buffer finds, and which are on by default. Social accounts are connected inside Buffer.
- **Stock footage:** Pexels and Pixabay API keys with a working/not-set status.
- **Folders on your PC:** the watched clips folder and where finished MP4s are saved.
- **Moods:** rename, merge or delete.
- Keys are stored only on your PC.
