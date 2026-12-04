# PDF Reader

A TanStack Start app for uploading and reading PDFs.

## Background PDF processing

Start PostgreSQL and set `DATABASE_URL` in `apps/server/.env`, using
`apps/server/.env.example` as a template. Set `VITE_API_URL` in
`apps/client/.env` when the client uses an API other than `http://localhost:3000`.
Then run these commands from the root.

```bash
bun install
bun run db:generate
bun run db:migrate
bun run dev
```

`db:migrate` applies the application migrations and initializes Workflow SDK's
PostgreSQL tables. Set `WORKFLOW_POSTGRES_URL` to use a separate database for
workflow state. Run `bun run workflow:setup` to bootstrap just that database.

The Hono server starts a worker that picks up saved uploads and retries
transient processing failures. An upload returns HTTP 202 with a document ID.
The reader uses that ID to check progress and can reopen the result after a
reload. Restart the dev server or run `bun run --cwd apps/server workflow:build`
after editing a workflow.
For a production server, run `bun run --cwd apps/server build` before
`bun run --cwd apps/server start`.

## Google sign-in

Generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`. Create a Google
OAuth client of type **Web application**. Put the secret and the Google
credentials (`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`) in `apps/server/.env`.

Register `http://localhost:3000/api/auth/callback/google` as an authorized
redirect URI in Google Cloud. Use `http://localhost:5173` to open the app.

Opening the reader redirects signed-out visitors to `http://localhost:5173/login`. For
deployment, set `APP_ORIGIN` and `BETTER_AUTH_URL` to the frontend and HTTPS API
origins in `apps/server/.env`, set `VITE_API_URL` to the HTTPS API origin in
`apps/client/.env`, and register the API's
`/api/auth/callback/google` URL with Google. Host the frontend and API on
the same site so the browser can send session cookies.

Build the production app with:

```bash
bun --bun run build
```
