/**
 * Crisp cel-shaded anime bust portrait SVG data URLs for secondary roster slots (7-12).
 * Each portrait is rendered as a transparent image source that passes through the exact same
 * HTMLImageElement -> 16-Bit Pixelizer & Median-Cut Quantizer pipeline as uploaded PNGs.
 */

function toSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

interface AnimeBustSpec {
  hairShadow: string;
  hairMid: string;
  hairHi: string;
  skinShadow: string;
  skinBase: string;
  skinHi: string;
  eyeColor: string;
  outfitShadow: string;
  outfitBase: string;
  outfitAccent: string;
  backPropSvg?: string;
  hairBackSvg: string;
  outfitSvg: string;
  faceExtraSvg?: string;
  hairFrontSvg: string;
}

function buildAnimePortraitUrl(spec: AnimeBustSpec): string {
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 300" width="240" height="300">
  <defs>
    <linearGradient id="skinG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${spec.skinHi}"/>
      <stop offset="55%" stop-color="${spec.skinBase}"/>
      <stop offset="100%" stop-color="${spec.skinShadow}"/>
    </linearGradient>
    <linearGradient id="hairG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${spec.hairHi}"/>
      <stop offset="45%" stop-color="${spec.hairMid}"/>
      <stop offset="100%" stop-color="${spec.hairShadow}"/>
    </linearGradient>
    <linearGradient id="coatG" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${spec.outfitBase}"/>
      <stop offset="100%" stop-color="${spec.outfitShadow}"/>
    </linearGradient>
  </defs>
  ${spec.backPropSvg ?? ""}
  ${spec.hairBackSvg}
  <!-- Torso & Shoulders -->
  <path d="M22 300 C28 232 54 202 92 192 L148 192 C186 202 212 232 218 300 Z" fill="url(#coatG)" stroke="#11131C" stroke-width="5" stroke-linejoin="round"/>
  ${spec.outfitSvg}
  <!-- Neck -->
  <path d="M101 168 L139 168 L143 206 C132 215 108 215 97 206 Z" fill="${spec.skinBase}" stroke="#11131C" stroke-width="4"/>
  <path d="M103 170 Q120 189 137 170 L139 183 Q120 198 101 183 Z" fill="${spec.skinShadow}"/>
  <!-- Ears -->
  <ellipse cx="73" cy="126" rx="10" ry="15" fill="${spec.skinBase}" stroke="#11131C" stroke-width="4"/>
  <ellipse cx="167" cy="126" rx="10" ry="15" fill="${spec.skinBase}" stroke="#11131C" stroke-width="4"/>
  <!-- Sculpted Anime Face -->
  <path d="M74 86 C74 52 166 52 166 86 C166 122 162 146 144 166 C133 178 126 183 120 183 C114 183 107 178 96 166 C78 146 74 122 74 86 Z" fill="url(#skinG)" stroke="#11131C" stroke-width="4.5" stroke-linejoin="round"/>
  <!-- Cheek shading -->
  <path d="M78 118 Q84 150 100 165 L92 158 Q77 140 77 116 Z" fill="${spec.skinShadow}" opacity="0.55"/>
  <path d="M162 118 Q156 150 140 165 L148 158 Q163 140 163 116 Z" fill="${spec.skinShadow}" opacity="0.55"/>
  <!-- Expressive Anime Eyes -->
  <g>
    <path d="M84 115 Q96 108 109 114 L106 124 Q96 127 86 123 Z" fill="#F8FAFC"/>
    <ellipse cx="98" cy="118" rx="6.5" ry="6.8" fill="${spec.eyeColor}"/>
    <circle cx="98" cy="118" r="3" fill="#10121A"/>
    <circle cx="95" cy="115" r="2.2" fill="#FFFFFF"/>
    <path d="M82 114 Q96 105 111 113" fill="none" stroke="#10121A" stroke-width="4.5" stroke-linecap="round"/>

    <path d="M156 115 Q144 108 131 114 L134 124 Q144 127 154 123 Z" fill="#F8FAFC"/>
    <ellipse cx="142" cy="118" rx="6.5" ry="6.8" fill="${spec.eyeColor}"/>
    <circle cx="142" cy="118" r="3" fill="#10121A"/>
    <circle cx="139" cy="115" r="2.2" fill="#FFFFFF"/>
    <path d="M158 114 Q144 105 129 113" fill="none" stroke="#10121A" stroke-width="4.5" stroke-linecap="round"/>
  </g>
  <!-- Eyebrows, Nose, Mouth -->
  <path d="M83 102 Q96 97 110 104" fill="none" stroke="${spec.hairShadow}" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M157 102 Q144 97 130 104" fill="none" stroke="${spec.hairShadow}" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M120 128 L118 140 L123 142" fill="none" stroke="${spec.skinShadow}" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M107 157 Q120 163 134 155" fill="none" stroke="#2D1B1E" stroke-width="3.2" stroke-linecap="round"/>
  ${spec.faceExtraSvg ?? ""}
  ${spec.hairFrontSvg}
</svg>`;
  return toSvgDataUrl(svg);
}

export const SVG_PORTRAIT_URLS: Record<string, string> = {
  toji: buildAnimePortraitUrl({
    hairShadow: "#10131B",
    hairMid: "#222836",
    hairHi: "#4A5670",
    skinShadow: "#B8856B",
    skinBase: "#E3B69B",
    skinHi: "#F8D5BE",
    eyeColor: "#488C72",
    outfitShadow: "#141720",
    outfitBase: "#252B3B",
    outfitAccent: "#64728C",
    backPropSvg: `<path d="M174 28 L194 34 L160 220 L142 214 Z" fill="#DCE3F0" stroke="#10121A" stroke-width="4"/><rect x="172" y="18" width="24" height="14" rx="3" fill="#D9A33A" stroke="#10121A" stroke-width="3"/>`,
    hairBackSvg: `<path d="M62 116 C56 54 90 36 120 36 C150 36 184 54 178 116 C182 146 170 164 162 166 L78 166 C70 164 58 146 62 116 Z" fill="#181D29" stroke="#10121A" stroke-width="4"/>`,
    outfitSvg: `<path d="M88 192 Q120 224 152 192 L156 218 Q120 242 84 218 Z" fill="#171A24"/><path d="M72 224 L98 296 M168 224 L142 296" stroke="#3D465E" stroke-width="4" opacity="0.6"/>`,
    faceExtraSvg: `<path d="M132 152 L144 161" stroke="#8C4842" stroke-width="3" stroke-linecap="round"/>`,
    hairFrontSvg: `<path d="M66 96 C66 44 102 32 124 34 C156 36 178 58 174 98 L166 112 L156 84 L142 108 L130 78 L112 106 L98 80 L84 108 L72 88 Z" fill="url(#hairG)" stroke="#10121A" stroke-width="4" stroke-linejoin="round"/>`,
  }),
  killua: buildAnimePortraitUrl({
    hairShadow: "#8F9FBD",
    hairMid: "#D5E0F5",
    hairHi: "#FFFFFF",
    skinShadow: "#C9A08C",
    skinBase: "#F4D5C4",
    skinHi: "#FFEEE3",
    eyeColor: "#38B6FF",
    outfitShadow: "#1A2B5E",
    outfitBase: "#2D4FA3",
    outfitAccent: "#F2F6FC",
    backPropSvg: `<path d="M32 104 L52 116 L40 132 L64 146" fill="none" stroke="#5CE6FF" stroke-width="5" stroke-linecap="round"/><path d="M208 92 L188 110 L202 124 L178 142" fill="none" stroke="#5CE6FF" stroke-width="5" stroke-linecap="round"/>`,
    hairBackSvg: `<path d="M52 112 L42 74 L68 58 L84 28 L120 42 L156 26 L172 58 L198 72 L186 112 Z" fill="#B5C4E0" stroke="#10121A" stroke-width="4" stroke-linejoin="round"/>`,
    outfitSvg: `<path d="M40 300 C46 244 68 214 96 204 L144 204 C172 214 194 244 200 300 Z" fill="#EDF3FC" stroke="#10121A" stroke-width="4"/><path d="M92 184 L148 184 L144 218 L96 218 Z" fill="#1D2F66" stroke="#10121A" stroke-width="4"/>`,
    hairFrontSvg: `<path d="M54 96 L46 66 L74 52 L92 26 L118 46 L144 24 L164 52 L192 66 L184 98 L164 82 L152 112 L134 80 L118 114 L100 82 L84 112 L72 84 Z" fill="url(#hairG)" stroke="#10121A" stroke-width="4" stroke-linejoin="round"/>`,
  }),
  sukuna: buildAnimePortraitUrl({
    hairShadow: "#8A283E",
    hairMid: "#DB5872",
    hairHi: "#FFA6B8",
    skinShadow: "#C28F7A",
    skinBase: "#ECC0AA",
    skinHi: "#FDE0CE",
    eyeColor: "#FF3B47",
    outfitShadow: "#1A1319",
    outfitBase: "#EAE2D8",
    outfitAccent: "#C22738",
    backPropSvg: `<path d="M36 220 Q20 156 48 110 Q60 152 74 170 Z" fill="#E83B48" opacity="0.85"/><path d="M204 220 Q220 156 192 110 Q180 152 166 170 Z" fill="#E83B48" opacity="0.85"/>`,
    hairBackSvg: `<path d="M64 110 C60 52 94 30 120 26 C146 30 180 52 176 110 Z" fill="#9E3148" stroke="#10121A" stroke-width="4"/>`,
    outfitSvg: `<path d="M80 194 L152 296 L176 296 L154 194 Z" fill="#1D151B" stroke="#10121A" stroke-width="3"/><path d="M160 194 L88 296 L64 296 L86 194 Z" fill="#C22738" stroke="#10121A" stroke-width="3"/>`,
    faceExtraSvg: `<path d="M88 134 L106 134 M134 134 L152 134" stroke="#10121A" stroke-width="3.5" stroke-linecap="round"/><path d="M92 134 L102 134 M138 134 L148 134" stroke="#FF3B47" stroke-width="2"/><path d="M108 76 Q120 92 132 76" fill="none" stroke="#10121A" stroke-width="4"/><path d="M104 156 Q122 166 140 151" fill="none" stroke="#10121A" stroke-width="3.5" stroke-linecap="round"/>`,
    hairFrontSvg: `<path d="M66 96 L58 64 L82 44 L104 24 L120 40 L138 24 L158 44 L182 64 L174 96 L156 76 L140 94 L120 74 L100 94 L84 76 Z" fill="url(#hairG)" stroke="#10121A" stroke-width="4" stroke-linejoin="round"/>`,
  }),
  yuta: buildAnimePortraitUrl({
    hairShadow: "#121726",
    hairMid: "#242F4D",
    hairHi: "#4E6291",
    skinShadow: "#C49C8A",
    skinBase: "#F0CDBB",
    skinHi: "#FFE9DC",
    eyeColor: "#486CA8",
    outfitShadow: "#96A2B5",
    outfitBase: "#EDF2FA",
    outfitAccent: "#1F263B",
    backPropSvg: `<path d="M174 40 L188 46 L144 218 L132 214 Z" fill="#E6EEF8" stroke="#10121A" stroke-width="4"/><rect x="168" y="34" width="24" height="8" rx="2" fill="#D9A844" stroke="#10121A" stroke-width="3"/>`,
    hairBackSvg: `<path d="M64 126 C58 54 90 36 120 36 C150 36 182 54 176 126 Z" fill="#182036" stroke="#10121A" stroke-width="4"/>`,
    outfitSvg: `<path d="M96 190 L144 190 L140 226 L100 226 Z" fill="#1E2538" stroke="#10121A" stroke-width="4"/><line x1="120" y1="226" x2="120" y2="300" stroke="#9EA9BC" stroke-width="5"/>`,
    hairFrontSvg: `<path d="M66 106 C64 50 96 34 120 36 C148 34 178 52 174 106 L160 88 L148 114 L134 86 L120 110 L102 82 L88 114 L76 88 Z" fill="url(#hairG)" stroke="#10121A" stroke-width="4" stroke-linejoin="round"/>`,
  }),
  denji: buildAnimePortraitUrl({
    hairShadow: "#A67322",
    hairMid: "#E8B642",
    hairHi: "#FFF199",
    skinShadow: "#C4957C",
    skinBase: "#ECC2A8",
    skinHi: "#FFE0CA",
    eyeColor: "#D49235",
    outfitShadow: "#98A2B3",
    outfitBase: "#F4F7FC",
    outfitAccent: "#202430",
    backPropSvg: `<path d="M36 144 L66 156 L42 172" fill="none" stroke="#FF9638" stroke-width="5" stroke-linecap="round"/><path d="M204 140 L174 156 L198 172" fill="none" stroke="#FF9638" stroke-width="5" stroke-linecap="round"/>`,
    hairBackSvg: `<path d="M56 116 L46 72 L76 48 L108 26 L136 28 L168 48 L194 74 L184 116 Z" fill="#BF882B" stroke="#10121A" stroke-width="4" stroke-linejoin="round"/>`,
    outfitSvg: `<path d="M110 198 L130 198 L126 300 L114 300 Z" fill="#1D212E" stroke="#10121A" stroke-width="3"/><circle cx="136" cy="248" r="11" fill="none" stroke="#E8A632" stroke-width="5"/>`,
    faceExtraSvg: `<path d="M104 155 Q120 165 138 153" fill="none" stroke="#10121A" stroke-width="3.5" stroke-linecap="round"/>`,
    hairFrontSvg: `<path d="M58 100 L52 68 L80 48 L104 28 L122 48 L142 26 L166 50 L188 70 L180 102 L160 84 L148 112 L130 82 L114 114 L96 84 L80 112 L68 86 Z" fill="url(#hairG)" stroke="#10121A" stroke-width="4" stroke-linejoin="round"/>`,
  }),
  guts: buildAnimePortraitUrl({
    hairShadow: "#101218",
    hairMid: "#232733",
    hairHi: "#E2E8F2",
    skinShadow: "#A87960",
    skinBase: "#D9A78B",
    skinHi: "#F2C7AE",
    eyeColor: "#C43B3B",
    outfitShadow: "#1A1E29",
    outfitBase: "#3A4257",
    outfitAccent: "#8F2028",
    backPropSvg: `<path d="M168 18 L206 30 L152 248 L122 240 Z" fill="#5D677D" stroke="#10121A" stroke-width="5"/><path d="M180 24 L194 28 L144 242 L134 238 Z" fill="#B5C0D4"/>`,
    hairBackSvg: `<path d="M62 114 L56 64 L84 40 L120 28 L156 40 L184 64 L178 114 Z" fill="#171A24" stroke="#10121A" stroke-width="4"/>`,
    outfitSvg: `<path d="M26 244 L76 206 L84 250 L24 274 Z" fill="#4E5870" stroke="#10121A" stroke-width="4"/><path d="M214 244 L164 206 L156 250 L216 274 Z" fill="#4E5870" stroke="#10121A" stroke-width="4"/><path d="M80 198 Q120 228 160 198 L166 234 Q120 260 74 234 Z" fill="#8F2028" stroke="#10121A" stroke-width="4"/>`,
    faceExtraSvg: `<path d="M104 134 L136 134" stroke="#8C4842" stroke-width="3.5" stroke-linecap="round"/>`,
    hairFrontSvg: `<path d="M64 96 L58 60 L82 40 L98 22 L114 44 L130 20 L150 42 L176 58 L174 96 L154 78 L138 102 L120 76 L104 102 L86 78 Z" fill="url(#hairG)" stroke="#10121A" stroke-width="4" stroke-linejoin="round"/><path d="M98 24 L108 56 L96 76 L92 48 Z" fill="#E8EEF8"/>`,
  }),
};
