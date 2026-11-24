# Use cases (MVP)

The MVP has four groups of use cases. You start almost all of them; the only exception is scheduled publishing, which a timer starts. Video editing is shown dashed because it comes after the MVP.

| Actor      | Who or what                                      | Role                                               |
|------------|--------------------------------------------------|----------------------------------------------------|
| Artist     | You                                              | Primary actor: starts the use cases in every group |
| Scheduler  | A timer in the Node worker (BullMQ delayed jobs) | Starts scheduled publishing                        |
| Stock APIs | Pexels, Pixabay                                  | Supply stock clips on request                      |
| Buffer API | Buffer, free plan                                | Publishes to Instagram, YouTube and TikTok         |

How to read the diagrams: solid lines link an actor to the use cases it takes part in. In a dashed «include» arrow, the use case at the arrowhead always runs as part of the other one. In a dashed «extend» arrow, the use case at the tail is an optional addition to the one at the arrowhead.

## 1. Song and lyrics

![use cases · song and lyrics](images/use-cases-song-and-lyrics.png)

use cases · song and lyrics

Auto-transcribe is optional: it fills the lyrics text box when you have no lyrics, and you review the result. Analysing a song always isolates the vocals, times each word and detects the beats on the Python GPU worker.

## 2. Clip library and templates

![use cases · clip library and templates](images/use-cases-clip-library.png)

use cases · clip library and templates

Pexels and Pixabay take part only when you import stock clips. After that, every clip lives in your local library. A recipe saves the song section, collections, caption styles and pacing, so you can reuse them for each release.

## 3. Batches and review

![use cases · batches and review](images/use-cases-batches-and-review.png)

use cases · batches and review

Batch and single video both render on the Node worker; single video can run on auto or step by step. Preview shows the video under a TikTok, Reels or Shorts overlay so you can see what the buttons cover. Editing a video is dashed because it comes after the MVP.

## 4. Publishing

![use cases · publishing](images/use-cases-publishing.png)

use cases · publishing

You choose which platforms each video goes to. A post is published either by you (Post now) or by the Scheduler when its time comes, and both routes send the video to Buffer. The dashboard reads Buffer's metrics once a day. You connect your Instagram, YouTube and TikTok accounts once on Buffer's website, outside the app.

## 5. Activity diagram: from song to published post

![activity diagram · song to published post, 4 swimlanes](images/activity-song-to-post.png)

activity diagram · song to published post, 4 swimlanes

The highlighted actions are yours; everything else runs in the workers or in Buffer. Diamonds with labels in \[brackets\] are decisions. The unlabelled diamonds are merges, where the two branches join again. When you schedule a week, each post repeats the steps from "Wait until post time" down.
