import logging
import os

from flask import Flask
from flask_cors import CORS

logger = logging.getLogger(__name__)


# What pages may load. The ElevenLabs/LiveKit/jsDelivr entries are for the voice
# demo (WebRTC, WebSocket and its audio worklets); Turnstile is the
# signup check; Stripe and PayPal are for the checkout page.
_CSP = "; ".join((
    "default-src 'self'",
    "script-src 'self' blob: https://challenges.cloudflare.com https://static.cloudflareinsights.com"
    " https://cdn.jsdelivr.net/npm/@alexanderolsen/"
    " https://js.stripe.com https://*.paypal.com https://*.paypalobjects.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.paypal.com https://*.paypalobjects.com https://*.stripe.com",
    "media-src 'self' data: blob: https://storage.googleapis.com https://*.elevenlabs.io",
    "connect-src 'self' blob: data: https://*.elevenlabs.io wss://*.elevenlabs.io"
    " https://cloudflareinsights.com https://api.stripe.com https://*.paypal.com",
    "worker-src 'self' blob:",
    "frame-src https://challenges.cloudflare.com https://js.stripe.com https://hooks.stripe.com https://*.paypal.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
))


def create_app():
    """Create and configure the Flask application."""
    app = Flask(__name__)
    # Hard cap on request bodies (largest legit upload: voice-clone samples).
    app.config["MAX_CONTENT_LENGTH"] = 64 * 1024 * 1024

    @app.after_request
    def _security_headers(resp):
        h = resp.headers
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("X-Frame-Options", "DENY")
        h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        h.setdefault("Strict-Transport-Security", "max-age=31536000")
        h.setdefault("Content-Security-Policy", _CSP)
        h.setdefault("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)")
        return resp

    # CORS: tighten to your frontend origin(s) in production via CORS_ORIGINS.
    origins = os.getenv("CORS_ORIGINS", "*")
    allowed = [o.strip() for o in origins.split(",")] if origins != "*" else "*"
    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": allowed,
                "methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            }
        },
    )

    # Register blueprints.
    from app.routes.auth_routes import auth_blueprint
    from app.routes.api_routes import api_blueprint
    from app.routes.campaign_routes import campaign_blueprint
    from app.routes.org_routes import org_blueprint
    from app.routes.elevenlabs_webhooks import elevenlabs_blueprint
    from app.routes.agent_tools_routes import agent_tools_blueprint
    from app.routes.reception_routes import reception_blueprint
    from app.routes.restaurant_routes import restaurant_blueprint

    app.register_blueprint(auth_blueprint)
    app.register_blueprint(api_blueprint)
    app.register_blueprint(campaign_blueprint)
    app.register_blueprint(org_blueprint)
    app.register_blueprint(elevenlabs_blueprint)
    app.register_blueprint(agent_tools_blueprint)
    app.register_blueprint(reception_blueprint)
    app.register_blueprint(restaurant_blueprint)

    # Serve the built React app (single origin: UI + API behind one tunnel).
    from flask import send_from_directory
    from config import FRONTEND_DIST

    dist_available = os.path.isfile(os.path.join(FRONTEND_DIST, "index.html"))
    if dist_available:
        logger.info("Serving frontend from %s", FRONTEND_DIST)

    @app.route("/", defaults={"path": ""})
    @app.route("/<path:path>")
    def spa(path):
        # API and webhook routes are registered above and never reach here;
        # anything else is a static asset or a client-side route.
        if path.startswith("api/") or path.startswith("elevenlabs/"):
            return {"success": False, "error": "Not found"}, 404
        if not dist_available:
            return {"status": "ok", "message": "ElevenLabs Conversational AI calling API"}
        if path:
            full = os.path.join(FRONTEND_DIST, path)
            if os.path.isfile(full):
                return send_from_directory(FRONTEND_DIST, path)
        return send_from_directory(FRONTEND_DIST, "index.html")

    # Start the scheduled-call / campaign dispatcher. Under the Werkzeug dev
    # reloader, create_app() also runs in the watcher parent process; only the
    # serving child (WERKZEUG_RUN_MAIN=true) may dispatch, or calls double-fire.
    if os.environ.get("WERKZEUG_RUN_MAIN") == "true" or not _under_dev_reloader():
        from app.services import dispatcher

        dispatcher.start()

    logger.info("Flask app initialized")
    return app


def _under_dev_reloader() -> bool:
    """True when running via `python run.py` (Flask dev server with reloader)."""
    return os.environ.get("FLASK_ENV", "").lower() == "development"
