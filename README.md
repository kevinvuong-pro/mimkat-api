# Mimkat API

Backend API for Mimkat application built with NestJS, PostgreSQL, and Prisma ORM.

## 📋 Table of Contents

- [Tech Stack](#-tech-stack)
- [Prerequisites](#-prerequisites)
- [Installation](#-installation)
- [Configuration](#-configuration)
- [Running the App](#-running-the-app)
- [Scripts](#-scripts)
- [Project Structure](#-project-structure)
- [Testing](#-testing)
- [Deployment](#-deployment)

## 🛠 Tech Stack

### Core

- **[NestJS](https://nestjs.com/)** - Framework Node.js progressive
- **[TypeScript](https://www.typescriptlang.org/)** - Strongly typed programming language
- **[Node.js](https://nodejs.org/)** - JavaScript runtime (v20+)

### Database

- **[PostgreSQL](https://www.postgresql.org/)** - Relational database
- **[Prisma](https://www.prisma.io/)** - Next-generation ORM

### Authentication

- **[Passport](http://www.passportjs.org/)** - Authentication middleware
- **[JWT](https://jwt.io/)** - JSON Web Token
- **[Google OAuth 2.0](https://developers.google.com/identity/protocols/oauth2)** - Social login

### Storage & Media

- **[AWS S3](https://aws.amazon.com/s3/)** - Cloud storage
- **[Sharp](https://sharp.pixelplumbing.com/)** - High performance image processing

### Email

- **[Nodemailer](https://nodemailer.com/)** - Email sending library
- **[BullMQ](https://docs.bullmq.io/)** - Background job queue
- **[Redis](https://redis.io/)** - Queue broker and job state storage
- **[Firebase Admin SDK](https://firebase.google.com/docs/admin/setup)** - Firebase Cloud Messaging delivery
- **[Socket.IO](https://socket.io/)** - Authenticated realtime chat and WebRTC signaling

### Security & Utilities

- **[Helmet](https://helmetjs.github.io/)** - Security headers
- **[bcrypt](https://github.com/kelektiv/node.bcrypt.js)** - Password hashing
- **[class-validator](https://github.com/typestack/class-validator)** - Validation decorators
- **[class-transformer](https://github.com/typestack/class-transformer)** - Object transformation

## 📦 Prerequisites

- **Node.js** >= 20.0.0
- **Docker** for containerized database
- **npm** or **yarn** or **pnpm**
- **AWS Account** (for S3 storage)
- **Google OAuth Credentials** (for Google login)
- **SMTP Server** (for email service)
- **Firebase project** (for web push notifications)

## 🚀 Installation

### 1. Clone repository

```bash
git clone https://github.com/kevinvuong-pro/mimkat-api.git
cd mimkat-api
```

### 2. Install dependencies

```bash
npm install
# or
yarn install
# or
pnpm install
```

### 3. Create .env file

```bash
cp .env.example .env
```

### 4. Setup database & Redis

Start PostgreSQL and Redis with Docker Compose:

```bash
docker compose -f dev-compose.yml up -d
```

For local development, this starts:

- PostgreSQL on port `5432` (username: `kwong2000`, password: `1234abcd`, database: `mimkat`)
- Redis (`redis:8.6-alpine`, container `mimkat-redis`) on port `6379`

These credentials come from `dev-compose.yml` and are only for local
development. Do not reuse them in a deployed environment.

### 5. Run migrations

```bash
npm run prisma:migrate
# or
npx prisma migrate dev
```

### 6. Generate Prisma Client

```bash
npm run prisma:generate
# or
npx prisma generate
```

Prisma 7 generates the client into `src/generated/prisma` and uses the PostgreSQL
driver adapter. Keep `DATABASE_URL` configured when running Prisma migration
commands.

## ⚙️ Configuration

Create a `.env` file in the root directory with the following environment variables:

```env
# Database
DATABASE_URL="postgresql://kwong2000:1234abcd@localhost:5432/mimkat"

# JWT (required at startup; no default fallback)
JWT_SECRET="your-jwt-secret-key-at-least-32-chars"
JWT_REFRESH_SECRET="your-jwt-refresh-secret-key-at-least-32-chars"

# Google OAuth
GOOGLE_CLIENT_ID="your-google-client-id"
GOOGLE_CLIENT_SECRET="your-google-client-secret"
GOOGLE_CALLBACK_URL="http://localhost:3000/auth/google/callback"

# Email
MAIL_PORT=587
# Optional: omit to auto-detect (`true` for port 465, `false` otherwise); setting empty string forces `false`
# MAIL_SECURE=true
MAIL_HOST="smtp.gmail.com"
MAIL_FROM="noreply@mimkat.com"
MAIL_USER="your-email@gmail.com"
MAIL_PASSWORD="your-app-password"
ENABLE_SIGNUP_EMAIL_VERIFICATION=true

# Redis
REDIS_URL="redis://localhost:6379"

# Firebase Cloud Messaging (keep these credentials private)
FIREBASE_PROJECT_ID="your-project-id"
FIREBASE_CLIENT_EMAIL="firebase-adminsdk@example.iam.gserviceaccount.com"
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# CORS
CORS_ORIGIN="http://localhost:3001, http://localhost:3002"

# WebRTC TURN (optional; recommended in production)
TURN_SERVER_URLS="turn:turn.example.com:3478,turns:turn.example.com:5349"
TURN_USERNAME="short-lived-turn-username"
TURN_CREDENTIAL="short-lived-turn-credential"
TURN_SHARED_SECRET="your-turn-shared-secret"

# Server
PORT=3000
NODE_ENV="development"
# Optional: defaults to `1` in production, `false` otherwise
TRUST_PROXY=1

# AWS S3 Configuration
AWS_REGION="ap-southeast-1"
AWS_BUCKET_NAME="mimkat-storage"
AWS_ACCESS_KEY_ID="your-access-key"
AWS_ENDPOINT="https://oss.s3.mimkat.vn"
AWS_SECRET_ACCESS_KEY="your-secret-key"
```

📘 **For detailed instructions on obtaining environment variables**: See [Environment Variables Guide](./documents/setup/environment-variables.md)

📨 **Realtime chat setup, HTTP API, Socket.IO events, access rules, and TURN configuration**: See [Realtime Chat Guide](./documents/modules/chat.md).

## 🏃 Running the App

### Development mode

```bash
npm run start:dev
```

Server will run at `http://localhost:3000`

### Production mode

```bash
# Build
npm run build

# Start
npm run start:prod
```

### Debug mode

```bash
npm run start:debug
```

## 📜 Scripts

```bash
# Development
npm run start          # Start the application
npm run start:dev      # Start with watch mode
npm run start:debug    # Start with debug mode

# Build
npm run build          # Build for production

# Production
npm run start:prod     # Run production build

# Code Quality
npm run format            # Format code with Prettier
npm run format:beauty     # Run custom ESLint formatter across the repo
npm run format:beauty:file # Run custom ESLint formatter on specific file(s)
npm run lint              # Lint code with ESLint

# Testing
npm run test           # Run unit tests
npm run test:watch     # Run tests in watch mode
npm run test:cov       # Run tests with coverage
npm run test:debug     # Run tests with Node inspector
npm run test:e2e       # Run end-to-end tests

# Database
npm run prisma:generate  # Generate Prisma Client
npm run prisma:migrate   # Run migrations
npm run prisma:seed      # Seed initial RBAC roles, permissions, and dev users
npm run prisma:reset     # Reset database and re-apply migrations
npx prisma studio        # Open Prisma Studio (database GUI)

# Docker
docker compose -f dev-compose.yml up -d     # Start PostgreSQL & Redis in background
docker compose -f dev-compose.yml down      # Stop PostgreSQL & Redis
```

## 📁 Project Structure

```
mimkat-api/
├── documents/             # Project documentation
│   ├── apis/              # API documentation
│   │   ├── auth/          # Auth endpoints docs
│   │   ├── users/         # User endpoints docs
│   │   └── verification/  # Verification endpoints docs
│   ├── modules/           # Module documentation
│   ├── setup/             # Setup guides
│   └── tasks/             # Task documentation
├── prisma/
│   ├── schema.prisma      # Database schema
│   └── migrations/        # Database migrations
├── self-host/             # Production Docker Compose & Traefik config
├── src/
│   ├── auth/              # Authentication module
│   │   ├── constants/     # Auth constants
│   │   ├── guards/        # Auth guards (JWT, Google)
│   │   ├── strategies/    # Passport strategies
│   │   └── dto/           # Auth DTOs
│   ├── chat/              # Realtime chat & WebRTC signaling
│   ├── notifications/     # Notification inbox & FCM push delivery
│   ├── rbac/              # Role-based access control
│   ├── users/             # User management module
│   │   └── dto/           # User DTOs
│   ├── verification/      # Email verification & password reset
│   │   └── dto/           # Verification DTOs
│   ├── mail/              # Email service & BullMQ queue
│   │   └── queue/         # Mail queue producer & processor
│   ├── storage/           # File storage (S3)
│   │   └── providers/     # S3 storage provider (S3Service)
│   ├── image-processing/  # Image optimization
│   ├── config/            # Startup environment validation
│   ├── prisma/            # Prisma service
│   ├── redis/             # Shared Redis client & health check
│   ├── tasks/             # Background tasks
│   ├── common/            # Shared utilities
│   │   ├── constants/     # Shared constants (password policy)
│   │   ├── decorators/    # Custom decorators
│   │   ├── events/        # Internal event buses (chat, session)
│   │   ├── filters/       # Exception filters
│   │   ├── guards/        # Shared guards (RBAC)
│   │   ├── interceptors/  # Response interceptors
│   │   ├── interfaces/    # Shared interfaces
│   │   ├── utils/         # Utility functions
│   │   └── validators/    # Validators
│   ├── app.module.ts      # Root module
│   └── main.ts            # Application entry point
├── test/                  # Test files
├── Dockerfile             # Production container image
├── dev-compose.yml        # Local PostgreSQL & Redis Compose file
├── prisma.config.ts       # Prisma CLI configuration
├── .env                   # Environment variables
├── .env.example           # Environment template
└── package.json           # Dependencies
```

## 🧪 Testing

```bash
# Unit tests
npm run test

# Watch mode
npm run test:watch

# Test coverage
npm run test:cov

# E2E tests
npm run test:e2e
```

## API response contract

Successful responses are wrapped by the global response interceptor:

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Data retrieved successfully",
  "data": {},
  "timestamp": "2026-01-01T00:00:00.000Z",
  "path": "/resource"
}
```

Error responses use the same stable shape for both expected HTTP errors and
unexpected server errors:

```json
{
  "success": false,
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "errors": [
    {
      "field": "email",
      "message": "email must be an email",
      "constraint": "isEmail"
    }
  ],
  "timestamp": "2026-01-01T00:00:00.000Z",
  "path": "/auth/register"
}
```

Stack traces and internal exception details are logged server-side only and
are never returned to clients. `HttpExceptionFilter` logs `4xx` responses at
`warn` level without stack traces, logs `5xx` responses at `error` level with
stack traces, and redacts sensitive query parameters (`token`, `code`,
`password`, `accessToken`, `refreshToken`) from both server logs and the
response `path`.

## Role-based access control

The RBAC migration, default roles, initial permission catalog, bootstrap
procedure, and management endpoint permissions are documented in
[documents/modules/rbac.md](./documents/modules/rbac.md).

Push notification setup, endpoint permissions, and delivery retries are
documented in
[documents/modules/push-notifications.md](./documents/modules/push-notifications.md).

## Health check

`GET /health` is `@Public()` and skips global rate limiting (`@SkipThrottle()`).
It checks PostgreSQL, Redis, and the configured storage bucket, returning `200`
when all three dependencies are available and `503` otherwise. The self-host
Compose service uses this endpoint for its container health check.

## 🚀 Deployment

### 1. Build the application

```bash
npm run build
```

### 2. Set environment variables

Ensure all production environment variables are properly configured:

- `NODE_ENV=production`
- `TRUST_PROXY` (defaults to `1` in production; set `2` behind Cloudflare + Traefik)
- Production database URL
- JWT secrets (required at startup, different from development)
- AWS credentials
- SMTP credentials (and optional `MAIL_SECURE` if overriding port auto-detection)
- CORS_ORIGIN (production frontend URL)

### 3. Run migrations

```bash
npx prisma migrate deploy
```

### 4. Start application

```bash
npm run start:prod
```

For the Traefik/Coolify deployment, follow [self-host/README.md](./self-host/README.md).
