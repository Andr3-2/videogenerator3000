# Buffer metrics per platform

What Buffer's API reports for each post, per platform. This decides what the dashboard can show (see [Features §5](02-features.md#5-dashboard-numbers-per-video-and-platform)). Buffer's metrics queries are marked **Experimental**, so check them against the first real posts.

| Metric (Buffer name)  | Shown in the app as | Instagram | TikTok | YouTube |
|-----------------------|---------------------|:---------:|:------:|:-------:|
| reach                 | Reach / Audience    | ✓         | ✓      |         |
| impressions           | Impressions         | ✓         |        |         |
| views                 | Views / Audience    |           |        | ✓       |
| reactions             | Likes               | ✓         | ✓      | ✓       |
| comments              | Comments            | ✓         | ✓      | ✓       |
| reposts               | Shares              | ✓         | ✓      |         |
| saves                 | Saves               | ✓         |        |         |
| follows               | Follows             | ✓         |        |         |

- **Audience** = reach on Instagram and TikTok, views on YouTube. There is no shared "views" number across the three.
- Buffer's free plan keeps 30 days of post history, so the app stores a daily snapshot of each post's numbers in `metric_snapshots`.
- Empty cells: the platform doesn't report that metric, and the app leaves it blank rather than showing 0.
