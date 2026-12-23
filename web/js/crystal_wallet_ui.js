/**
 * Gate Tactics Arena — T1–T8 Gate Crystal Wallet UI & Greedy-Change Payment Bridge (0-Token)
 * Seamlessly bridges legacy `guildVault.materials` (numeric energy) with full `guildVault.crystals` ({ T1..T8 }).
 */
import {
  GATE_CRYSTAL_ENERGY,
  normalizeCrystalWallet,
  calcCrystalWalletEnergy,
  planCrystalPayment,
  executeCrystalPayment,
  calcDismantleCrystalReturn,
} from './forge_engine.js';

export const CRYSTAL_TIER_COLORS = {
  1: '#94a3b8',
  2: '#38bdf8',
  3: '#4ade80',
  4: '#a78bfa',
  5: '#fbbf24',
  6: '#fb7185',
  7: '#f97316',
  8: '#e879f9',
};

/**
 * Ensure `vault.crystals` ({ T1..T8 }) exists and stays synced with legacy `vault.materials`.
 * If legacy code added/subtracted `vault.materials` directly, the delta is reflected in T1.
 */
export function syncVaultCrystals(vault) {
  if (!vault || typeof vault !== 'object') return normalizeCrystalWallet({});
  if (!vault.crystals || typeof vault.crystals !== 'object') {
    vault.crystals = normalizeCrystalWallet({ T1: Math.max(0, Math.round(Number(vault.materials) || 0)) });
    vault._lastSyncedMatEnergy = calcCrystalWalletEnergy(vault.crystals, 1);
    vault.materials = vault._lastSyncedMatEnergy;
    return vault.crystals;
  }
  vault.crystals = normalizeCrystalWallet(vault.crystals);
  const walletEnergy = calcCrystalWalletEnergy(vault.crystals, 1);
  const curMat = Math.max(0, Math.round(Number(vault.materials) || 0));
  if (typeof vault._lastSyncedMatEnergy === 'number' && curMat !== vault._lastSyncedMatEnergy) {
    const delta = curMat - vault._lastSyncedMatEnergy;
    if (delta > 0) {
      vault.crystals.T1 += delta;
    } else if (delta < 0) {
      const deductPlan = planCrystalPayment(vault.crystals, Math.abs(delta), 1, false);
      if (deductPlan.ok) {
        vault.crystals = executeCrystalPayment(vault.crystals, deductPlan);
      } else {
        vault.crystals.T1 = Math.max(0, vault.crystals.T1 + delta);
      }
    }
  }
  const finalEnergy = calcCrystalWalletEnergy(vault.crystals, 1);
  vault.materials = finalEnergy;
  vault._lastSyncedMatEnergy = finalEnergy;
  return vault.crystals;
}

export function addVaultCrystals(vault, tier = 1, qty = 0) {
  syncVaultCrystals(vault);
  const t = Math.max(1, Math.min(8, Math.round(Number(tier) || 1)));
  const n = Math.max(0, Math.floor(Number(qty) || 0));
  if (n > 0) {
    vault.crystals[`T${t}`] = (vault.crystals[`T${t}`] || 0) + n;
  }
  const finalEnergy = calcCrystalWalletEnergy(vault.crystals, 1);
  vault.materials = finalEnergy;
  vault._lastSyncedMatEnergy = finalEnergy;
  return vault.crystals;
}

export function commitVaultCrystalPayment(vault, plan) {
  syncVaultCrystals(vault);
  if (!plan?.ok) return { ok: false, wallet: vault.crystals };
  vault.crystals = executeCrystalPayment(vault.crystals, plan);
  const finalEnergy = calcCrystalWalletEnergy(vault.crystals, 1);
  vault.materials = finalEnergy;
  vault._lastSyncedMatEnergy = finalEnergy;
  return { ok: true, wallet: vault.crystals };
}

export function formatCrystalMap(map = {}) {
  const parts = [];
  for (let t = 8; t >= 1; t--) {
    const k = `T${t}`;
    const q = Number(map[k] || 0);
    if (q > 0) parts.push(`${k}×${q}（${q * GATE_CRYSTAL_ENERGY[t]}能）`);
  }
  return parts.length ? parts.join(' ＋ ') : '無';
}

export function formatPaymentConfirmText(plan, label = '鍛造裝備') {
  const lines = [
    `【高階結晶消耗與貪婪找零確認】${label}`,
    `• 需求純度：T${plan.minTier} 以上｜需求能量：${plan.requiredEnergy}`,
    `• 預計消耗：${formatCrystalMap(plan.spent)}（共 ${plan.paidEnergy} 能量）`,
    `• 能量守恆找零：${formatCrystalMap(plan.change)}（返還 ${plan.changeEnergy} 能量）`,
  ];
  if (plan.luxuryLevel >= 2) {
    lines.push('• 🌟 奢華鍛造 Lv.2（高 2 階以上）：白字鎖後半段＋稀有詞權重 0.55＋特殊詞 +10%＋衍生詞滿階上半區！');
  } else if (plan.luxuryLevel === 1) {
    lines.push('• ✨ 奢華鍛造 Lv.1（高 1 階）：白字鎖後半段＋稀有詞權重 0.55＋特殊詞機率 +10%！');
  }
  lines.push('確定執行扣款嗎？');
  return lines.join('\n');
}

export function renderCrystalWalletBarHtml(vault) {
  const w = syncVaultCrystals(vault);
  const totalE = calcCrystalWalletEnergy(w, 1);
  const badges = [];
  for (let t = 1; t <= 8; t++) {
    const qty = w[`T${t}`] || 0;
    if (t <= 2 || qty > 0) {
      const col = CRYSTAL_TIER_COLORS[t] || '#cbd5e1';
      badges.push(
        `<span title="T${t} 界門結晶（單顆=${GATE_CRYSTAL_ENERGY[t]}能量）" style="display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:4px;border:1px solid ${col};background:rgba(15,23,42,0.82);color:${col};font-size:11px;font-weight:bold;">T${t}×${qty}</span>`
      );
    }
  }
  return `<span style="display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap;">💎 <b>總能量 ${totalE}</b> ${badges.join('')}</span>`;
}

export { planCrystalPayment, calcCrystalWalletEnergy, calcDismantleCrystalReturn, GATE_CRYSTAL_ENERGY };
