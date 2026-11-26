import { PostsView } from "@/components/posting/posts-view";
import { Page } from "@/components/shell/page";

// Every post: upcoming, failed and posted.
export default function PostsPage() {
  return (
    <Page>
      <PostsView />
    </Page>
  );
}
