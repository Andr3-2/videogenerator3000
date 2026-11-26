import { SongList } from "@/components/songs/song-list";
import { Page } from "@/components/shell/page";

// Every song: open one to make videos from it, or upload a new one.
export default function Home() {
  return (
    <Page>
      <div className="mx-auto flex max-w-5xl flex-col gap-6">
        <SongList />
      </div>
    </Page>
  );
}
