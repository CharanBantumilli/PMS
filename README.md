# PMS — Property Management System

A modern, Property Management System for hotels, hostels, vacation rentals, serviced apartments and boutique properties.

## Proprietary Software

PMS is proprietary software. All rights reserved. No permission is granted to use, copy, modify, distribute, sell, sublicense, or operate PMS commercially as a hosted/SaaS service without prior written authorization.

Contributions of bug fixes or improvements are welcome, but submission does not grant contributors reuse or commercial rights. Contributors must not submit third-party code or confidential material they are not authorized to contribute.

## Getting Started

### Prerequisites

- **Node.js** 18+ and **npm**
- **PostgreSQL** 16 (local or hosted — Supabase, Neon, Railway, etc.)

### 1. Clone & Install

```bash
git clone https://github.com/CharanBantumilli/PMS.git
cd PMS
npm install
```

### 2. Database Setup

**Option A — Docker (all platforms)**

```bash
docker run -d --name pms-db \
  -e POSTGRES_USER=pms \
  -e POSTGRES_PASSWORD=pms123 \
  -e POSTGRES_DB=pms_saas \
  -p 5432:5432 postgres:16-alpine
```

**Option B — Local PostgreSQL**

**macOS (Homebrew):**
```bash
brew install postgresql@16
brew services start postgresql@16
createdb pms_saas
```

**Ubuntu / Debian:**
```bash
sudo apt update
sudo apt install postgresql postgresql-contrib
sudo systemctl start postgresql
sudo -u postgres createdb pms_saas
sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'pms123'"
```

**Windows:**
1. Download the installer from https://www.postgresql.org/download/windows/
2. Set the port and password during installation.
3. Create a database named `pms_saas` in pgAdmin or SQL Shell.

**Option C — Hosted (Supabase, Neon, etc.)**

Copy the connection string for `DATABASE_URL` in `.env`.

### 3. Environment Variables

Create a `.env` file in the project root:

```.env
DATABASE_URL="postgresql://postgres:pms123@localhost:5432/pms_saas"
NEXTAUTH_SECRET="generate-a-random-secret-at-least-32-characters"
NEXTAUTH_URL="http://localhost:3000"
APP_URL="http://localhost:3000"
```

### 4. Push Schema & Start

```bash
npx prisma db push
npx prisma generate
npm run dev
```

Open `http://localhost:3000`.

## Commands

```bash
npm run dev          # Start dev server
npm run build        # Production build
npm start            # Run production build
npm run typecheck    # TypeScript check
npm run lint         # ESLint
npx prisma db push   # Push schema changes to database
npx prisma generate  # Regenerate Prisma client
npx prisma studio    # Open database browser
```

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 14 (App Router) |
| Language | TypeScript |
| Database | PostgreSQL 16 |
| ORM | Prisma v5.22 |
| Auth | NextAuth.js (JWT sessions) |
| UI | Tailwind CSS 3, Radix UI, shadcn/ui |
| Validation | Zod |
| Charts | Recharts v2 |
| Payments | Razorpay |
| Email | Nodemailer (SMTP) |
