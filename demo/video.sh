#!/bin/bash
# Makes film.mp4 of the pictures that `./demo.sh film` kept.
set -euo pipefail
cd "$(dirname "$0")/film"
python3 - <<'P'
import json
l=json.load(open('list.json'))
with open('list.txt','w') as f:
    for a,b in zip(l,l[1:]+[None]):
        f.write(f"file {a['file']}\nduration {(b['at']-a['at']) if b else 1.5:.4f}\n")
    f.write(f"file {l[-1]['file']}\n")
P
ffmpeg -y -loglevel error -f concat -i list.txt -vf "fps=30,scale=1920:-2:in_range=pc:out_range=tv,format=yuv420p" -c:v libx264 -crf 18 -preset slow -movflags +faststart ../film.mp4
