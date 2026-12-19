import os
from datetime import datetime, timedelta, timezone
from contextlib import asynccontextmanager

import jwt
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, EmailStr, Field
from pymongo import AsyncMongoClient
from pymongo.errors import DuplicateKeyError
from pwdlib import PasswordHash

MONGODB_URL = os.environ["MONGODB_URL"]
DB_NAME = os.getenv("DB_NAME", "learning_hub")
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
TOKEN_DAYS = 30

client = AsyncMongoClient(MONGODB_URL)
db = client[DB_NAME]
password_hash = PasswordHash.recommended()
bearer = HTTPBearer(auto_error=False)

@asynccontextmanager
async def lifespan(app: FastAPI):
    await client.admin.command("ping")
    await db.users.create_index("email", unique=True)
    await db.progress.create_index("user_id", unique=True)
    yield
    await client.close()

app = FastAPI(title="Learning Hub API", version="1.0.0", lifespan=lifespan)
origins = [x.strip() for x in os.getenv("FRONTEND_ORIGIN", "*").split(",")]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=True, allow_methods=["GET", "POST", "PUT", "OPTIONS"], allow_headers=["Authorization", "Content-Type"])

class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

class ProgressPayload(BaseModel):
    progress: dict

def make_token(user_id: str) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode({"sub": user_id, "iat": now, "exp": now + timedelta(days=TOKEN_DAYS)}, JWT_SECRET, algorithm=JWT_ALGORITHM)

async def current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)):
    if not creds:
        raise HTTPException(status_code=401, detail="Sign in required")
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise ValueError("Missing subject")
    except (jwt.InvalidTokenError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user = await db.users.find_one({"_id": user_id}, {"email": 1})
    if not user:
        raise HTTPException(status_code=401, detail="Account not found")
    return {"id": user_id, "email": user["email"]}

@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "Learning Hub API"}

@app.post("/api/auth/register", status_code=201)
async def register(body: Credentials):
    email = body.email.lower()
    user_id = email
    doc = {"_id": user_id, "email": email, "password_hash": password_hash.hash(body.password), "created_at": datetime.now(timezone.utc)}
    try:
        await db.users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    return {"access_token": make_token(user_id), "token_type": "bearer", "email": email}

@app.post("/api/auth/login")
async def login(body: Credentials):
    email = body.email.lower()
    user = await db.users.find_one({"_id": email})
    if not user or not password_hash.verify(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    return {"access_token": make_token(email), "token_type": "bearer", "email": email}

@app.get("/api/auth/me")
async def me(user=Depends(current_user)):
    return {"email": user["email"]}

@app.get("/api/progress")
async def get_progress(user=Depends(current_user)):
    doc = await db.progress.find_one({"user_id": user["id"]}, {"_id": 0, "progress": 1})
    return {"progress": doc.get("progress", {}) if doc else {}}

@app.put("/api/progress")
async def save_progress(body: ProgressPayload, user=Depends(current_user)):
    if len(str(body.progress)) > 1_000_000:
        raise HTTPException(status_code=413, detail="Progress payload is too large")
    await db.progress.update_one(
        {"user_id": user["id"]},
        {"$set": {"progress": body.progress, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"saved": True}

@app.get("/")
async def root():
    return {"message": "Learning Hub API is running", "docs": "/docs"}
