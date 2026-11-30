const RegionPricing = require("../models/RegionPricingModel");
const SubscriptionPlans = require("../models/SubscriptionPlansModel");
const logger = require("../helper/logger");
const {
  normalizeRegionPricing,
  syncRegionPlans,
  retireRegionPlans,
  planRegionOf,
} = require("../helper/regionPricing");

// The only switches the table may flip without sending the whole form.
const TOGGLE_FIELDS = new Set([
  "isActive",
  "pro.isActive", "pro.isPopular", "pro.monthly.isActive", "pro.yearly.isActive",
  "global.isActive", "global.isPopular", "global.monthly.isActive", "global.yearly.isActive",
]);

const sendSyncFailure = (res, err, what) => {
  logger.error(`Region pricing ${what}: plan rows could not be updated`, err);
  return res.status(500).json({
    success: false,
    message: "Saved, but the live plans could not be updated. Save again to retry.",
  });
};

const RegionPricingController = {
  list: async (req, res) => {
    try {
      const data = await RegionPricing.find().sort({ region: 1 }).lean();
      res.set("Cache-Control", "no-store");
      return res.status(200).json({ success: true, total: data.length, data });
    } catch (err) {
      logger.error("List region pricing failed", err);
      return res.status(500).json({ success: false, message: "Failed to load region pricing" });
    }
  },

  create: async (req, res) => {
    const { value, error } = normalizeRegionPricing(req.body);
    if (error) return res.status(400).json({ success: false, message: error });
    try {
      if (await RegionPricing.exists({ region: value.region })) {
        return res.status(409).json({
          success: false,
          message: "This region already has pricing. Edit it instead.",
        });
      }
      const doc = await RegionPricing.create(value);
      try {
        await syncRegionPlans(doc.toObject());
      } catch (err) {
        return sendSyncFailure(res, err, "create");
      }
      logger.log(`Region pricing created: ${doc.region}`);
      return res.status(201).json({ success: true, data: doc });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ success: false, message: "This region already has pricing. Edit it instead." });
      }
      logger.error("Create region pricing failed", err);
      return res.status(500).json({ success: false, message: "Failed to save region pricing" });
    }
  },

  // Replaces the whole form (region cannot change).
  update: async (req, res) => {
    try {
      const existing = await RegionPricing.findById(req.params.id).lean();
      if (!existing) return res.status(404).json({ success: false, message: "Region pricing not found" });

      const { value, error } = normalizeRegionPricing({ ...req.body, region: existing.region });
      if (error) return res.status(400).json({ success: false, message: error });

      const doc = await RegionPricing.findByIdAndUpdate(existing._id, { $set: value }, { new: true }).lean();
      try {
        await syncRegionPlans(doc);
      } catch (err) {
        return sendSyncFailure(res, err, "update");
      }
      logger.log(`Region pricing updated: ${doc.region}`);
      return res.status(200).json({ success: true, data: doc });
    } catch (err) {
      logger.error("Update region pricing failed", err);
      return res.status(400).json({ success: false, message: "Failed to update region pricing" });
    }
  },

  // One switch from the table: { field: "pro.isPopular", value: true }
  toggle: async (req, res) => {
    const { field, value } = req.body || {};
    if (!TOGGLE_FIELDS.has(field) || typeof value !== "boolean") {
      return res.status(400).json({ success: false, message: "Unknown switch" });
    }
    try {
      const doc = await RegionPricing.findByIdAndUpdate(
        req.params.id,
        { $set: { [field]: value } },
        { new: true },
      ).lean();
      if (!doc) return res.status(404).json({ success: false, message: "Region pricing not found" });
      try {
        await syncRegionPlans(doc);
      } catch (err) {
        return sendSyncFailure(res, err, "toggle");
      }
      return res.status(200).json({ success: true, data: doc });
    } catch (err) {
      logger.error("Toggle region pricing failed", err);
      return res.status(400).json({ success: false, message: "Failed to update region pricing" });
    }
  },

  // Removing a region stops selling its plans. The plan rows stay (switched
  // off) because past purchases and refunds still point at them.
  remove: async (req, res) => {
    try {
      const doc = await RegionPricing.findByIdAndDelete(req.params.id).lean();
      if (!doc) return res.status(404).json({ success: false, message: "Region pricing not found" });
      await retireRegionPlans(doc);
      logger.log(`Region pricing removed: ${doc.region} (plans switched off)`);
      return res.status(200).json({ success: true });
    } catch (err) {
      logger.error("Delete region pricing failed", err);
      return res.status(400).json({ success: false, message: "Failed to delete region pricing" });
    }
  },
};

/**
 * Guard for the older single-plan endpoints: a row generated from a region
 * document must be edited through that document, or the two would drift.
 */
async function isManagedPlan(planId) {
  const row = await SubscriptionPlans.findById(planId).select("managedBy").lean();
  return !!row?.managedBy;
}

/** True when the region has a document, so a new Pro/Global row there would fight it. */
async function regionIsManaged(region) {
  const key = String(region || "").trim().toLowerCase();
  return !!(await RegionPricing.exists({ region: key === "" ? "default" : key }));
}

module.exports = { RegionPricingController, isManagedPlan, regionIsManaged, planRegionOf };
