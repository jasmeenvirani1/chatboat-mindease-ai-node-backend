const mongoose = require("mongoose");

const { Schema, model } = mongoose;

const SubscriptionPlanSchema = new Schema(
  {
    planName: { type: String, required: false },
    // Region this plan unlocks (region-scoped plans). Empty for tier plans.
    region: { type: String, default: "" },
    // Membership tier the plan grants: "pro" or "global".
    tier: { type: String, enum: ["pro", "global", ""], default: "" },
    price: { type: String, required: false },
    // ISO 4217 code. Defaults to USD; set per plan to sell in another currency.
    currency: { type: String, default: "usd", lowercase: true },
    billingCadence: { type: String, required: false },
    highlight: { type: String, required: false },
    features: { type: [String], default: [] },
    isPopular: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    // Set when this row is generated from a Region pricing document. Such a
    // row is edited only through that document, never directly.
    managedBy: { type: Schema.Types.ObjectId, ref: "RegionPricing", default: null, index: true },
  },
  { timestamps: true },
);

const SubscriptionPlans = model("SubscriptionPlans", SubscriptionPlanSchema);

module.exports = SubscriptionPlans;
