#!/usr/bin/env python3
"""
Run script for starting the ElevenLabs Twilio Integration server
"""
import os
import logging
from config import setup_logging
from app import create_app

# Configure logging
setup_logging()
logger = logging.getLogger(__name__)

if __name__ == "__main__":
    # Set Flask environment
    os.environ['FLASK_ENV'] = os.environ.get('FLASK_ENV', 'development')

    # Get port from environment or use default
    port = int(os.environ.get('PORT', 5000))

    # Debug (Werkzeug interactive debugger + reloader) is OPT-IN via FLASK_DEBUG=1.
    # It allows remote code execution if ever exposed, so it defaults OFF — local
    # devs who want the reloader set FLASK_DEBUG=1. Production uses serve.py.
    debug = os.environ.get('FLASK_DEBUG', '0').lower() in ('1', 'true', 'yes')

    app = create_app()
    logger.info("Starting server on port %d (debug=%s)", port, debug)
    app.run(host='0.0.0.0', port=port, debug=debug)