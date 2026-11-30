#!/bin/sh
# macOS: Doppelklick startet den lokalen Helfer.
cd "$(dirname "$0")"
open "http://127.0.0.1:8765" 2>/dev/null
exec python3 server.py
