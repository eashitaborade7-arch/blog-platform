# Blog Platform

A full-stack blogging platform: users register, log in, write/edit/delete posts, and comment on each other's posts.

**Stack:** Node.js, Express, SQLite (better-sqlite3), JWT auth, bcrypt password hashing, vanilla JS frontend.

## Run

```bash
npm install
npm start          # http://localhost:3000
npm test           # runs the end-to-end API test
```

Optional env vars: `PORT` (default 3000), `JWT_SECRET` (set this in production), `DB_FILE` (default `blog.db`).

## Features

- Registration, login, JWT-based authentication (7-day tokens, hashed passwords)
- Create, edit, delete blog posts (only the author can edit/delete)
- Comments on posts (authenticated users; comment author or post owner can delete)
- Paginated post list with comment counts
- Input validation, proper HTTP status codes, XSS-safe rendering

## REST API

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | – | `{username, email, password}` → `{token, user}` |
| POST | `/api/auth/login` | – | `{email, password}` → `{token, user}` |
| GET | `/api/auth/me` | ✔ | Current user |
| GET | `/api/posts?page=1&limit=10` | – | List posts (newest first) |
| GET | `/api/posts/:id` | – | Single post |
| POST | `/api/posts` | ✔ | `{title, content}` |
| PUT | `/api/posts/:id` | ✔ owner | Update post |
| DELETE | `/api/posts/:id` | ✔ owner | Delete post (and its comments) |
| GET | `/api/posts/:id/comments` | – | List comments |
| POST | `/api/posts/:id/comments` | ✔ | `{content}` |
| DELETE | `/api/comments/:id` | ✔ | Comment author or post owner |

Send the token as `Authorization: Bearer <token>`.

## Database schema

`users(id, username, email, password_hash, created_at)` ·
`posts(id, user_id→users, title, content, created_at, updated_at)` ·
`comments(id, post_id→posts, user_id→users, content, created_at)` — foreign keys cascade on delete.

## Project layout

```
server.js        Express app and all routes
db.js            SQLite connection and schema
public/          Frontend (index.html, single page)
test.js          End-to-end API tests
```

## Ideas to extend

Markdown rendering, tags/categories, search, likes, user profiles, image uploads, refresh tokens, rate limiting, moving to PostgreSQL.
