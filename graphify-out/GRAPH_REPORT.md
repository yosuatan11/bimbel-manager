# Graph Report - bimbel-manager  (2026-12-04)

## Corpus Check
- 142 files · ~69,694 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 10 file(s) not represented in the graph (top: (none) 3, .service 3, .toml 2)

## Summary
- 499 nodes · 1003 edges · 26 communities (21 shown, 5 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.92)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Dashboard Pages & UI
- Web App Dependencies
- Server Actions & Auth
- Root Tooling & Config
- Deployment & Architecture Docs
- Web TypeScript Config
- CI Workflow & Env
- Prisma CLI Reference
- DB Package Dependencies
- Prisma v7 Upgrade Guide
- Prisma Setup & MongoDB
- Auth & Layout Routes
- Parent Progress Mobile UI
- Prisma Client API Reference
- Owner Dashboard Mobile UI
- Prisma Compute Platform
- Owner Dashboard Desktop UI
- Bimbel Agape Brand Logo
- Domain Package Config
- PNPM Workspace Config
- SQL Driver Adapter Interfaces
- Driver Adapter Error Handling

## God Nodes (most connected - your core abstractions)
1. `requireUser()` - 32 edges
2. `Card()` - 29 edges
3. `Field()` - 28 edges
4. `PageTitle()` - 27 edges
5. `Badge()` - 25 edges
6. `ActionForm()` - 22 edges
7. `prisma-cli skill` - 22 edges
8. `Empty()` - 21 edges
9. `next` - 20 edges
10. `dateLabel()` - 19 edges

## Surprising Connections (you probably didn't know these)
- `Local Systemd and Cloudflare Tunnel Deployment` --semantically_similar_to--> `Cloudflare Tunnel Self-Host Procedure`  [INFERRED] [semantically similar]
  CHANGELOG.md → docs/DEPLOYMENT.md
- `StudentPage()` --calls--> `cycleState()`  [EXTRACTED]
  apps/web/src/app/(dashboard)/siswa/[id]/page.tsx → packages/domain/src/index.ts
- `Core Attendance and Fee Rules` --conceptually_related_to--> `Serializable Attendance Finalization`  [INFERRED]
  README.md → docs/IMPLEMENTATION.md
- `attendance()` --calls--> `date`  [EXTRACTED]
  tests/service.test.ts → apps/web/src/server/service.ts
- `owner()` --calls--> `BusinessError`  [EXTRACTED]
  apps/web/src/server/service.ts → packages/domain/src/index.ts

## Import Cycles
- None detected.

## Communities (26 total, 5 thin omitted)

### Community 0 - "Dashboard Pages & UI"
Cohesion: 0.15
Nodes (44): Activity(), labels, Fees(), Teachers(), Lesson(), Schedule(), Classes(), fields() (+36 more)

### Community 1 - "Web App Dependencies"
Cohesion: 0.06
Nodes (42): dependencies, better-auth@1.7.5, @better-auth/prisma-adapter@1.7.5, @bimbel/db@workspace:*, @bimbel/domain@workspace:*, lucide-react@^0.577.0, next@16.3.5, react@^19.2.0 (+34 more)

### Community 2 - "Server Actions & Auth"
Cohesion: 0.09
Nodes (30): GET, POST, ActionState, logout(), auth, Actor, audit(), bool (+22 more)

### Community 3 - "Root Tooling & Config"
Cohesion: 0.06
Nodes (32): config, devDependencies, dotenv@^17.2.3, @playwright/test@^1.58.2, prettier@^3.9.8, tsx@^4.21.0, @types/node@^24.0.0, typescript@^5.9.3 (+24 more)

### Community 4 - "Deployment & Architecture Docs"
Cohesion: 0.09
Nodes (16): Local Systemd and Cloudflare Tunnel Deployment, MVP Release v0.1.0, Critical Project Gaps, Security and CI Hardening Gaps, Cloudflare Tunnel Self-Host Procedure, Neon PostgreSQL Setup, Netlify Hosting Configuration, MVP Acceptance Criteria AC-01 to AC-20 (+8 more)

### Community 5 - "Web TypeScript Config"
Cohesion: 0.07
Nodes (23): compilerOptions, allowJs, incremental, jsx, paths, plugins, exclude, extends (+15 more)

### Community 6 - "CI Workflow & Env"
Cohesion: 0.07
Nodes (26): BETTER_AUTH_SECRET, BETTER_AUTH_URL, DATABASE_URL, DIRECT_URL, POSTGRES_DB, POSTGRES_PASSWORD, POSTGRES_USER, TEST_DATABASE_URL (+18 more)

### Community 7 - "Prisma CLI Reference"
Cohesion: 0.12
Nodes (24): PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION, prisma complete, prisma db execute, prisma db pull, prisma db push, prisma db seed, prisma debug, prisma dev (+16 more)

### Community 8 - "DB Package Dependencies"
Cohesion: 0.10
Nodes (25): dependencies, better-auth@1.7.5, dotenv@^17.2.3, pg@^8.20.0, @prisma/adapter-pg@7.10.0, @prisma/client@7.10.0, devDependencies, prisma@7.10.0 (+17 more)

### Community 9 - "Prisma v7 Upgrade Guide"
Cohesion: 0.09
Nodes (24): Prisma Accelerate Users (v7), accelerateUrl & @prisma/extension-accelerate, Driver Adapters (v7), Adapter Pool and SSL Configuration, PrismaClient Singleton Pattern, SQL Driver Adapter Packages, Explicit dotenv Loading & env() Helper, Environment Variables (v7) (+16 more)

### Community 10 - "Prisma Setup & MongoDB"
Cohesion: 0.11
Nodes (20): prisma-database-setup (Deprecated Skill), MongoDB Client API Mapping (v6 to Prisma 8), MongoDB Migrations Mapping (db push to Prisma 8 Lifecycle), MongoDB Schema to Prisma 8 Contract Mapping, MongoDB v6 to Prisma 8 Verify Cutover Checklist, prisma-mongodb-upgrade Skill, Prisma 6 MongoDB Setup Reference, Prisma 7 Client Setup Reference (+12 more)

### Community 11 - "Auth & Layout Routes"
Cohesion: 0.18
Nodes (10): More(), DashboardLayout(), dynamic, Login(), client, LoginForm(), PasswordForm(), groups (+2 more)

### Community 12 - "Parent Progress Mobile UI"
Cohesion: 0.19
Nodes (11): Manager-Reviewed Teacher Notes Gate, Riwayat Kehadiran Card, Curated Progress Callout Banner, Expiring Link Footer Notice, Header Bar with Private Access Badge, Student Progress Hero Section, Perjalanan Belajar Card, Single-Column Mobile Card Stack (+3 more)

### Community 13 - "Prisma Client API Reference"
Cohesion: 0.22
Nodes (13): Client Methods, $connect and $disconnect, $extends, PrismaClient Constructor, SQL Commenter Plugins, Filter Conditions and Operators, Model Queries, Query Options (+5 more)

### Community 14 - "Owner Dashboard Mobile UI"
Cohesion: 0.20
Nodes (10): Agenda Hari Ini Card, Mobile Bottom Navigation Bar, Daily Focus Motivational Banner, Paket Mendekati Selesai Card, Hero Greeting & Primary CTA, 2x2 KPI Summary Grid, Menunggu Pemeriksaan Card, Mobile-First Card & Bottom-Tab Layout Pattern (+2 more)

### Community 15 - "Prisma Compute Platform"
Cohesion: 0.31
Nodes (11): Prisma Platform CLI App Deploy, Auth and Workspace Selection, Prisma Compute Config, defineComputeConfig, create-prisma Compute Flow, Prisma Compute Framework Readiness, ComputeClient, Compute SDK and Management API (+3 more)

### Community 16 - "Owner Dashboard Desktop UI"
Cohesion: 0.20
Nodes (9): Agenda Hari Ini Card, Paket Mendekati Selesai Card, Editorial Hero Banner, 4-Column KPI Summary Grid, Owner Dashboard Desktop Screenshot, New Schedule CTA (+ Jadwal baru), Menunggu Pemeriksaan Card, Left Sidebar Navigation (+1 more)

### Community 17 - "Bimbel Agape Brand Logo"
Cohesion: 0.25
Nodes (8): Bimbel Agape Brand Logo, Closed Blue Book, Bimbel Agape Text, Hearts and Stars Motifs, Math Chalkboard Background, Open Book with 1+1 and 1+2, Stylized Tree Emblem, Tutoring Center Brand Identity

### Community 18 - "Domain Package Config"
Cohesion: 0.29
Nodes (6): exports, name, private, scripts, typecheck, type

### Community 19 - "PNPM Workspace Config"
Cohesion: 0.29
Nodes (6): allowBuilds, esbuild, prisma, @prisma/engines, sharp, packages

### Community 21 - "SQL Driver Adapter Interfaces"
Cohesion: 0.50
Nodes (4): SqlDriverAdapter, SqlDriverAdapterFactory, SqlMigrationAwareDriverAdapterFactory, Transaction

## Knowledge Gaps
- **75 isolated node(s):** `MVP Release v0.1.0`, `Bimbel Agape Management Web App`, `Monorepo Tech Stack`, `Neon PostgreSQL Setup`, `Netlify Hosting Configuration` (+70 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 202 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `Web App Dependencies` to `Dashboard Pages & UI`, `Auth & Layout Routes`, `Server Actions & Auth`, `Root Tooling & Config`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **What connects `MVP Release v0.1.0`, `Bimbel Agape Management Web App`, `Monorepo Tech Stack` to the rest of the system?**
  _75 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Web App Dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.05551020408163265 - nodes in this community are weakly interconnected._
- **Why does `@prisma/adapter-pg` connect `DB Package Dependencies` to `Dashboard Pages & UI`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **Should `Server Actions & Auth` be split into smaller, more focused modules?**
  _Cohesion score 0.08562367864693446 - nodes in this community are weakly interconnected._
- **Should `Root Tooling & Config` be split into smaller, more focused modules?**
  _Cohesion score 0.06025641025641026 - nodes in this community are weakly interconnected._
- **Should `Deployment & Architecture Docs` be split into smaller, more focused modules?**
  _Cohesion score 0.08602150537634409 - nodes in this community are weakly interconnected._