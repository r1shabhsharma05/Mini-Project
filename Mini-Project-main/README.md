<p align="center">
	<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f766e,100:22c55e&height=190&section=header&text=Healthcare%20Hub&fontSize=46&fontColor=ffffff&animation=fadeIn&fontAlignY=38&desc=Modern%20Healthcare%20Discovery%2C%20Booking%2C%20and%20AI%20Assistant&descAlignY=60" alt="Healthcare Hub Banner" />
</p>

<p align="center">
	<img src="https://readme-typing-svg.demolab.com?font=Poppins&size=22&duration=2500&pause=1000&color=0F766E&center=true&vCenter=true&width=760&lines=Find+Nearby+Hospitals+in+Real-Time;Book+Appointments+with+a+Smooth+Flow;Save+Favorites+and+Manage+Your+Profile;AI-Powered+Health+Chat+with+Gemini" alt="Typing Animation" />
</p>

<p align="center">
	<img src="https://img.shields.io/badge/Frontend-React%20%2B%20Vite-0f766e?style=for-the-badge" alt="Frontend" />
	<img src="https://img.shields.io/badge/Backend-Node.js%20%2B%20Express-15803d?style=for-the-badge" alt="Backend" />
	<img src="https://img.shields.io/badge/Database-Supabase-166534?style=for-the-badge" alt="Supabase" />
	<img src="https://img.shields.io/badge/AI-Gemini-14532d?style=for-the-badge" alt="Gemini" />
</p>

## Live

- **App:** https://healthcare-hub-nine.vercel.app/ (Vercel)
- **API:** https://healthcare-hub-backend-5yp9.onrender.com (Render free tier — first request after idle can take ~50s to wake)
- **Database/Auth:** Supabase project `yrwjqzbpdigjzzxmmqnm` (ap-southeast-1)

## Overview

Healthcare Hub is a full-stack healthcare mini platform built to make medical discovery and appointment workflows simple, fast, and user-friendly.

It combines:

- A React frontend for search, details, and booking flows
- An Express backend for healthcare APIs, favorites, and appointment storage
- Supabase for authentication, profile management, and protected data access
- Gemini integration for AI-based conversational assistance

## Core Features

- Secure user authentication and profile onboarding
- Nearby hospital discovery with location-aware search
- Hospital detail view with enriched healthcare information
- Appointment creation, listing, and cancellation
- Favorite hospitals management per user
- AI health assistant (Gemini when `GEMINI_API_KEY` is set on the backend; otherwise the endpoint answers with an honest "not set up yet" message instead of a fake reply)
- Row-Level Security (RLS) based data protection in Supabase

## Tech Stack

- Frontend: React, Vite, Axios, Leaflet
- Backend: Node.js, Express, CORS, Dotenv
- AI: Google Generative AI (Gemini)
- Database/Auth: Supabase (Auth, SQL, RLS, Storage)
- Tooling: Nodemon, Concurrently

## Project Structure

```text
Mini-Project-main/
|- backend/
|  |- data/
|  |  |- appointments.json
|  |  |- hospital-favorites.json
|  |- utils/
|  |  |- appointments-store.js
|  |  |- favorites-store.js
|  |  |- healthcare.js
|  |- server.js
|  |- package.json
|- config/
|- database/
|  |- schema.sql
|  |- migrations/
|- frontend-react/
|  |- src/
|  |  |- components/
|  |  |- styles/
|  |  |- utils/
|  |- package.json
|- package.json
|- README.md
```

## Architecture

```mermaid
flowchart LR
		U[User Browser] --> F[React Frontend]
		F --> B[Express Backend API]
		F --> S[Supabase Auth and DB]
		B --> G[Gemini API]
		B --> D[JSON Data Store]
		S --> P[(Profiles and Documents)]
```

## API Highlights

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /api/health | Health check |
| POST | /api/chat | AI chat response from Gemini |
| GET | /api/hospitals/nearby | Discover hospitals by location/query |
| GET | /api/hospitals/detail | Fetch enriched hospital details |
| GET | /api/services/search | Search healthcare services |
| GET | /api/places/nearby | Resolve nearby places/cities |
| GET | /api/appointments | List user appointments |
| POST | /api/appointments | Create appointment |
| DELETE | /api/appointments/:appointmentId | Delete appointment |
| GET | /api/favorites | List favorite hospitals |
| POST | /api/favorites | Add favorite hospital |
| DELETE | /api/favorites/:favoriteId | Remove favorite hospital |

## Quick Start

### 1. Prerequisites

- Node.js 18+
- npm 9+
- Supabase project
- Gemini API key

### 2. Clone Repository

```bash
git clone https://github.com/r1shabhsharma05/Mini-Project.git
cd Mini-Project/Mini-Project-main
```

### 3. Install Dependencies

```bash
npm install
npm --prefix backend install
npm --prefix frontend-react install
```

### 4. Environment Setup

Create env files manually.

Backend file: backend/.env

```env
PORT=5001
GEMINI_API_KEY=your_gemini_api_key
NODE_ENV=development
```

Frontend file: frontend-react/.env

```env
VITE_BACKEND_URL=http://localhost:5001
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

Important: Never commit any env file. Env files are intentionally ignored.

### 5. Run in Development

Run frontend and backend together:

```bash
npm run dev
```

Run individually:

```bash
npm run dev:backend
npm run dev:frontend
```

Default local URLs:

- Frontend: http://localhost:5173
- Backend: http://localhost:5001

## Database Setup (Supabase)

1. Open your Supabase SQL Editor.
2. Execute schema from:

- database/schema.sql

This sets up tables, RLS policies, and automated profile trigger logic.

## Deployment (live)

- **Frontend — Vercel:** project `healthcare-hub`, root directory `Mini-Project-main/frontend-react`, auto-deploys from `main`. Production env vars are set in the Vercel dashboard only: `VITE_BACKEND_URL`, `VITE_SUPABASE_URL`. (`VITE_SUPABASE_ANON_KEY` is intentionally unset there — the code currently falls back to a hardcoded key; see Known limitations.)
- **Backend — Render:** service `healthcare-hub-backend` (free Web Service), root directory `Mini-Project-main/backend`, auto-deploys from `main`. Only env var set: `NODE_ENV=production`. Add `GEMINI_API_KEY` (optionally `GEMINI_MODEL`, default `gemini-2.0-flash`) in the Render dashboard to turn the AI assistant on.
- No `.env` file is committed anywhere; deploys come from GitHub `main` only.

## Security Practices

- Env isolation: env files are git-ignored and never committed; keys are set in the Vercel/Render dashboards only
- RLS policies enabled for user-scoped data access
- API key handling through server-side configuration
- Input validation and defensive error handling across API routes

## Known limitations (honest status, 29 Nov 2026)

- AI chat on the live deployment does not answer yet: no `GEMINI_API_KEY` is set on Render and Ollama cannot run there. The endpoint returns an honest 503 instead of a fake reply.
- Hospital data is live OpenStreetMap/Overpass data when that API answers within 15s per attempt; otherwise the app serves clearly labelled sample data. Overpass is slow or unresponsive at times.
- Email signup does not require verification yet — Supabase "Confirm email" is off.
- Google sign-in opens the account chooser; the full callback back into the app still needs a real-account test.
- Two security clean-ups are still open in the public source: a hardcoded Supabase anon-key fallback in `frontend-react/src/utils/supabase.js` (remove it and rotate the key) and a hardcoded admin email/password check in `frontend-react/src/components/AuthModal.jsx` (replace with a Supabase admin role). The demo credential hint was removed from the login screen, but the credential itself is still in the repo.

## Suggested Improvements

- Add automated API tests (Jest + Supertest)
- Add frontend unit tests (Vitest + React Testing Library)
- Add Docker setup for one-command local environment
- Add CI workflow for lint, test, and security checks

## Recent fixes (27 Nov 2026)

- Nearby hospitals no longer hang: each Overpass attempt now has a 15-second timeout (`AbortSignal.timeout`), so a slow Overpass falls back to labelled sample data instead of timing out after 120s+ (live: `/api/hospitals/nearby` answers in ~16s).
- AI Assistant: the Send button now sends typed messages (it passed the click event into the chat handler); `/api/chat` uses Gemini when `GEMINI_API_KEY` is set and falls back to local Ollama, with an honest "not set up yet" message when neither is available.
- Find Service returns only genuine matches (priced catalog services, derived services, or a matching specialty) instead of inventing a service for every hospital.
- Favorites show real feedback (in-app message instead of a silent return / `window.alert`) and are reachable from the sidebar ("Saved Hospitals").
- Auth modal is a scrollable centred overlay (no more clipped heading/buttons on short screens); the admin demo credential hint was removed from the login screen.
- Hospital lists are labelled honestly: "Live" only for OpenStreetMap data, "Sample hospitals" for generated data; the stuck "Loading live hospital data..." text is replaced by a real loading state and an honest empty state. Generated hospital names are de-duplicated and the 0.00 km entry is gone.
- Landing stats counters fall back to their final values if animation frames are throttled.
- Doctor hospital dropdown is capped at 20 rendered options and shows the filtered count.
- Admin panel label reads "Hospitals (200 m – 50 km radius)"; past-dated appointments no longer show as "Upcoming".
- Google sign-in: the app now listens for auth state changes, so the session from the OAuth callback is picked up after returning to the app.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Commit your changes with clear messages
4. Open a pull request

## License

This project is currently for educational and demonstration purposes.


