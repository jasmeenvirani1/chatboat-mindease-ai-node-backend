/**
 * Region pricing: validation, and the link between a RegionPricing document
 * (what the admin edits) and the plan rows that checkout, refunds and purchase
 * history point at.
 *
 * A region document has four price slots: Pro/Global x monthly/yearly. Each
 * slot is turned into one row in `subscriptionplans`. The row keeps its _id
 * for good (an existing row is reused, never replaced), so a purchase made
 * last year still resolves to a plan. Nothing else in the payment code needed
 * to change.
 */
const SubscriptionPlans = require("../models/SubscriptionPlansModel");
const { parsePlanPrice, ZERO_DECIMAL } = require("./planPricing");

const DEFAULT_REGION_KEY = "default"; // fallback document; its plan rows have region ""
const TIERS = ["pro", "global"];
const CYCLES = ["monthly", "yearly"];
const CADENCE = { monthly: "per month", yearly: "per year" };
const TIER_LABEL = { pro: "Pro", global: "Global" };
const CYCLE_LABEL = { monthly: "Monthly", yearly: "Yearly" };
const MAX_FEATURES = 12;

const planRegionOf = (regionKey) => (regionKey === DEFAULT_REGION_KEY ? "" : regionKey);
const cycleOf = (cadence) => (/year|annual/i.test(String(cadence || "")) ? "yearly" : "monthly");
const tidyPrice = (n) => String(Math.round(n * 100) / 100);

/**
 * Clean and check an admin's input. Returns { value } with a normalized
 * document body, or { error } with a message the admin can act on.
 * Only fields present in `input` are required to be valid; missing tiers are
 * filled with defaults so a create can be sent with just the prices.
 */
function normalizeRegionPricing(input) {
  const region = String(input?.region ?? "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(region)) {
    return { error: "Choose a region." };
  }
  const currency = String(input?.currency ?? "").trim().toLowerCase();
  if (!/^[a-z]{3}$/.test(currency)) {
    return { error: "Currency must be a 3-letter code, for example INR or USD." };
  }

  const value = {
    region,
    currency,
    label: String(input?.label ?? "").trim().slice(0, 60),
    isActive: input?.isActive !== false,
  };

  let pricedSlots = 0;
  for (const tier of TIERS) {
    const src = input?.[tier] || {};
    const features = (Array.isArray(src.features) ? src.features : [])
      .map((f) => String(f).trim())
      .filter(Boolean);
    if (features.length > MAX_FEATURES) {
      return { error: `${TIER_LABEL[tier]}: at most ${MAX_FEATURES} "what's included" lines.` };
    }
    if (features.some((f) => f.length > 160)) {
      return { error: `${TIER_LABEL[tier]}: each "what's included" line must be under 160 characters.` };
    }
    const highlight = String(src.highlight ?? "").trim();
    if (highlight.length > 160) {
      return { error: `${TIER_LABEL[tier]}: the tagline must be under 160 characters.` };
    }

    const out = {
      isActive: src.isActive !== false,
      isPopular: !!src.isPopular,
      highlight,
      features,
    };
    for (const cycle of CYCLES) {
      const rawPrice = String(src[cycle]?.price ?? "").trim();
      const slot = { price: "", isActive: src[cycle]?.isActive !== false };
      if (rawPrice !== "") {
        const where = `${TIER_LABEL[tier]} ${CYCLE_LABEL[cycle].toLowerCase()}`;
        if (!/^\d+(\.\d{1,2})?$/.test(rawPrice)) {
          return { error: `${where}: enter a plain number such as 499 or 7.99 (no symbol, at most 2 decimals).` };
        }
        const n = parsePlanPrice(rawPrice);
        if (n === null || n <= 0) return { error: `${where}: the price must be above 0.` };
        if (ZERO_DECIMAL.has(currency) && !Number.isInteger(n)) {
          return { error: `${where}: ${currency.toUpperCase()} has no decimals, enter a whole number.` };
        }
        slot.price = tidyPrice(n);
        pricedSlots += 1;
      }
      out[cycle] = slot;
    }
    value[tier] = out;
  }
  if (pricedSlots === 0) return { error: "Enter at least one price." };
  return { value };
}

/**
 * Work out the four plan rows for a region document, matched against the rows
 * that already exist. Pure: nothing is written. Used by the live sync and by
 * the seed script's dry run.
 *
 * `rows` are the existing plan rows (lean) of this plan region.
 */
function planRegionSlots(doc, rows) {
  const planRegion = planRegionOf(doc.region);
  const label = doc.label || planRegion || "Astria";
  const claimed = new Set();
  const slots = [];

  for (const tier of TIERS) {
    for (const cycle of CYCLES) {
      const t = doc[tier] || {};
      const slot = t[cycle] || {};
      const offered = !!parsePlanPrice(slot.price) && parsePlanPrice(slot.price) > 0;

      const fits = (e) => {
        if (claimed.has(String(e._id))) return false;
        if (cycleOf(e.billingCadence) !== cycle) return false;
        if (tier === "global") return e.tier === "global";
        return e.tier === "pro" || !e.tier;
      };
      const isMine = (e) => !!doc._id && String(e.managedBy || "") === String(doc._id);
      const candidates = rows.filter(fits).filter((e) => {
        if (isMine(e)) return true;
        if (!(Number(e.price) > 0)) return false; // never adopt a free trial
        return planRegion !== "" || e.currency === doc.currency; // fallback rows must share the currency
      });
      // Prefer a row this document already generated, then an explicit tier over an untiered legacy row.
      candidates.sort((a, b) => {
        const am = isMine(a) ? 0 : 1;
        const bm = isMine(b) ? 0 : 1;
        if (am !== bm) return am - bm;
        return (a.tier ? 0 : 1) - (b.tier ? 0 : 1);
      });
      const match = candidates[0] || null;
      if (match) claimed.add(String(match._id));

      slots.push({
        key: `${tier}:${cycle}`,
        tier,
        cycle,
        offered,
        match,
        fields: {
          planName: `${label} ${TIER_LABEL[tier]} ${CYCLE_LABEL[cycle]}`,
          region: planRegion,
          tier,
          currency: doc.currency,
          price: offered ? tidyPrice(parsePlanPrice(slot.price)) : match?.price || "0",
          billingCadence: CADENCE[cycle],
          highlight: t.highlight || "",
          features: t.features || [],
          isPopular: !!t.isPopular,
          isActive: !!(offered && doc.isActive !== false && t.isActive !== false && slot.isActive !== false),
          managedBy: doc._id,
        },
      });
    }
  }
  return slots;
}

/** Plan rows that can belong to this region document. */
function rowsQuery(doc) {
  const planRegion = planRegionOf(doc.region);
  return planRegion === ""
    ? { region: "", tier: { $in: ["pro", "global"] } }
    : { region: planRegion };
}

/**
 * Write the region document's prices to the plan rows. Idempotent: running it
 * twice changes nothing. A slot with no price is never created, and a row it
 * already generated is switched off.
 */
async function syncRegionPlans(doc) {
  const rows = await SubscriptionPlans.find(rowsQuery(doc)).lean();
  const slots = planRegionSlots(doc, rows);
  for (const s of slots) {
    if (s.match) {
      await SubscriptionPlans.updateOne({ _id: s.match._id }, { $set: s.fields });
    } else if (s.offered) {
      await SubscriptionPlans.create(s.fields);
    }
  }
  return slots;
}

/** The region document was removed: stop selling its plans (rows are kept for purchase history). */
async function retireRegionPlans(doc) {
  return SubscriptionPlans.updateMany({ managedBy: doc._id }, { $set: { isActive: false } });
}

module.exports = {
  DEFAULT_REGION_KEY,
  TIERS,
  CYCLES,
  planRegionOf,
  cycleOf,
  normalizeRegionPricing,
  planRegionSlots,
  rowsQuery,
  syncRegionPlans,
  retireRegionPlans,
};
