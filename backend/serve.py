#!/usr/bin/env python3
"""Production entrypoint: waitress (Windows-friendly WSGI), no debugger.

Serves the API *and* the built React frontend (see FRONTEND_DIST) on one
port, so a single tunnel exposes the whole app:

    python serve.py            # http://127.0.0.1:5000
    cloudflared tunnel --url http://localhost:5000

Single process by design — the dispatcher and recording poller assume one
worker (see CLAUDE.md). Threads handle concurrent requests.
"""

import logging
import os

from waitress import serve

from config import setup_logging
from app import create_app

setup_logging()
logger = logging.getLogger(__name__)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app = create_app()
    # Loopback only: visitors arrive through the Cloudflare tunnel. Listening on
    # the LAN would let devices skip Cloudflare and forge CF-Connecting-IP,
    # defeating the per-IP limits.
    host = os.environ.get("HOST", "127.0.0.1")
    logger.info("Serving (waitress) on %s:%d", host, port)
    serve(app, host=host, port=port, threads=16)
