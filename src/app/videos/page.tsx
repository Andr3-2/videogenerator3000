import { Page } from "@/components/shell/page";
import { VideosView } from "@/components/videos/videos-view";

// Everything the band has made: batches of clips and lyric videos. ?q=, ?song=<id> and ?kind=clips|lyric filter it
// (read in the browser, see useUrlFilters).
export default function VideosPage() {
  return (
    <Page>
      <VideosView />
    </Page>
  );
}
