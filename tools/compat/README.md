# Local portrait MP4 finishing

Use trusted local exports only. Requires Node 22, ffprobe, FFmpeg and Chromium. From tools/compat run:

    npm ci --ignore-scripts
    node finish.cjs /absolute/input.mp4 /new/project
    DO_NOT_TRACK=1 npx --yes hyperframes@0.10.84 lint /new/project
    DO_NOT_TRACK=1 npx --yes hyperframes@0.10.84 render /new/project --fps 30 --workers 1 --strict --output /absolute/output.mp4

Use a new directory outside the checkout. Input is 1080x1920 H.264 with audio, 1–300 seconds. AAC is copied. Other audio uses the memory-limited compatibility utility (32 MiB input limit). To convert just the audio run:

    node compat.cjs /absolute/input.mp4 /absolute/new.mp4

This is an optional operator workflow. The browser does not run these commands. The fixed GSAP timeline adds motion and progress over the completed video. Do not publish the working directory or bundle these dependencies in the web client.

Review [GSAP terms](https://gsap.com/standard-license/) before extending to any visual editor, and [ffmpeg.js MP4 GPL terms](https://github.com/Kagami/ffmpeg.js#license) before distribution. [HyperFrames](https://github.com/heygen-com/hyperframes) supplies the CLI and the Apache-2.0 basis of the modified RMS sampler. See public/licenses/hyperframes.txt.
