// @ts-check
// ====== access.js — user tier / entitlement gating (extensible) ======
(function () {
    'use strict';

    App.register('access', /** @param {any} exports @param {any} App */ function (exports, App) {
        const state = App.get('state');

        // Ordered tiers (low -> high). Extend by appending.
        const TIERS = ['free', 'plus', 'pro'];

        /** @param {any} tier @returns {number} */
        function tierRank(tier) {
            const i = TIERS.indexOf(String(tier || 'free'));
            return i >= 0 ? i : 0;
        }

        function currentTier() {
            const fromState = (state && state.get) ? state.get('userTier') : null;
            return String(fromState || 'free');
        }

        /** @param {any} featureOrReq @returns {{ minTier: string }} */
        function normalizeRequirement(featureOrReq) {
            if (!featureOrReq) return { minTier: 'free' };
            if (typeof featureOrReq === 'string') return { minTier: featureOrReq };
            if (featureOrReq.access) return normalizeRequirement(featureOrReq.access);
            if (featureOrReq.minTier) return { minTier: String(featureOrReq.minTier) };
            if (featureOrReq.tier) return { minTier: String(featureOrReq.tier) };
            return { minTier: 'free' };
        }

        /** @param {any} featureOrReq @param {any} [tier] @returns {boolean} */
        function canUse(featureOrReq, tier) {
            const req = normalizeRequirement(featureOrReq);
            return tierRank(tier || currentTier()) >= tierRank(req.minTier);
        }

        /** @param {any} list @param {any} [tier] @returns {any[]} */
        function filterAllowed(list, tier) {
            const t = tier || currentTier();
            return (Array.isArray(list) ? list : []).filter(item => canUse(item, t));
        }

        /** @param {any} featureOrReq @param {any} [tier] @returns {{ reason: string, minTier: string } | null} */
        function whyLocked(featureOrReq, tier) {
            const req = normalizeRequirement(featureOrReq);
            if (canUse(req, tier)) return null;
            return { reason: 'tier', minTier: req.minTier };
        }

        exports.TIERS = TIERS.slice();
        exports.tierRank = tierRank;
        exports.currentTier = currentTier;
        exports.normalizeRequirement = normalizeRequirement;
        exports.canUse = canUse;
        exports.filterAllowed = filterAllowed;
        exports.whyLocked = whyLocked;
    });
})();
