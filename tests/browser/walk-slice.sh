#!/bin/bash
# One slice of the dead-control walk: start the dev server and headless Chrome, run a range of controls, stop them.
#   tests/browser/walk-slice.sh live 0 12
cd /home/sandbox/wt-key
pkill -9 -f google-chrome 2>/dev/null; rm -rf /tmp/cr-walk   # a fresh profile per run: the library lives in IndexedDB and would otherwise carry over
pkill -f 'next dev' 2>/dev/null
(setsid nohup npx next dev -p 3000 > /tmp/dev.log 2>&1 < /dev/null &)
for i in $(seq 1 60); do curl -s -o /dev/null http://localhost:3000/ && break; sleep 1; done
(setsid nohup google-chrome --headless=new --remote-debugging-port=9223 --user-data-dir=/tmp/cr-walk --no-sandbox --disable-gpu --autoplay-policy=no-user-gesture-required about:blank > /tmp/chrome-dc.log 2>&1 < /dev/null &)
for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:9223/json/version && break; sleep 0.5; done
python3 -u tests/browser/dead-controls.py "$@"
