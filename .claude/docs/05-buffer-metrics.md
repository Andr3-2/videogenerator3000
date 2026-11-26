# Buffer metrics per platform

What Buffer's API reports for each post, per platform. This decides what the dashboard can show (see [Features §5](02-features.md#5-dashboard-numbers-per-video-and-platform)). Buffer's metrics queries are marked **Experimental**, so check them against the first real posts.

| Metric (Buffer name)  | Shown in the app as | Instagram | TikTok | YouTube |
|-----------------------|---------------------|:---------:|:------:|:-------:|
| reach                 | Reach (Audience on Instagram) | ✓ | ✓      |         |
| impressions           | Impressions         | ✓         |        |         |
| views                 | Views / Audience    |           | ✓      | ✓       |
| reactions             | Likes               | ✓         | ✓      | ✓       |
| comments              | Comments            | ✓         | ✓      | ✓       |
| shares + reposts      | Shares              | ✓         | ✓      |         |
| saves                 | Saves               | ✓         |        |         |
| follows               | Follows             | ✓         |        |         |

- **Audience** = views on YouTube and TikTok, reach on Instagram (Instagram reports no views through Buffer). There is no shared "views" number across the three.
- Seen on real posts (Nov 2026): TikTok returns views, reach, reactions, comments, shares, averageTimeWatched, totalTimeWatched and engagementRate; YouTube views, reactions, comments and engagementRate; Instagram nothing yet on a day-old reel.
- **Zeros before the first refresh**: until Buffer has fetched a post's numbers from the network, it lists every metric as 0. The app treats a post whose metrics are all 0 (or that has no `metricsUpdatedAt`) as "not fetched yet" and shows "…" instead of 0.
- Buffer's free plan keeps 30 days of post history, so the app stores a daily snapshot of each post's numbers in `metric_snapshots`.
- Empty cells: the platform doesn't report that metric, and the app leaves it blank rather than showing 0.
- The app reads these with Buffer's sent-posts list per channel (see [build status, step 7](build-status.md#step-7-dashboard-from-buffer-metrics)). Each sync records the metric types Buffer actually returned per platform in setting `metrics.lastSync`, so the table above can be checked against real posts.

