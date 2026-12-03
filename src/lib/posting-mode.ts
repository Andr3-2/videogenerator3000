import { getBandSetting, setBandSetting } from "@/lib/bands";

// Each band either makes and posts videos, or only makes them (chosen in the setup guide, changed in Settings).
// Only making them hides what's about posting: Posts, Calendar and Dashboard in the menu, the Buffer and video hosting
// setup, Post buttons. Posts already scheduled still go out; nothing is deleted.

/** Posting is on unless the band turned it off (bands from before the choice post). */
export const postingOn = (saved: boolean | null) => saved !== false;

export const bandPosts = async (bandId: string) => postingOn(await getBandSetting<boolean>(bandId, "posting.enabled"));

/** On is the default, so it's stored only when off. */
export const setBandPosts = (bandId: string, on: boolean) => setBandSetting(bandId, "posting.enabled", on ? null : false);
