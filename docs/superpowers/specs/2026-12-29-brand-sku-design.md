# Brand and SKU: one master record for the whole MMS

Date: 29 December 2026. Status: decisions taken; waiting for approval of this document.

## Intent

The MMS has "SBU" and "Brand" as two levels, and most modules save their names as text, so a rename breaks links.
Akij needs one level, **Brand**, with an optional level under it, **SKU** (for example Automobile has Benzol and Tyre).
Every module must point at the same record by ID, and the System Admin must see what a change will affect before making it.

## Rules

1. **Brand** replaces today's SBU. A brand may have **SKUs**; most have none.
2. Brand Custodians are tagged on the brand if it has no SKU, otherwise on each SKU.
3. Marketing Led Revenue, Brand (offline and digital):
   - brand without SKUs: one report on the brand;
   - brand with SKUs: one report per SKU. The brand total is the sum; nobody types it.
4. Marketing Led Revenue, PR: for each brand and month, PR enters **either** one amount on the brand **or** amounts
   on its SKUs, never both.
5. Targets stay per person, as now.
6. Removing a brand or SKU hides it. History is kept. Nothing is permanently deleted.
7. The screens say "Brand" wherever they now say "SBU". "Brand Custodian" keeps its name.

## Decisions of 29 December 2026

- **First SKU of a brand:** the brand's custodians, gateway status and files move to that first SKU. The admin adds
  custodians for the other SKUs. The preview shows this before confirming.
- **PR amount on a whole brand that has SKUs:** every SKU custodian of that brand gets the full amount in their KPI,
  as co-custodians of one brand do today. The brand total counts it once.
- **Registers:** zones, campaigns and offers are shared on the brand. A campaign or offer may name a SKU or cover the
  whole brand. On a whole-brand campaign each SKU report asks only for that SKU's share of the month's cost.
  The Demarcation Register of the brand serves all its SKUs.
- **Existing data (checked in the live MMS):** there is no Automobile brand; Benzol and Tyre are separate and neither
  is in Marketing Led Revenue.

## Data

- `public.brands` (`id` text primary key, `name` unique, `full_name`, `sector`, `profile` jsonb, `active`).
- `public.skus` (`id` text primary key, `brand_id` references brands, `name`, `profile` jsonb, `active`; name unique within a brand).
- IDs already in the MMS are kept: today's SBU ids become brand ids; a brand record under an SBU that holds more than
  one, or one with a different name from its SBU, becomes a SKU and keeps its id. A record with the SBU's own name is the brand itself.
- The Brand Custodian Gateway keeps status, gates and files in the `brand` document, keyed by these ids: one gateway
  record per brand without SKUs, or per SKU. Name and profile come from the tables, so both screens edit one record.
- `mlr_sbus` becomes the list of reporting units: it gains `brand_id`, `sku_id` (empty for the brand itself) and
  `route` (how the unit reports: full form, patient bills, direct). Its text key stays as an internal code that never
  changes; labels come from the brand and SKU names. Reports, cover, registers, campaigns and offers keep pointing at it.
  A SKU takes its brand's route.
- `kpi_revenue_sbus` (the separate KPI revenue list) gains `brand_id`. It stays at brand level.
- Records that save a brand name as text (activities, registers, campaigns, requests and the rest) gain `brandId` and,
  where one applies, `skuId`. The name is looked up for display. On a brand with SKUs the SKU may be left empty,
  meaning the whole brand.

## Admin screen and effects preview

**Brands & SKUs** replaces SBUs & Brands. Actions: add brand, add SKU, rename, move a brand under another as a SKU,
move a SKU out as a brand, hide, show again. Only the System Admin sees the buttons.

Every action first shows a preview from the database (`brand_impact`):

    Where it changes            Records   Effect
    Marketing Led Revenue         1       New row: Automobile / Tyre
    Brand Custodian Gateway       1       New record, needs a custodian
    Registers and campaigns       0       "Tyre" appears in the list
    KPI and targets               2       These people's figures include it

"Confirm change" applies it in one transaction (`brand_apply`): all of it happens or none of it.

## Changes over time

- A brand gets its first SKU: earlier reports stay on the brand. SKU reporting starts with the open month, or with the
  next month if the brand already has a Brand report for the open one.
- A brand moves under another as a SKU: its reporting unit, reports and custodians move with it.

## Conversion

Today each SBU holds one brand of the same name, so each becomes a brand with no SKU. **Benzol** and **Tyre** become
SKUs when the System Admin adds the brand **Automobile** and moves them under it. Any saved name that matches no brand
or SKU is listed for the admin to fix; it is not guessed.

## Build order

Each stage is one SQL file the user runs and one push, and the MMS keeps working between stages.

1. Tables, conversion, the Brands & SKUs screen, preview for brand and SKU records and the gateway.
2. Marketing Led Revenue: units, custodians, forms, PR by brand or SKU, totals and KPI.
3. Registers, campaigns, activities and requests.
4. KPI revenue list, remaining screens and labels; the fixed name lists are removed.

The preview reports each module as its stage arrives.

## Approaches

- **All at once:** cleanest, but one mistake can stop every module.
- **In stages (chosen):** old names and new ids exist side by side for a while; each stage can be checked alone.
- **Keep names and rewrite them on rename:** smallest, but still matched by text, which the user asked to end.

## Left to the builder

Screen layout inside the existing MMS style, function names beyond those above, and how each stage is tested.
