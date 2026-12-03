# 06 Bands (workspaces)

One app, several bands. You switch between them from a picker in the menu; there are no logins (the app runs on your PC
for you alone). Agreed on 26 Nov 2026.

## What belongs to a band, and what's shared

| Per band | Shared by every band |
|---|---|
| Songs, with their parts, lyrics, recipes, batches and videos | The clip library: uploads, stock footage, YouTube imports, cut clips |
| Posts, the calendar | Moods |
| Dashboard numbers and their syncs | Caption styles |
| The Buffer connection (its own API key, so its own Buffer account) and posting defaults | Stock API keys, the watched folder, video hosting |
| Name, colour, logo, default post text (caption and hashtags) | Theme and notification preferences (kept in the browser) |
| Setup progress | |

## The picker

- Under the Search button in the menu: the current band's logo (or a dot in its colour) and name. It opens a list of
  bands, **Add band…** and **Band settings**. On the folded menu it's just the logo; in the phone drawer, the same list.
- The choice is remembered (a cookie, so the server knows it too). Every tab shows the same band.
- Switching reloads the app on the same page when it's a list (Songs, Posts, Calendar, Dashboard, Library, Caption
  styles, Settings), otherwise on Songs.
- Pages of one song, batch or video open whatever band they belong to (links from notifications keep working).

## A band's settings (Settings → Band)

- **Name** and **colour** (presets or any colour).
- **Logo**: pick one of the pictures of the band's Instagram, TikTok or YouTube channels as Buffer reports them
  (Buffer's `Channel.avatar`), or upload an image. A copy is saved on the PC, because those links can expire.
- **Default post text**: added under the song title in the post text for every new post (e.g. hashtags).
- **Buffer** and **posting defaults**: the same card as before, now for this band.
- **Archive band**: it's hidden from the picker and its scheduled posts stop; nothing is deleted. Archived bands are
  listed at the bottom of the band settings with **Restore**. The last band can't be archived.
- Songs don't move between bands.

## Activity and notifications

The activity trace and the pop-ups and desktop notifications cover every band, each line tagged with its band's colour,
so a render or post for another band is still seen. Sidebar counts (renders on Songs, failed posts on Posts) are for the
current band.

## Setup

Adding a band opens the setup guide for it: Buffer, then its first song. The shared steps (stock keys, clips, caption
style) show as done when they already are. The guide opens by itself for a band with no songs that hasn't finished or
skipped it.

## How it's built

- Table `bands`: id, name, colour, logo file, default post text, setup done, archived at, created at.
- `band_id` on `songs`, `builds` and `posts` (builds keep theirs even if the song is deleted; posts are filtered and
  sent by band). Videos, parts, words and snapshots belong through those.
- The per-band settings stay in the `settings` table, under keys with the band's id: `buffer.key@<band>`,
  `buffer.channels@<band>`, `posting.defaults@<band>`, `metrics.lastSync@<band>`, `posting.enabled@<band>` (false when
  the band only makes videos: no Posts, Calendar, Dashboard, Buffer or video hosting for it).
- Video hosting is shared by every band (it's only where videos wait for Buffer to download them).
- Upgrading: on start, if there are no bands, one is made (named after the YouTube channel Buffer reports, else "My
  band"); every song, build and post without a band joins it, and the old app-wide Buffer settings move to it.
- `currentBand()` (server) reads the `vg-band` cookie and falls back to the first band that isn't archived.
- The worker posts each post with its band's Buffer key and syncs numbers band by band.
