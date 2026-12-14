# Changelog

What changed in each version, newest first. The app shows this in "What's new" (click the version, bottom-left)
and compares it with GitHub's copy to say when an update is out. Each release: a `## <version> — <date>` heading,
then one `- ` line per change, written for the person using the app. Bump `version` in package.json to match.

## 0.9.3 — 2026-12-14

### New
- Scheduling warns when YouTube posts would go over 2 in 24 hours: in the Post dialog, Change dates and a post's Move. It names the posts that would wait and go out later; you can still save.

## 0.9.2 — 2026-12-14

### Fixed
- A post moved more than once for YouTube's daily limit said it was moved from its previous new time; it now names the time you planned.

## 0.9.1 — 2026-12-14

### Fixed
- YouTube posts failed with "The daily posting limit for this channel has been reached!". YouTube takes 2 posts on a channel in any 24 hours, so a post that would be one too many now waits until there's room and shows a note saying when it was moved from. A post Buffer still refuses for its daily limit (on any platform) is moved to the next free time instead of failing.

## 0.9.0 — 2026-12-10

### New
- Picking a video in Generate video: the cards play when you point at them, and Space (or the eye on a card) opens the picked video in a player with sound. Songs can be listened to the same way before picking them.
- Align by sound finds where the song starts and ends in a video filmed with a camera, leaves out the talking and noise around it, and places each take when there are several. It says where it found the song and how much of it.

### Changed
- Back and Next sit at the top right of every Generate step, next to the search. Picking something no longer jumps to the next step: press Next when you're ready.
- Align by sound lines the song up to well under a millisecond, and keeps a live band in time even when it drifts from the recording.
- The app is smoother: lyrics following along, the timing editor and Generate clips do much less work while playing, and lists that refresh on their own only redraw when something changed.

### Fixed
- "Build settings are not valid" when starting a video with many caption warnings or uneven times. If something is still wrong, the message now says which setting.

## 0.8.8 — 2026-12-10

### New
- A video that's waiting or rendering has a Stop button on its page. A stopped video can be tried again or deleted.
- The song page shows its videos as the same cards as the Videos page.

### Changed
- Every page has the same width.
- The Any / Vertical / Square switches are the same height as buttons and fields, so the stock footage search, the YouTube link box and the Dashboard's Period line up.
- A section's play button turns into Pause while that section plays.
- The Calendar's arrows stay in place when the month changes.

### Fixed
- Filters on Videos, Posts and the other lists sometimes did nothing until the page was reloaded (after arriving through a link).
- A video could stay "Waiting to render" forever after the app was restarted mid-render. It's now put back in line, or marked as failed so you can try again.

## 0.8.7 — 2026-12-10

### Changed
- Every "Delete…", "Stop…" or "Archive…" asks the same way: what depends on it, any choice about it, then Keep, the safer option (Archive, Pause, Move, Rename or Duplicate instead) and the red button. Keep has the focus, so Enter never deletes anything.
- Deleting a video from its page uses the app's dialog instead of the browser's, and says whether its posts not sent yet are cancelled.
- Removing a post, a mood or a recipe asks in the same dialog; a post offers "Move instead", a mood "Rename instead" (renaming it to another mood's name merges them).
- Export lyrics uses the same menu as the ⋯ buttons; greyed-out formats say why when you hover them.

## 0.8.6 — 2026-12-10

### New
- Pick several clips in the Library to add or remove moods, or delete them together. Pick several videos on the Videos page to post or delete them together. Hover a card for its tick box; Shift-click selects a range.
- Videos can be shown as cards (a frame from each video, playing while you hover) or as a list you can sort by any column. Posts can be shown as a table too.
- Every card has a ⋯ menu in the same corner: generate clips from a song, generate a video from a clip, download or post a video, duplicate or delete a caption style.
- Song cards show the song's waveform.

### Changed
- Songs, clips, caption styles and videos use the same card at the same width.
- The Dashboard's table sorts by clicking a column heading (again to turn it round), with an Audience column; the sort stays in the address.
- The ⋯ menus on the song, source and batch pages work from the keyboard.

## 0.8.5 — 2026-12-10

### Changed
- Every dropdown looks and works the same, at the same height as the other fields, with a tick on the chosen option: the caption designer's lyrics, the Library preview's song, Generate clips' recipe, post schedules, Buffer channels and the Videos song filter.
- Dropdowns work from the keyboard: arrows, Enter, Esc, and typing a letter jumps to an option. Inside a dialog the list is never cut off.

## 0.8.4 — 2026-12-10

### New
- Undo and Redo (buttons, Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y) in the song sections, the lyric timing editor and Generate video's timeline.
- Generate clips has the same player bar as the rest of the app under the waveform (skip 5 s, play/pause, timeline, volume), plus "Start here" and "End here" to set the part from the playhead. Play starts at the part when the playhead is outside it.
- The edges of a selected part can be nudged with ← / → after clicking them (Shift for bigger steps), in Generate clips, Generate video and the Library trimmer. In Generate video the selected piece has handles to drag its start and end.

### Changed
- Selected parts and their handles look the same in every timeline.
- Unsaved changes show the same bar everywhere (sections, timing, lyrics) with Discard and Save, and leaving the page asks "Leave without saving?" instead of losing them. The caption designer asks too.

## 0.8.3 — 2026-12-10

### Changed
- Picking a song, a video or caption styles in Generate clips and Generate video works the same everywhere: a search, tag chips for videos, and cards with a tick on the one picked (numbered when you pick several caption styles).
- On/off switches look and work the same: Loop and Snap in Generate clips, Snap in Generate video, Bold/Italic/Underline in the caption designer.
- Moods and platforms are chosen with the same chips as the filters; the Calendar's platform filter shows counts and stays in the address.

### Fixed
- Opening the Calendar no longer shows the "Something went wrong" window (the month name was written in English by the server and in your language by the browser).

## 0.8.2 — 2026-12-10

### New
- Search on the Videos page (song, part or caption style), in the Library (clip name) and on Posts (song or caption).
- Press / anywhere to jump into the page's search box; Esc or × clears it.
- Filters stay in the address: a reload, Back or a shared link shows the same filtered list.

### Changed
- Every list has the same search box and filter chips, each chip showing how many it would show, with "Clear filters" when one is on and the same message when nothing matches.
- The Library's mood chips count the cards you see (they used to count every clip cut from a video), and moods with nothing in them are hidden.

## 0.8.1 — 2026-12-10

### New
- Drag the red line: press and drag on a timeline's ruler or an empty track and the playhead follows.
- The volume is remembered: set it once on any player and every player uses it, also after a reload.

### Changed
- Every timeline zooms the same way (Generate clips, Generate video, song timing, clip trimming): Ctrl + wheel zooms around the pointer, the wheel scrolls, and the bar under it has zoom in/out, Fit, Whole and a strip showing where you are in the song.
- Generate clips has a time ruler under the waveform.

## 0.8.0 — 2026-12-09

### New
- Songs are split into sections (intro, verse, chorus, bridge, outro…), found from the lyrics and their timing. They show as coloured bands under the song's player: click one to play it.
- A Sections view on the song page to fix them: rename, drag the edges, join, split where the player is, or go back to the detected ones.
- In Generate clips, click a section on the waveform to pick that part; Shift-click another to stretch the part to it. Generate video shows the sections as a lane on the timeline.
- Align by sound in Generate video: if the clip has the song in it, the app finds where it fits and lines it up for you (Undo puts it back).
- A karaoke line under the timeline in Generate clips and Generate video: the line being sung with the word lit, and the next line.
- Selecting a part of the song lists its lyrics, with the lines inside highlighted and lines cut off at an edge marked; click a line to jump to it.

### Changed
- Generate clips goes by steps: Song, Part, Captions, Clips. You can pick several caption styles in order: a batch shares them out, a single video uses the first.

## 0.7.0 — 2026-12-09

### New
- The menu is organised by what you're doing: Generate (Generate clips, Generate video), Assets (Library, Captions, Songs) and Share (Videos, Posts, Calendar, Dashboard), with Settings at the bottom.
- A Videos page lists everything you've made, batches and lyric videos, filtered by song and kind.
- Generate clips starts by picking the song, then the part, then the mode and look.
- When something unexpected goes wrong (a server error, the app not answering, a bug in a page), a window says what happened, with Copy details to send along.

### Changed
- Making a video starts under Generate: the song pages no longer have Make a video or Lyric video buttons. "Make another" on a video or batch opens the matching Generate page.
- All buttons, text boxes and dropdowns are the same height, and the menu is a little wider.
- The stock video preview and the cut editor use the same player as everywhere else; the song you play over a stock video starts and stops with it.

## 0.6.2 — 2026-12-09

### New
- One player everywhere (songs, videos, clips, caption previews, lyric videos): back 5 s, play/pause, forward 5 s, a timeline to jump anywhere, and the time. The song page's player also has a volume control.
- "Make a lyric video" in a clip's window takes you straight to picking the song and caption for that video.
- Videos render faster on an NVIDIA graphics card, which now encodes the final video. Without one (or if it fails) the computer's processor does it, as before.

### Fixed
- Clips play with their sound in the Library.
- The song you play over a stock video, and the cut and trim previews, stop when you leave the page.

## 0.6.1 — 2026-12-09

### New
- Import a song's lyrics with their timing from a subtitle (.srt, .vtt) or synced lyrics (.lrc) file. Analyse then uses the file's times instead of listening for each word, for songs the analysis times badly. Shift the times if the file was made for a video where the song starts later.
- Lyric videos go step by step: video, song, caption, then the timeline. Find the video by name or by its tags.

### Changed
- A lyric video now runs from the first piece of footage to the end of the last, instead of the whole song with a plain background where there's no footage.
- After importing lyrics, the song page says they aren't saved yet and offers Save and analyse. Leaving the lyrics or closing the tab with unsaved lyrics asks first.

### Fixed
- Analysing a song no longer leaves a big unused instrumental file behind each time.

## 0.6.0 — 2026-12-09

### New
- Lyric videos get a timeline: lay pieces of the footage on the song, move, trim, split and slide them until the singing lines up with the lyrics, and nudge lyric lines while you watch. Undo and Redo, zoom, and edges that snap to lyric lines. Your timeline is kept until you render.
- Posts page: posts are grouped by song or batch, then by platform, so you can change the caption of a whole group at once. Filter the posts by platform, like in the calendar.
- Import a song's lyrics from a file (.srt, .vtt, .lrc or .txt), and export them as subtitles (.srt, .vtt), synced lyrics (.lrc) or plain text from the song page.
- A seek bar under the caption preview, to jump to any part of the song.
- Timing editor: very short words are easy to fix. Zoom in closer, grab the selected word's edges even when it's a sliver, Shift-drag an edge to squeeze the next word, double-click a word to zoom to it, or move its start and end with the buttons under the timeline.

### Changed
- Videos made from several source videos mix them: the same source shows up at most once in any four shots in a row.
- The timing editor and the lyric-video timeline no longer lag on long songs, and the waveform loads in a moment instead of downloading the whole song.

### Fixed
- Playing a video file could stop with "Controller is already closed".

## 0.5.1 — 2026-12-07

### New
- Upload videos of any size to the Library (it used to stop at 1 GB). Big files go straight to disk instead of filling the app's memory.

### Changed
- Render on the make-video page stays off until you pick at least one footage mood, and says why next to the button.

## 0.5.0 — 2026-12-07

### New
- Lyric videos: pick a video from your Library, a song, where each starts and a caption style, and get one video of the whole song with its lyrics. It ends with the song, or earlier if the video runs out. Open it from the Lyric video button on the Songs page or on a video's Library page.

## 0.4.1 — 2026-12-07

### New
- Install on Linux with one command, like on a Mac: `curl -fsSL https://raw.githubusercontent.com/Andr3-2/videogenerator3000/main/scripts/install.sh | bash`. It uses your NVIDIA GPU when Docker can, and says what to fix when Docker isn't ready.

### Fixed
- The installer could stop with "line 45: unbound variable" on computers set to a non-UTF-8 language. The old Mac command still works.

## 0.4.0 — 2026-12-03

### New
- A new setup guide: a first page that explains what the app does and how it works (select clips, make captions, sync lyrics, make videos, post them), where you name your artist. Then the steps in that order, one after the other, without the menu.
- Do everything in the setup guide without leaving it: upload videos and cut them into clips, keep stock footage, pick a caption style, upload your first song.
- "Just make videos": choose whether an artist only makes videos or also posts them. Only making them hides Posts, Calendar, Dashboard, Buffer and the Post buttons. Change it any time in Settings → Posting.
- Set up video hosting (where Buffer downloads your videos from) in Settings → Video hosting, tested before it's saved. No more editing .env or restarting.

### Fixed
- Screen recordings (like GNOME screencasts) can be uploaded: they failed with "Last message repeated 599 times". Errors from video processing now say what went wrong.
- The caption style step is only done once you pick a style, not because of the starter styles.

## 0.3.2 — 2026-12-02

### New
- Pause, resume and stop a YouTube download, on its page or its Library card. Paused downloads carry on from where they were.
- Pause, resume and stop cutting a video into clips. Stopping keeps the clips already made.
- Pause and resume a batch while it renders, to give your PC back for a while. The video that was rendering starts over when you resume.
- Stop transcribing or analysing a song. The song goes back to how it was.

### Better
- YouTube downloads are about 10 times faster, and show their real progress.
- Analysing a song again is faster: it reuses the vocals it separated before.
- Updating builds the app once instead of twice, and keeps one copy of it on disk.

## 0.3.1 — 2026-12-02

### Fixed
- Downloading a YouTube video shows its progress instead of staying at 0%.
- When the disk is full, a download or render says so ("The disk is full…") instead of failing without a clear reason.
- Updating to 0.3.0 could leave the database on the old version, which broke the Posts pages and posting. The app now stops at startup and explains what to run when the database can't be updated.
- Spinners keep turning (more slowly) when Windows or macOS is set to reduce animations, so a running job doesn't look frozen.

## 0.3.0 — 2026-12-02

### New
- The version is shown in the bottom-left corner. Click it to see what changed in each version.
- When a newer version is on GitHub, the app says so, with what's new and the command to update. Dismiss it to hide it until the next version.

## 0.2.0 — 2026-12-02

### New
- Videos reach Buffer through your own storage (Cloudflare R2 or any S3-compatible storage, set in .env): uploaded just before each post and deleted once it's live. Your PC is no longer reachable from the internet, and the Cloudflare tunnel is gone.
- Posts: tick several posts and change their dates in one go (move them all, spread them out again, or change the time of day), with a preview. Remove or retry several at once.
- Timing editor for lyrics: drag words and whole lines, tap along to the song, re-align a stretch, place lines at the playhead (L), and jump with Shift/Ctrl + arrows. Words the analyzer guessed are highlighted.
- Dashboard: links to YouTube Analytics and TikTok Analytics.
- Install on a Mac with one command (see the README).

### Better
- The analyzer times parts Whisper didn't hear straight from your lyrics, skips fewer sung parts, and never starts a word before the previous one ends. Each analysis saves a debug file you can read with replay.py.
- A post waits instead of failing when its video link isn't reachable yet.
- Tests for scheduling, video hosting and lyric timing (npm test, pytest).

### Fixed
- Moving posts by whole days across a clock change no longer shifts them by an hour.
- The timing editor's playhead follows a song that was already playing; zoomed out, dragging a line moves it instead of stretching it; picking a line in the list lets the arrow keys move it straight away.

## 0.1.0

### New
- Songs with lyrics analysed into word timings, beats and vocals; captioned vertical videos rendered with Remotion; single videos and batches.
- Clip library: imports, stock (Pexels, Pixabay, YouTube), moods, cutting, trimming and framing.
- Caption styles, posting to Instagram, TikTok and YouTube through Buffer with a calendar, a dashboard with Buffer's numbers, and separate bands with their own songs, posts and Buffer account.
