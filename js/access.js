// ====== access.js — user tier / entitlement gating (extensible) ======
(function () {
    'use strict';

    App.register('access', function (exports, App) {
        const state = App.get('state');

        // Ordered tiers (low -> high). Extend by appending.
        const TIERS = ['free', 'plus', 'pro'];

        function tierRank(tier) {
            const i = TIERS.indexOf(String(tier || 'free'));
            return i >= 0 ? i : 0;
        }

        function currentTier() {
            const fromState = (state && state.get) ? state.get('userTier') : null;
            return String(fromState || 'free');
        }

        function normalizeRequirement(featureOrReq) {
            if (!featureOrReq) return { minTier: 'free' };
            if (typeof featureOrReq === 'string') return { minTier: featureOrReq };
            if (featureOrReq.access) return normalizeRequirement(featureOrReq.access);
            if (featureOrReq.minTier) return { minTier: String(featureOrReq.minTier) };
            if (featureOrReq.tier) return { minTier: String(featureOrReq.tier) };
            return { minTier: 'free' };
        }

        function canUse(featureOrReq, tier) {
            const req = normalizeRequirement(featureOrReq);
            return tierRank(tier || currentTier()) >= tierRank(req.minTier);
        }

        function filterAllowed(list, tier) {
            const t = tier || currentTier();
            return (Array.isArray(list) ? list : []).filter(item => canUse(item, t));
        }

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
