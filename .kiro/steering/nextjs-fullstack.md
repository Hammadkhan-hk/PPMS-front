---
name: nextjs-fullstack
description: >-
  Scaffolds production Next.js full-stack apps and enforces their structure:
  App Router, TypeScript, reusable components, Redux Toolkit, server rendering,
  next/image, and input performance. Use when the user starts a Next.js
  project, asks how to install Next.js, wants the folder structure, or asks
  to apply these Next.js rules. Do not invent a second structure or skill.
disable-model-invocation: false
---

# Next.js Full-Stack

This is the only scaffold for a new Next.js app. Do not create another structure, rule set, or skill for the same job. On a new project, copy every file in `rules/` into that project's `.cursor/rules/` and follow this file.

If `node_modules/next/dist/docs/` exists, read the page for any Next.js API before using it. Next.js 16 renamed `middleware.ts` to `src/proxy.ts` and the export to `proxy`.

## Install

```bash
npx create-next-app@latest app-name --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --turbopack --yes
cd app-name
npm install @reduxjs/toolkit react-redux zod
```

If a flag is rejected, run `npx create-next-app@latest --help` and keep TypeScript, Tailwind, ESLint, App Router, and `src/`. Do not add the Pages Router.

Then add `src/proxy.ts` only when a route must be gated. Add the store, `src/config/env.ts`, and the folders below. Copy `rules/*.mdc` into `.cursor/rules/`.

## Folder structure

```
src/
  app/
    (public)/
      layout.tsx
      page.tsx
      login/page.tsx
    (dashboard)/
      layout.tsx
      loading.tsx
      error.tsx
      dashboard/page.tsx
    api/
      health/route.ts
    layout.tsx
    not-found.tsx
    globals.css
  components/
    ui/
    layout/
    features/
  store/
    store.ts
    hooks.ts
    provider.tsx
    slices/
    api/
  lib/
    api/
    validators/
    utils.ts
  types/
  config/env.ts
  hooks/
  proxy.ts
```

## Routing
Use the App Router only. Server Components are the default. Add `"use client"` only for state, effects, events, or browser APIs.

## Redux Toolkit
Client store only. One store per browser session, created inside the provider so server requests never share it. Mount `StoreProvider` once in the root layout.

## Components
Check `components/ui` before creating a new control. Named exports. Default exports only for `page`, `layout`, `error`, `loading`, `not-found`, and `route`.

## TypeScript
`strict` stays on. No `any`. No `@ts-ignore` without a one-line reason. Type API payloads in `types/` and parse them with Zod in `lib/validators`.

## Images
Use `next/image` for content images. Inline SVG for icons.

## Inputs
Keep typing local. Commit to a query, the URL, or Redux when the user submits, or after a debounce of about 300ms for search.
