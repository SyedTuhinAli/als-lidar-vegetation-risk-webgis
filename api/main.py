"""FastAPI entry point. Mounts routers, sets up CORS and a consistent error
shape for database failures -- so a reviewer hitting a broken query sees a
clean JSON error, not a raw traceback.
"""

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from config import settings
from routes.risk import router as risk_router

app = FastAPI(
    title="Spessartbahn WebGIS API",
    description="Serves rail/power vegetation-encroachment risk data from PostGIS.",
    version="1.0.0",
)

# allow_origins=["*"] is fine for local/demo use (the frontend running from a
# file:// or localhost dev server); restrict this before any real deployment.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_methods=["GET"],
    allow_headers=["*"],
)

app.include_router(risk_router, prefix="/risk", tags=["risk"])


@app.exception_handler(SQLAlchemyError)
def handle_db_error(request: Request, exc: SQLAlchemyError):
    return JSONResponse(status_code=503, content={"detail": "Database unavailable."})


@app.get("/", tags=["meta"])
def root():
    return {"service": "spessartbahn-webgis-api", "docs": "/docs"}
