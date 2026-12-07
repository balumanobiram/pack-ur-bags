from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.routers import admin, auth, balances, expenses, extras, plan, trips

app = FastAPI(title="Pack ur Bags API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(trips.router)
app.include_router(expenses.router)
app.include_router(balances.router)
app.include_router(plan.router)
app.include_router(extras.router)


@app.get("/api/health")
def health() -> dict[str, bool]:
    return {"ok": True}
