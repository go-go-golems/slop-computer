#!/bin/sh
cd /home/claude/proto
{ cat src/head.html
  echo "<script>"
  echo "(() => {'use strict';"
  cat src/a-core.js src/b-chat.js src/c-views.js src/c2-images.js src/g-export.js src/d-runtime.js src/e-scen.js
  echo "})();"
  echo "</script>"
  echo "</body>"
  echo "</html>"
} > index.html
wc -c index.html
