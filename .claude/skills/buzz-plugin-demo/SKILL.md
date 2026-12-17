---
name: buzz-plugin-demo
description: Record or repair a plugin demo.mp4, poster and README links for this Buzz monorepo, including media privacy and playback checks.
---

# Record the plugin demo

1. Choose a short sequence showing the user action, visible result and
   return path. Use fictional names, art and messages. Never record private
   chats or load remote assets. Review the whole clip before staging.
2. Install dependencies per [AGENTS.md](../../../AGENTS.md). For Persistent
   Highlights run `node scripts/capture-highlights.mjs frames` from the repo
   root with a new output directory. For another plugin adapt the
   [capture script](../../../scripts/capture-highlights.mjs) and
   [host fixture](../../../scripts/highlights-demo.js) under `scripts/`.
   Bundle the actual plugin.js with Playwright's test host, intercept all
   requests locally, advance the cursor and selections at 30 fps and assert
   the real plugin's outputs. State which host behavior was simulated.
3. The capture script already encodes and copies a clean source frame.
   For a custom sequence of numbered PNGs, run these commands in the frame
   directory. Pick a representative timestamp for the poster.

```sh
ffmpeg -framerate 30 -i %04d.png -an -c:v libx264 -crf 15 -pix_fmt yuv420p \
  -map_metadata -1 -metadata:s:v encoder= -fflags +bitexact -flags:v +bitexact \
  -bsf:v filter_units=remove_types=6 -movflags +faststart demo.mp4
ffmpeg -ss 4 -i demo.mp4 -frames:v 1 -map_metadata -1 -update 1 demo-poster.png
ffprobe -v error -count_frames -show_streams -show_format -show_chapters demo.mp4
ffmpeg -v error -i demo.mp4 -vf fps=1/2 review-%03d.png
```

4. Verify H.264, yuv420p, expected duration and frame count, no chapters
   or personal metadata and size ≤10 MiB. Shorten the clip or increase CRF
   if needed. Inspect the stills and play the video at desktop and phone
   widths. Copy the MP4 and PNG to the plugin folder. Never reuse the icon.
5. Start the plugin README with this block. Describe the actual result in
   the alt text. GitHub opens a file page and Buzz 1.0.19 shows only text.
   Avoid video tags and MP4 image embeds. Run `python3 scripts/check.py`
   from the repository root before staging.

```markdown
# Plugin name

[![Save a passage and find it after reloading](./demo-poster.png)](./demo.mp4)

[Watch the demo (mp4)](./demo.mp4)
```
