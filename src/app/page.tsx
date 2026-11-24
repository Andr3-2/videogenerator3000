import { SongList } from "@/components/songs/song-list";

export default function Home() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8">
      <h1 className="text-3xl font-bold tracking-tight">New video</h1>
      <SongList />
    </div>
  );
}
