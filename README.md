# Marketing ERP App

AKIJ Resource — Marketing Management System (MMS).

A single-file web app (PWA) for the AKIJ Resource marketing team: tasks, calendar, KPIs, marketing-led revenue, team chat, and MAYA — an in-app assistant.

**Live app:** https://arl-marketing-management-system.vercel.app

## What it does

- 15 views: marketing control tower, processes, gateway, campaigns, coverage, crisis, awards, stakeholders, objectives and risks, governance and RACI, evidence, performance, calendar, chat, settings.
- Sign-in with Supabase Auth and row-level security. Five roles from System Admin to read-only Leadership.
- Live one-to-one and group chat with Supabase Realtime.
- KPI targets, approvals, scores, and the monthly marketing-led revenue report.
- Offline support and install as a PWA.

## MAYA — the in-app assistant

MAYA works inside the app and in the browser:

- Morning brief and deadline alerts in the notification bell.
- Plain-language insight from the figures the user is allowed to see.
- Policy Q&A: it splits policy documents into sections and finds the paragraph that answers a question.
- Reads Word and PDF files in the browser.
- Runs actions from chat, for example muting an alert type.

**MAYA is rule-based.** It uses local arithmetic, text matching and the user's own data. It does not call a large language model.

## Tech

- One `index.html` with vanilla JavaScript and hand-written CSS. No build step.
- Supabase: Postgres, Row-Level Security, RPC functions, Realtime, SQL migrations in `supabase/`.
- `localStorage` as a fallback when cloud tables are not set up.
- Browser PDF parsing with a bundled `pdf.js`.

## How it was built

The app was built with an AI coding agent workflow: a skill file that sets the rules, plan and spec documents in `docs/`, small steps, and a verification check after each step.

## Credit

This repository is a copy of the team repository
[sabbiriron1/AKIJ_Marketing_Management_System_App](https://github.com/sabbiriron1/AKIJ_Marketing_Management_System_App).
Most commits are by Md. Abir Ul Islam.
