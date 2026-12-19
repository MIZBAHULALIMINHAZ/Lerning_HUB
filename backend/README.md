# Learning Hub API

FastAPI + MongoDB Atlas API for account authentication and cross-device progress sync.

## Local setup

1. Create a virtual environment and install `pip install -r requirements.txt`.
2. Set `MONGODB_URL`, `DB_NAME`, and a strong `JWT_SECRET`.
3. Run `uvicorn main:app --reload`.
4. Check `/api/health` and `/docs`.

## Endpoints

- `POST /api/auth/register` — create an account
- `POST /api/auth/login` — sign in
- `GET /api/auth/me` — current account
- `GET /api/progress` — fetch signed-in user's progress
- `PUT /api/progress` — save signed-in user's progress

Never commit real credentials or the `.env` file.
