# Brand and SKU, stage 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Brand and SKU records with permanent IDs, one Brands & SKUs screen, and an effects preview before every change.

**Architecture:** The `brand` document keeps its shape (`bizUnits` = brands, `sbus` = gateway records) and stays the only
write path, so every current page keeps working. A database trigger mirrors it into `public.brands` and `public.skus`,
keyed by the same ids, for later stages to reference. Screen logic lives in a new `brands.js`.

**Tech Stack:** plain browser JavaScript, Supabase/PostgreSQL, Node for tests.

**Spec:** `docs/superpowers/specs/2026-12-29-brand-sku-design.md`

**One change from the spec:** the spec makes the tables the master. Stage 1 keeps the document as the write path and the
tables as its mirror. Both screens already edit that one record, and no data path has to be rewritten.

## Global Constraints

- Only the System Admin sees the change buttons. Removing hides; history is kept.
- A brand's first SKU takes over the brand's custodians, gateway status and files.
- Brand names are unique; a SKU name may not equal another brand's or SKU's name.
- The screens say "Brand" and "SKU"; "Brand Custodian" keeps its name.

## Review Focus

- A record saved before SBUs existed (no `unitId`) must become a brand, not disappear.
- Moving a brand that has SKUs under another brand must be refused.
- Hiding the only SKU of a brand must leave the brand visible.
- Showing a hidden item whose name is taken again must be refused.
- A person tagged only as custodian (not admin) saving the gateway must not change brands, SKUs or hidden items.

---

### Task 1: Model (`brands.js`, `tools/test_brands.js`)

**Produces** `window.BR` / `module.exports`, each operation returning a new document and never changing its input:
`skus(doc, brandId)`, `own(doc, brandId)`, `addBrand(doc, brand, record)`, `addSku(doc, brandId, record)`,
`rename(doc, kind, id, name)`, `moveUnder(doc, brandId, targetId)`, `moveOut(doc, skuId, newBrandId)`,
`hide(doc, kind, id, newRecordId)`, `show(doc, id)`, `diff(before, after)`. A refused operation throws `Error` with the sentence to show.

- [ ] Write the tests (the rules above, one test each) and see them fail
- [ ] Implement; `node tools/test_brands.js` prints `ALL PASS`

### Task 2: Database (`supabase/brands_skus.sql`)

**Produces** tables `public.brands`, `public.skus`; trigger `docs_brand_sync`; guard covering `hiddenBrands`;
`public.brand_impact(p_names text[], p_unit text) returns table (place text, records bigint)` for the System Admin only.

- [ ] Write the SQL, safe to run twice
- [ ] Test on the local PostgreSQL: conversion of same-named, SKU, implied and hidden records; non-admin refusals

### Task 3: Screen (`brands.js`, `index.html`)

- [ ] `buForm(id, person)` adds or edits a brand; `brandForm(record, brandId, person)` adds or edits a SKU
- [ ] `renderBrands()`: brand cards, SKU cards, move, hide, hidden list; every change goes through the preview
- [ ] The gateway record form refuses a new name and says where to rename
- [ ] Browser test of each action on a local copy with a stand-in database; commit
