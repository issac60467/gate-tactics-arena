/**
 * Gate Tactics Arena — 7-Layer Human Paper-Doll Generator (Warm Ink RPG Style)
 * Combines gender, age (young/mid/elder), skin tone, eyes, facial hair/wrinkles,
 * hair style & color, armor/tunic, and weapon into a crisp Data-URL SVG sprite
 * that works natively in both <img> tags and HTML5 <canvas>.
 */

const SKIN_TONES = [
  { base: '#f5d0b5', shade: '#deb090' },
  { base: '#ecc19c', shade: '#d4a077' },
  { base: '#dfa880', shade: '#c2885e' },
  { base: '#c68960', shade: '#a66b45' },
];

const HAIR_COLORS = {
  young: ['#2e241d', '#5c3c24', '#8f552b', '#c99742', '#9c3b2e', '#3a4f66'],
  mid:   ['#2b231d', '#543925', '#7a4d2c', '#8c7258', '#635c55'],
  elder: ['#d8dce0', '#bfc6cc', '#e8ebee', '#9ea6ad'],
};

const TUNIC_COLORS = [
  { main: '#4f6d4a', trim: '#c7a454' }, // forest green
  { main: '#465e78', trim: '#c9b47a' }, // slate blue
  { main: '#7d3f38', trim: '#d4a853' }, // burgundy
  { main: '#6b533b', trim: '#b89b6a' }, // leather brown
  { main: '#5b4b6e', trim: '#d1b36b' }, // arcane plum
  { main: '#7a6944', trim: '#e0c784' }, // sand gold
];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function inferStarterWeapon(stats) {
  const { STR, AGI, CON, PER, MAG, CHA } = stats;
  const maxV = Math.max(STR, AGI, CON, PER, MAG, CHA);
  if (MAG === maxV) return 'staff';
  if (CHA === maxV) return 'staff';
  if (PER === maxV) return 'bow';
  if (AGI === maxV) return 'dagger';
  if (CON === maxV) return 'shield_sword';
  return 'greatsword';
}

export function inferStarterArmor(stats) {
  if (stats.CON >= 26 || stats.STR >= 28) return 'plate';
  if (stats.MAG >= 24 || stats.CHA >= 24) return 'robe';
  return 'leather';
}

export function generateHumanAppearance(stats = {}) {
  const gender = Math.random() < 0.55 ? 'M' : 'F';
  const rAge = Math.random();
  const age = rAge < 0.55 ? 'young' : rAge < 0.85 ? 'mid' : 'elder';
  const skin = pick(SKIN_TONES);
  const hairColor = pick(HAIR_COLORS[age]);
  const tunic = pick(TUNIC_COLORS);

  const maleHairStyles = ['short_spiky', 'swept_back', 'messy', 'bald_sides'];
  const femaleHairStyles = ['long_straight', 'ponytail', 'bob_cut', 'braid'];
  const hairStyle = gender === 'M'
    ? (age === 'elder' && Math.random() < 0.4 ? 'bald_sides' : pick(maleHairStyles))
    : pick(femaleHairStyles);

  const eyeStyle = pick(['normal', 'sharp', 'gentle', 'squint', 'eyepatch']);
  let beard = 'none';
  if (gender === 'M') {
    if (age === 'elder') beard = pick(['long_beard', 'full_beard', 'mustache']);
    else if (age === 'mid') beard = pick(['full_beard', 'stubble', 'mustache', 'none']);
    else if (Math.random() < 0.15) beard = 'stubble';
  }

  return {
    gender,
    age,
    skin,
    hairStyle,
    hairColor,
    eyeStyle,
    beard,
    tunic,
    armorType: inferStarterArmor(stats),
    helmetType: 'none',
    weaponType: inferStarterWeapon(stats),
  };
}

function renderBackHair(a) {
  const c = a.hairColor;
  if (a.hairStyle === 'long_straight') {
    return `<path d="M38 42 Q32 76 37 94 L76 92 Q80 72 74 42 Z" fill="${c}" stroke="#2b1e14" stroke-width="3"/>`;
  }
  if (a.hairStyle === 'ponytail') {
    return `<path d="M36 44 Q18 52 22 76 Q32 72 38 60 Z" fill="${c}" stroke="#2b1e14" stroke-width="3"/>`;
  }
  if (a.hairStyle === 'braid') {
    return `<path d="M38 50 Q26 68 30 92 Q38 90 42 72 Z" fill="${c}" stroke="#2b1e14" stroke-width="3"/>`;
  }
  return '';
}

function renderArmorBody(a) {
  const w = a.gender === 'M' ? 1 : 0.88;
  const xL = Math.round(64 - 22 * w);
  const xR = Math.round(64 + 22 * w);
  const main = a.tunic.main;
  const trim = a.tunic.trim;

  if (a.armorType === 'plate') {
    return `
      <!-- Legs / Boots -->
      <rect x="48" y="96" width="12" height="22" rx="4" fill="#47413c" stroke="#2b1e14" stroke-width="3"/>
      <rect x="65" y="96" width="12" height="22" rx="4" fill="#3b3632" stroke="#2b1e14" stroke-width="3"/>
      <!-- Heavy Plate Torso -->
      <path d="M${xL} 68 Q64 62 ${xR} 68 L${xR - 2} 100 L${xL + 2} 100 Z" fill="#8b949c" stroke="#2b1e14" stroke-width="3"/>
      <path d="M${xL + 4} 72 L${xR - 4} 72 L${xR - 5} 92 L${xL + 5} 92 Z" fill="${main}" stroke="#2b1e14" stroke-width="2"/>
      <!-- Pauldrons -->
      <ellipse cx="${xL + 1}" cy="73" rx="9" ry="7" fill="#a2acb5" stroke="#2b1e14" stroke-width="2.5"/>
      <ellipse cx="${xR - 1}" cy="73" rx="9" ry="7" fill="#a2acb5" stroke="#2b1e14" stroke-width="2.5"/>
      <rect x="${xL + 2}" y="89" width="${xR - xL - 4}" height="6" fill="#4f3622" stroke="#2b1e14" stroke-width="2"/>
      <rect x="60" y="88" width="8" height="8" rx="1" fill="${trim}" stroke="#2b1e14" stroke-width="1.8"/>
    `;
  }
  if (a.armorType === 'robe') {
    return `
      <!-- Robe Skirt & Tunic -->
      <path d="M${xL + 2} 68 Q64 62 ${xR - 2} 68 L${xR + 4} 116 L${xL - 4} 116 Z" fill="${main}" stroke="#2b1e14" stroke-width="3"/>
      <path d="M60 68 L68 68 L71 116 L57 116 Z" fill="${trim}" opacity="0.88" stroke="#2b1e14" stroke-width="2"/>
      <path d="M${xL + 1} 70 Q64 80 ${xR - 1} 70" fill="none" stroke="${trim}" stroke-width="3"/>
    `;
  }
  // Leather / Adventurer Tunic
  return `
    <rect x="49" y="96" width="11" height="22" rx="4" fill="#4a3828" stroke="#2b1e14" stroke-width="3"/>
    <rect x="65" y="96" width="11" height="22" rx="4" fill="#3d2e20" stroke="#2b1e14" stroke-width="3"/>
    <path d="M${xL + 1} 68 Q64 62 ${xR - 1} 68 L${xR - 2} 100 L${xL + 2} 100 Z" fill="${main}" stroke="#2b1e14" stroke-width="3"/>
    <path d="M${xL + 4} 68 L64 84 L${xR - 4} 68" fill="none" stroke="${trim}" stroke-width="2.5"/>
    <rect x="${xL + 2}" y="90" width="${xR - xL - 4}" height="6" fill="#593c24" stroke="#2b1e14" stroke-width="2"/>
    <rect x="61" y="89" width="7" height="8" rx="1" fill="${trim}" stroke="#2b1e14" stroke-width="1.8"/>
  `;
}

function renderEyesAndFace(a) {
  let eyes = '';
  if (a.eyeStyle === 'sharp') {
    eyes = `
      <path d="M55 47 L63 49" stroke="#2b1e14" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M71 49 L79 47" stroke="#2b1e14" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="60" cy="52" r="2.4" fill="#2b1e14"/>
      <circle cx="74" cy="52" r="2.4" fill="#2b1e14"/>
    `;
  } else if (a.eyeStyle === 'gentle') {
    eyes = `
      <circle cx="60" cy="52" r="2.8" fill="#2b1e14"/>
      <circle cx="61" cy="51" r="1" fill="#fff"/>
      <circle cx="74" cy="52" r="2.8" fill="#2b1e14"/>
      <circle cx="75" cy="51" r="1" fill="#fff"/>
    `;
  } else if (a.eyeStyle === 'squint') {
    eyes = `
      <path d="M56 52 Q60 49 64 52" fill="none" stroke="#2b1e14" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M70 52 Q74 49 78 52" fill="none" stroke="#2b1e14" stroke-width="2.5" stroke-linecap="round"/>
    `;
  } else if (a.eyeStyle === 'eyepatch') {
    eyes = `
      <line x1="45" y1="43" x2="82" y2="54" stroke="#2b1e14" stroke-width="2.2"/>
      <rect x="55" y="48" width="9" height="8" rx="2" fill="#2b1e14"/>
      <circle cx="74" cy="52" r="2.6" fill="#2b1e14"/>
    `;
  } else {
    eyes = `
      <circle cx="60" cy="52" r="2.6" fill="#2b1e14"/>
      <circle cx="74" cy="52" r="2.6" fill="#2b1e14"/>
    `;
  }

  const wrinkles = a.age === 'elder'
    ? `<path d="M55 43 Q65 41 75 43" fill="none" stroke="${a.skin.shade}" stroke-width="1.6"/>`
    : '';

  let beard = '';
  const hc = a.hairColor;
  if (a.beard === 'long_beard') {
    beard = `<path d="M53 58 Q66 64 78 58 Q77 78 65 82 Q54 78 53 58 Z" fill="${hc}" stroke="#2b1e14" stroke-width="2.2"/>`;
  } else if (a.beard === 'full_beard') {
    beard = `<path d="M52 57 Q65 65 79 57 Q77 70 65 71 Q54 70 52 57 Z" fill="${hc}" stroke="#2b1e14" stroke-width="2"/>`;
  } else if (a.beard === 'mustache') {
    beard = `<path d="M57 59 Q66 56 75 59 Q71 62 66 60 Q61 62 57 59 Z" fill="${hc}" stroke="#2b1e14" stroke-width="1.8"/>`;
  } else if (a.beard === 'stubble') {
    beard = `<path d="M55 60 Q66 66 77 60" fill="none" stroke="${a.skin.shade}" stroke-width="3.2" stroke-linecap="round" opacity="0.7"/>`;
  }

  const mouth = beard === '' || a.beard === 'stubble'
    ? `<path d="M62 60 Q66 63 70 60" fill="none" stroke="#2b1e14" stroke-width="2" stroke-linecap="round"/>`
    : '';

  return `${wrinkles}${eyes}${mouth}${beard}`;
}

function renderFrontHair(a) {
  const c = a.hairColor;
  if (a.hairStyle === 'bald_sides') {
    return `
      <path d="M42 46 Q41 36 48 34 L48 48 Z" fill="${c}" stroke="#2b1e14" stroke-width="2.2"/>
      <path d="M84 44 Q85 36 78 35 L78 46 Z" fill="${c}" stroke="#2b1e14" stroke-width="2.2"/>
    `;
  }
  if (a.hairStyle === 'short_spiky') {
    return `<path d="M42 48 Q40 26 56 22 L62 17 L68 23 L78 21 Q87 30 84 46 Q76 35 66 37 Q56 34 42 48 Z" fill="${c}" stroke="#2b1e14" stroke-width="2.8"/>`;
  }
  if (a.hairStyle === 'swept_back') {
    return `<path d="M42 49 Q38 25 60 22 Q82 22 84 43 Q72 34 55 37 Q47 40 42 49 Z" fill="${c}" stroke="#2b1e14" stroke-width="2.8"/>`;
  }
  if (a.hairStyle === 'bob_cut') {
    return `<path d="M40 58 Q38 24 64 22 Q88 24 85 56 Q78 38 66 36 Q52 38 40 58 Z" fill="${c}" stroke="#2b1e14" stroke-width="2.8"/>`;
  }
  // Default / long / ponytail / messy bangs
  return `<path d="M42 50 Q40 24 64 22 Q87 24 84 48 Q75 37 68 40 L64 34 L56 41 Q49 38 42 50 Z" fill="${c}" stroke="#2b1e14" stroke-width="2.8"/>`;
}

function renderHelmet(a) {
  if (!a.helmetType || a.helmetType === 'none') return '';
  if (a.helmetType === 'plate') {
    return `
      <path d="M41 44 Q42 18 64 17 Q86 18 87 44 Q75 37 64 38 Q53 37 41 44 Z" fill="#9aa4ad" stroke="#2b1e14" stroke-width="2.8"/>
      <rect x="61" y="16" width="6" height="22" rx="2" fill="#d4a853" stroke="#2b1e14" stroke-width="1.8"/>
    `;
  }
  if (a.helmetType === 'leather') {
    return `
      <path d="M39 48 Q40 19 64 18 Q88 19 88 46 Q74 34 64 35 Q52 34 39 48 Z" fill="#5e462e" stroke="#2b1e14" stroke-width="2.8"/>
      <path d="M40 42 Q64 34 87 42" fill="none" stroke="#c7a454" stroke-width="2.2"/>
    `;
  }
  if (a.helmetType === 'robe') {
    return `
      <path d="M34 38 Q64 28 94 38 Q78 44 64 43 Q50 44 34 38 Z" fill="#4f3d66" stroke="#2b1e14" stroke-width="2.6"/>
      <path d="M47 35 L64 8 L81 35 Z" fill="#5e4978" stroke="#2b1e14" stroke-width="2.6"/>
      <path d="M47 33 Q64 37 81 33" fill="none" stroke="#e6b85c" stroke-width="2.5"/>
    `;
  }
  return '';
}

function renderWeapon(a, pose = 'idle') {
  // Pose transforms for weapon layer: idle | guard | charge | attack
  if (a.weaponType === 'polearm') {
    const tf = pose === 'charge'
      ? 'translate(-12, -8) rotate(-38 88 68)'
      : pose === 'attack'
        ? 'translate(16, 4) rotate(52 88 68)'
        : pose === 'guard'
          ? 'translate(-6, 6) rotate(-18 88 68)'
          : '';
    return `
      <g ${tf ? `transform="${tf}"` : ''}>
        <line x1="92" y1="22" x2="86" y2="114" stroke="#6b4423" stroke-width="4" stroke-linecap="round"/>
        <polygon points="92,10 99,28 85,28" fill="#cbd5dc" stroke="#2b1e14" stroke-width="2.4"/>
        <rect x="86" y="27" width="12" height="4" rx="1" fill="#d4a853" stroke="#2b1e14" stroke-width="1.6"/>
      </g>
    `;
  }
  if (a.weaponType === 'greatsword') {
    // Charge: sword pulled high & back behind shoulder (新月斬集氣!); Attack: wide downward cleave; Guard: braced forward
    const tf = pose === 'charge'
      ? 'translate(42, 42) rotate(-66)'
      : pose === 'attack'
        ? 'translate(102, 74) rotate(72)'
        : pose === 'guard'
          ? 'translate(82, 54) rotate(-18)'
          : 'translate(86, 48) rotate(12)';
    const glow = pose === 'charge'
      ? `<rect x="0" y="-21" width="13" height="48" rx="4" fill="rgba(255,214,102,0.55)"/>`
      : '';
    return `
      <g transform="${tf}">
        ${glow}
        <rect x="2" y="-18" width="9" height="44" rx="2" fill="#c7d1d9" stroke="#2b1e14" stroke-width="2.5"/>
        <rect x="-4" y="25" width="21" height="6" rx="2" fill="#c99e46" stroke="#2b1e14" stroke-width="2"/>
        <rect x="4" y="31" width="5" height="12" fill="#593c24" stroke="#2b1e14" stroke-width="2"/>
      </g>
    `;
  }
  if (a.weaponType === 'shield_sword') {
    const tf = pose === 'guard'
      ? 'translate(5, -6) scale(1.12)'
      : pose === 'charge'
        ? 'translate(-10, -4) rotate(-20 94 80)'
        : pose === 'attack'
          ? 'translate(14, 2) rotate(18 94 80)'
          : '';
    return `
      <g ${tf ? `transform="${tf}"` : ''}>
        <path d="M84 68 L104 68 L104 88 Q94 100 84 88 Z" fill="#7c8791" stroke="#2b1e14" stroke-width="2.6"/>
        <path d="M94 72 L94 92 M87 80 L101 80" stroke="#d4a853" stroke-width="2.4"/>
      </g>
    `;
  }
  if (a.weaponType === 'dagger') {
    const tf = pose === 'charge'
      ? 'translate(56, 62) rotate(-55)'
      : pose === 'attack'
        ? 'translate(102, 74) rotate(78)'
        : pose === 'guard'
          ? 'translate(82, 66) rotate(-14)'
          : 'translate(84, 72) rotate(28)';
    return `
      <g transform="${tf}">
        <polygon points="4,-14 10,8 0,8" fill="#cbd5dc" stroke="#2b1e14" stroke-width="2.2"/>
        <rect x="2" y="8" width="6" height="10" fill="#4f3622" stroke="#2b1e14" stroke-width="2"/>
      </g>
    `;
  }
  if (a.weaponType === 'bow') {
    if (pose === 'charge') {
      return `
        <g transform="translate(6, -4)">
          <path d="M86 50 Q108 76 86 102" fill="none" stroke="#7d522d" stroke-width="4" stroke-linecap="round"/>
          <path d="M86 50 L74 76 L86 102" fill="none" stroke="#ffe58f" stroke-width="2"/>
          <line x1="74" y1="76" x2="112" y2="76" stroke="#ffd666" stroke-width="3" stroke-linecap="round"/>
          <polygon points="116,76 107,71 107,81" fill="#fffbe6"/>
        </g>
      `;
    }
    const tf = pose === 'attack' ? 'translate(8, -3) rotate(10 92 76)' : pose === 'guard' ? 'translate(-4, 4)' : '';
    return `
      <g ${tf ? `transform="${tf}"` : ''}>
        <path d="M86 50 Q106 76 86 102" fill="none" stroke="#7d522d" stroke-width="4" stroke-linecap="round"/>
        <line x1="86" y1="50" x2="86" y2="102" stroke="#e5dcc5" stroke-width="1.5"/>
      </g>
    `;
  }
  if (a.weaponType === 'staff') {
    const tf = pose === 'charge'
      ? 'translate(-4, -18) rotate(-22 90 74)'
      : pose === 'attack'
        ? 'translate(10, -4) rotate(28 90 74)'
        : pose === 'guard'
          ? 'translate(-6, 4) rotate(-8 90 74)'
          : '';
    const orbR = pose === 'charge' ? 11 : 8;
    const orbGlow = pose === 'charge'
      ? `<circle cx="92" cy="34" r="16" fill="rgba(179,127,235,0.45)"/>`
      : '';
    return `
      <g ${tf ? `transform="${tf}"` : ''}>
        ${orbGlow}
        <line x1="92" y1="36" x2="88" y2="112" stroke="#6b4423" stroke-width="4.5" stroke-linecap="round"/>
        <circle cx="92" cy="34" r="${orbR}" fill="${pose === 'charge' ? '#d3adf7' : '#6bc4ff'}" stroke="#2b1e14" stroke-width="2.4"/>
        <circle cx="94" cy="32" r="2.8" fill="#ffffff"/>
      </g>
    `;
  }
  // mace / holy scepter
  const tf = pose === 'charge' ? 'translate(-6, -12) rotate(-32 90 78)' : pose === 'attack' ? 'translate(10, 2) rotate(36 90 78)' : '';
  return `
    <g ${tf ? `transform="${tf}"` : ''}>
      <line x1="91" y1="50" x2="88" y2="106" stroke="#6b4423" stroke-width="4" stroke-linecap="round"/>
      <circle cx="91" cy="48" r="8" fill="#e6b85c" stroke="#2b1e14" stroke-width="2.4"/>
    </g>
  `;
}

export function renderPaperDollDataUrl(appearance, pose = 'idle') {
  const a = appearance;
  const bodyShift = pose === 'guard' ? 'transform="translate(0, 3)"' : (pose === 'charge' ? 'transform="translate(-3, 2)"' : '');
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
      <!-- Ground Shadow -->
      <ellipse cx="64" cy="117" rx="24" ry="6" fill="rgba(0,0,0,0.22)"/>
      <g ${bodyShift}>
        <!-- Layer 1: Back Hair -->
        ${renderBackHair(a)}
        <!-- Layer 2-3: Body & Armor -->
        ${renderArmorBody(a)}
        <!-- Neck -->
        <rect x="58" y="60" width="12" height="10" fill="${a.skin.shade}"/>
        <!-- Layer 4: Head & Face -->
        <circle cx="64" cy="48" r="21" fill="${a.skin.base}" stroke="#2b1e14" stroke-width="3"/>
        ${renderEyesAndFace(a)}
        <!-- Layer 5: Front Hair -->
        ${renderFrontHair(a)}
        <!-- Layer 6: Helmet -->
        ${renderHelmet(a)}
      </g>
      <!-- Layer 7: Held Weapon (Pose-Aware) -->
      ${renderWeapon(a, pose)}
    </svg>
  `.trim();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function renderPaperDollPoses(appearance) {
  return {
    idle: renderPaperDollDataUrl(appearance, 'idle'),
    guard: renderPaperDollDataUrl(appearance, 'guard'),
    charge: renderPaperDollDataUrl(appearance, 'charge'),
    attack: renderPaperDollDataUrl(appearance, 'attack'),
  };
}

let _cachedCloakUrl = null;
/** Pre-battle hooded travel cloak silhouette for anonymous ghost squads (hides weapon/armor until battle starts). */
export function renderCloakedSilhouetteDataUrl() {
  if (_cachedCloakUrl) return _cachedCloakUrl;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
      <ellipse cx="64" cy="116" rx="28" ry="8" fill="rgba(0,0,0,0.34)"/>
      <!-- Flowing dark travel cloak covering full body & weapons -->
      <path d="M40 50 Q28 84 32 114 L96 114 Q100 84 88 50 Q76 42 64 42 Q52 42 40 50 Z"
            fill="#2c3038" stroke="#14161a" stroke-width="3" stroke-linejoin="round"/>
      <!-- Cloak folds & mantle -->
      <path d="M46 54 Q42 84 44 113 M82 54 Q86 84 84 113"
            fill="none" stroke="#1e2128" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M36 56 Q64 72 92 56 Q86 44 64 42 Q42 44 36 56 Z"
            fill="#393f4a" stroke="#14161a" stroke-width="2.6"/>
      <!-- Clasp pin -->
      <circle cx="64" cy="59" r="3.2" fill="#c8a86b" stroke="#2b1e14" stroke-width="1.5"/>
      <!-- Deep shadow hood -->
      <path d="M42 46 Q40 16 64 14 Q88 16 86 46 Q76 54 64 54 Q52 54 42 46 Z"
            fill="#2f343e" stroke="#14161a" stroke-width="3"/>
      <!-- Hood inner void -->
      <ellipse cx="64" cy="37" rx="14" ry="13" fill="#111318"/>
      <!-- Mysterious glowing eyes -->
      <ellipse cx="59" cy="36" rx="2.6" ry="1.8" fill="#ffd666"/>
      <ellipse cx="69" cy="36" rx="2.6" ry="1.8" fill="#ffd666"/>
    </svg>
  `.trim();
  _cachedCloakUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return _cachedCloakUrl;
}
