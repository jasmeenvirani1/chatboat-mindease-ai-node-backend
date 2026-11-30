const mongoose = require("mongoose");

const { Schema, model } = mongoose;

// One price for one billing cycle. An empty price means "not sold".
const SlotSchema = new Schema(
  {
    price: { type: String, default: "" },
    isActive: { type: Boolean, default: true },
  },
  { _id: false },
);

// Everything about one tier (Pro or Global) in one region.
const TierSchema = new Schema(
  {
    isActive: { type: Boolean, default: true },
    isPopular: { type: Boolean, default: false },
    highlight: { type: String, default: "" },
    features: { type: [String], default: [] },
    monthly: { type: SlotSchema, default: () => ({}) },
    yearly: { type: SlotSchema, default: () => ({}) },
  },
  { _id: false },
);

/**
 * All the pricing of one region in one document: currency, Pro and Global,
 * monthly and yearly, with their descriptions. This is the only thing the
 * admin edits. The rows in `subscriptionplans` that checkout, refunds and
 * purchase history point at are generated from it (see helper/regionPricing).
 *
 * region "default" is the fallback shown to a region that has no document.
 */
const RegionPricingSchema = new Schema(
  {
    region: { type: String, required: true, unique: true, lowercase: true, trim: true },
    label: { type: String, default: "" },
    currency: { type: String, required: true, lowercase: true, trim: true },
    isActive: { type: Boolean, default: true },
    pro: { type: TierSchema, default: () => ({}) },
    global: { type: TierSchema, default: () => ({}) },
  },
  { timestamps: true },
);

module.exports = model("RegionPricing", RegionPricingSchema);
