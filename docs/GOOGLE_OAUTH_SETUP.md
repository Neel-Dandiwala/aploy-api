# Fixing "Error 400: redirect_uri_mismatch"

The API uses **Fastify** and implements Google OAuth 2.0 directly (no Passport). The redirect URI is built from `API_URL` and must match Google Cloud Console exactly.

Google OAuth fails when the **redirect URI** your app sends does not **exactly** match one of the URIs configured in the Google Cloud Console.

## Step 1: Get your callback URL

Your API uses this callback URL (where Google redirects after the user signs in):

```
{API_URL}/auth/google/callback
```

- If you run the API on your machine at port 4000: **`http://localhost:4000/auth/google/callback`**
- No trailing slash. Use `http` for localhost (unless you use HTTPS locally).
- If your API runs elsewhere, set `API_URL` in `.env` to that base URL (e.g. `https://api.myapp.com`) and use **`https://api.myapp.com/auth/google/callback`**.

When you start the API (`npm run dev`), it logs the exact callback URL — **copy that** and use it in Step 2.

## Step 2: Add it in Google Cloud Console

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select your project (or create one).
2. Go to **APIs & Services** → **Credentials**.
3. Open your **OAuth 2.0 Client ID** (Web application), or create one:
   - Application type: **Web application**
   - Name: e.g. "Aploy local" or "Aploy dev"
4. Under **Authorized redirect URIs**, click **Add URI** and add **exactly**:
   - For local API: **`http://localhost:4000/auth/google/callback`**
   - No trailing slash, same scheme (`http`), same host, same path.
5. Under **Authorized JavaScript origins** (if present), add:
   - **`http://localhost:3000`** (your app)
   - **`http://localhost:4000`** (your API)
6. Save.

## Step 3: Env vars

In `aploy-api/.env`:

```env
# Base URL of this API (how the browser reaches it). Used for OAuth callback.
API_URL=http://localhost:4000

# Where to send the user after OAuth (your frontend).
APP_URL=http://localhost:3000

GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
```

- **API_URL** must be the base URL of the API as seen by the browser (so Google can redirect to `API_URL/auth/google/callback`). For local dev that’s `http://localhost:4000`.
- **APP_URL** is where the API redirects the user after OAuth (your Next.js app), e.g. `http://localhost:3000`.

## Common mistakes

| Problem | Fix |
|--------|-----|
| Trailing slash | Use `http://localhost:4000/auth/google/callback` not `.../callback/` |
| Wrong port | Use the port your API actually runs on (e.g. 4000) |
| 127.0.0.1 vs localhost | Use the same in Console as in your browser (usually `localhost`) |
| HTTP vs HTTPS | For local dev use `http://` in both code and Console |
| Typo in path | Path must be exactly `/auth/google/callback` |

## After changing redirect URIs

Changes in Google Cloud Console can take a few minutes. If it still fails, wait 2–3 minutes and try again, and double-check the URI character-by-character.
