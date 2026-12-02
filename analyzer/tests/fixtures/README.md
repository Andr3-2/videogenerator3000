Debug files from real analyses (DATA_DIR/debug, written by every analysis) go here, one per song worth keeping as a
regression test. Copy one out of Docker with `docker compose cp analyzer:/data/debug/<file>.json analyzer/tests/fixtures/`.
`pytest` then replays each one and checks the words land where they did. They hold the song's lyrics.
