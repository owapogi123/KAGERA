import { CARD_GLOWS, type CardGlowId } from "../engine/cardGlows";
import {
  COLOR_HUNT_MORPHS,
  type ColorHuntMorphDef,
  type MorphColorStyle,
  type MorphRarity,
} from "./morphColors";

export type FrameId =
  | "common_silver"
  | "retro_rpg"
  | "pixel_shrine"
  | "arcade_cabinet"
  | "glitch_crt"
  | "cls_sterling_filigree"
  | "cls_aged_bronze_rivet"
  | "cls_ivory_porcelain"
  | "cls_slate_stone"
  | "cls_crimson_lacquer"
  | "cls_cobalt_enamel"
  | "sig_toji"
  | "sig_yuta"
  | "col_twilight_pagoda"
  | "col_twilight_urushi"
  | "col_nocturne_sapphire"
  | "col_nocturne_bloodmoon"
  | "col_seraph_amethyst"
  | "col_seraph_valkyrie"
  | "col_seraph_twinwing"
  | "col_baroque_monarch"
  | "lim_midnight_clockwork_rose"
  | "lim_crimson_cathedral_shatter"
  | "lim_eclipse_duality_sovereign"
  | "lim_prism_horizon_rift"
  | "lim_void_canvas_vortex"
  | "lim_kitsune_iridescent_shrine"
  | "lim_arcane_jinx"
  | "exp_celestial_weaver"
  | "exp_golden_eclipse_eye"
  | "exp_nightmoth_pyre"
  | "exp_raven_sakura"
  | "exp_void_cathedral_1of1"
  | "exp_monarch_nebula_1of1"
  | "exp_eclipse_katana_1of1"
  | "exp_hannya_ravens_1of1"
  | "myth_bloodmoon_wisteria"
  | "myth_qilin_gilded_mist"
  | "myth_qilin_obsidian_gold"
  | "myth_qilin_azure_spirit"
  | "myth_obsidian_lotus"
  | "myth_opera_dragon"
  | "myth_sumie_brush"
  | "myth_yinyang_siren"
  | "myth_abyssal_drift"
  | "myth_crimson_covenant"
  | "myth_gilded_mahakala"
  | "myth_kitsune_ghostfire"
  | "myth_astral_chronosphere"
  | "myth_nocturne_starwhale"
  | "myth_scarlet_citadel"
  | "myth_crimson_spiderlily"
  | "myth_baroque_starlight"
  | "myth_sovereign_ribbon"
  | "myth_iridescent_leviathan"
  | "myth_jade_goldleaf_dragon"
  | "leg_magenta_hellfire"
  | "leg_void_briar"
  | "leg_sakura_plume"
  | "leg_jade_phoenix"
  | "leg_gilded_fenrir"
  | "leg_ink_lotus"
  | "leg_indigo_pavilion"
  | "leg_frostfire_ring"
  | "leg_prism_glitch"
  | "leg_valkyrie_laurel"
  | "leg_opal_tide"
  | "leg_amethyst_lotus"
  | "leg_lilac_crescent"
  | "leg_seraph_tiara"
  | "leg_frost_seraph"
  | "leg_diamond_sovereign"
  | "leg_glacial_mandala"
  | "leg_lumina_butterflies";

export type MorphId = string;

export type AuraId =
  | "none"
  | "holographic_glint"
  | "rising_embers"
  | "sakura_drift"
  | "crackling_lightning"
  | CardGlowId;

export interface FrameOption {
  id: FrameId;
  name: string;
  tagline: string;
  overlayUrl?: string;
  isSignature?: boolean;
  signatureCharacterId?: string;
  /** Hard global supply cap across the entire database (e.g. 1 = true 1-of-1 Sovereign Limited Edition) */
  maxGlobalSupply?: number;
  /** Permanently excluded from shops & relics; strictly exclusive to early Tester role holders */
  isTesterExclusive?: boolean;
}

export interface MorphPalette {
  id: MorphId;
  name: string;
  rarity: MorphRarity;
  style: MorphColorStyle;
  category: string;
  stops: readonly [string, ...string[]];
  outline: string;
  shadow: string;
  mid: string;
  highlight: string;
  accent: string;
  edgeTint: string;
}

export interface AuraOption {
  id: AuraId;
  name: string;
  tagline: string;
}

export const FRAMES: FrameOption[] = [
  {
    id: "common_silver",
    name: "Clean Borderless Print",
    tagline: "Edge-to-edge full-art with ultra-fine hairline rim",
  },
  {
    id: "retro_rpg",
    name: "Classic · Brushed 24k Brass",
    tagline: "Sculpted 3D satin antique brass bevel with stepped Art-Deco corner plaques & fine 2D inlay",
    overlayUrl: "/frames/retro_rpg.png",
  },
  {
    id: "arcade_cabinet",
    name: "Classic · Corner Bracket Slab",
    tagline: "Forged 3D gunmetal steel collector slab with bolted corner L-clamps & recessed rivets",
    overlayUrl: "/frames/arcade_cabinet.png",
  },
  {
    id: "glitch_crt",
    name: "Classic · Matte Obsidian Bevel",
    tagline: "Faceted 3D matte obsidian molding with razor-crisp silver hairline miter & corner studs",
    overlayUrl: "/frames/glitch_crt.png",
  },
  {
    id: "pixel_shrine",
    name: "Classic · Carved Hinoki Cedar",
    tagline: "Hand-planed 3D Japanese hinoki wood rail with 2D gold kumiko lattice corners & bronze pins",
    overlayUrl: "/frames/pixel_shrine.png",
  },
  {
    id: "cls_sterling_filigree",
    name: "Classic · Sterling Silver Foil",
    tagline: "Brushed 3D sterling silver architectural molding with curved scroll corners & silver micro-beads",
    overlayUrl: "/frames/cls_sterling_filigree.png",
  },
  {
    id: "cls_aged_bronze_rivet",
    name: "Classic · Patina Cast Bronze",
    tagline: "Hammered 3D antique museum bronze rail with verdigris groove patina & domed corner rivets",
    overlayUrl: "/frames/cls_aged_bronze_rivet.png",
  },
  {
    id: "cls_ivory_porcelain",
    name: "Classic · Imperial Ivory Ceramic",
    tagline: "Glazed 3D ivory porcelain collector molding with scalloped 24k gold-leaf corner trim",
    overlayUrl: "/frames/cls_ivory_porcelain.png",
  },
  {
    id: "cls_slate_stone",
    name: "Classic · Chiseled Basalt Stone",
    tagline: "Tactile 3D dark carved basalt stone rail with geometric pewter chevron corner inlays",
    overlayUrl: "/frames/cls_slate_stone.png",
  },
  {
    id: "cls_crimson_lacquer",
    name: "Classic · Vermilion Urushi Trim",
    tagline: "Glossy 3D vermilion Japanese lacquer frame crowned with brushed 24k gold kazari corner brackets",
    overlayUrl: "/frames/cls_crimson_lacquer.png",
  },
  {
    id: "cls_cobalt_enamel",
    name: "Classic · Midnight Enamel Plate",
    tagline: "Deep 3D royal navy cloisonné enamel molding bordered in bright silver ridges & diamond studs",
    overlayUrl: "/frames/cls_cobalt_enamel.png",
  },
  // Bespoke 2D/3D Signature Frames (Toji Mythic + Yuta Legendary)
  {
    id: "sig_toji",
    name: "Toji · Cybersigil & Spear",
    tagline: "Liquid chrome cybersigilism & Inverted Spear of Heaven sculpture",
    overlayUrl: "/frames/sig_toji.png",
    isSignature: true,
    signatureCharacterId: "toji",
  },
  {
    id: "sig_yuta",
    name: "Yuta · Living Sumi-e Katana",
    tagline: "Hand-inked living brush vortex, katana guard & cursed gold veins",
    overlayUrl: "/frames/sig_yuta.png",
    isSignature: true,
    signatureCharacterId: "yuta",
  },
  // 18 Bespoke 2D/3D Legendary Collection Frames
  {
    id: "leg_magenta_hellfire",
    name: "Legendary · Magenta Hellfire Baroque",
    tagline: "Carved obsidian gothic molding engulfed in roaring magenta-fuchsia hellfire flames",
    overlayUrl: "/frames/leg_magenta_hellfire.png",
  },
  {
    id: "leg_void_briar",
    name: "Legendary · Void-Plasma Briar",
    tagline: "Twisted obsidian thorns coiled with incandescent violet plasma tendrils & embers",
    overlayUrl: "/frames/leg_void_briar.png",
  },
  {
    id: "leg_sakura_plume",
    name: "Legendary · Coral Sakura & Pearl Plume",
    tagline: "Coral lotus & sakura blossoms, plush rose feathers, turquoise hairpins & pearl chains",
    overlayUrl: "/frames/leg_sakura_plume.png",
  },
  {
    id: "leg_jade_phoenix",
    name: "Legendary · Jade Phoenix Crest",
    tagline: "Sculpted golden-ivory phoenix plumes sweeping over emerald jade & starlight",
    overlayUrl: "/frames/leg_jade_phoenix.png",
  },
  {
    id: "leg_gilded_fenrir",
    name: "Legendary · Gilded Shadow Wolf",
    tagline: "Ink-black shadow wolf spirit framed in burnished gold flames & silver mist",
    overlayUrl: "/frames/leg_gilded_fenrir.png",
  },
  {
    id: "leg_ink_lotus",
    name: "Legendary · Sumi-e Ink Lotus",
    tagline: "Hand-brushed black sumi-e ink splashes, misty mountain peaks & blush lotus blooms",
    overlayUrl: "/frames/leg_ink_lotus.png",
  },
  {
    id: "leg_indigo_pavilion",
    name: "Legendary · Moonlit Indigo Pavilion",
    tagline: "Celestial indigo pagoda, radiant golden sun & flowing moonlit silk ribbons",
    overlayUrl: "/frames/leg_indigo_pavilion.png",
  },
  {
    id: "leg_frostfire_ring",
    name: "Legendary · Frostfire Elemental Vortex",
    tagline: "Twisted obsidian-violet ring erupting with scarlet fire plumes & cosmic cyan frost",
    overlayUrl: "/frames/leg_frostfire_ring.png",
  },
  {
    id: "leg_prism_glitch",
    name: "Legendary · Neon Prism Glitch",
    tagline: "Electric magenta-white holographic glitch ring shattered with RGB scanline prisms",
    overlayUrl: "/frames/leg_prism_glitch.png",
  },
  {
    id: "leg_valkyrie_laurel",
    name: "Legendary · Rose-Gold Crystal Laurel",
    tagline: "3D sculpted rose-gold & prismatic crystal wing-blades crowning a celestial bezel",
    overlayUrl: "/frames/leg_valkyrie_laurel.png",
  },
  {
    id: "leg_opal_tide",
    name: "Legendary · Iridescent Opal & Pearl Tide",
    tagline: "Shimmering opalescent ocean ribbons, golden moon-pearl crest, jade tassel & opal brooch",
    overlayUrl: "/frames/leg_opal_tide.png",
  },
  {
    id: "leg_amethyst_lotus",
    name: "Legendary · Amethyst Starlight Lotus",
    tagline: "Crystalline royal-amethyst lotus crown, golden starburst & draped pearl-gem chains",
    overlayUrl: "/frames/leg_amethyst_lotus.png",
  },
  {
    id: "leg_lilac_crescent",
    name: "Legendary · Lilac Crescent & Gold Brocade",
    tagline: "Rose-gold celestial crescent draped in violet gold-embroidered silk, pink lilies & chains",
    overlayUrl: "/frames/leg_lilac_crescent.png",
  },
  {
    id: "leg_seraph_tiara",
    name: "Legendary · Pearl Angel Wings & Tiara",
    tagline: "Luminous pearl-white feathered angel wings, crystal silver tiara & hanging starlight drops",
    overlayUrl: "/frames/leg_seraph_tiara.png",
  },
  {
    id: "leg_frost_seraph",
    name: "Legendary · Frosted Crystal Seraph",
    tagline: "Frosted crystalline seraph wings, ice-silver botanical wreath, ribbon bow & sapphire drops",
    overlayUrl: "/frames/leg_frost_seraph.png",
  },
  {
    id: "leg_diamond_sovereign",
    name: "Legendary · Prismatic Diamond Crown",
    tagline: "Faceted pure-diamond royal crown, winged heart-gem & rainbow-refracting crystal ribbon bow",
    overlayUrl: "/frames/leg_diamond_sovereign.png",
  },
  {
    id: "leg_glacial_mandala",
    name: "Legendary · Glacial Feather & Ice Halo",
    tagline: "Sculpted white ice-feathers, faceted sapphire crystals & silver runic filigree halo",
    overlayUrl: "/frames/leg_glacial_mandala.png",
  },
  {
    id: "leg_lumina_butterflies",
    name: "Legendary · Lumina Starlight Butterflies",
    tagline: "Swirling lavender-white luminous butterflies drifting through twinkling astral stardust",
    overlayUrl: "/frames/leg_lumina_butterflies.png",
  },
  // Crown Mythic 2D/3D Artisan Collection Frames
  {
    id: "col_twilight_pagoda",
    name: "Twilight · Moonlit Pagoda",
    tagline: "Starry indigo scroll, cascading purple wisteria, sky lanterns & 3D curved pagoda",
    overlayUrl: "/frames/col_twilight_pagoda.png",
  },
  {
    id: "col_twilight_urushi",
    name: "Twilight · Imperial Urushi",
    tagline: "Glossy obsidian Japanese lacquer, 24k gold-leaf fretwork & crimson shrine lanterns",
    overlayUrl: "/frames/col_twilight_urushi.png",
  },
  {
    id: "col_nocturne_sapphire",
    name: "Nocturne · Sapphire Reliquary",
    tagline: "Champagne-gold double oval mirror, starry sapphire cabochons & twin crescents",
    overlayUrl: "/frames/col_nocturne_sapphire.png",
  },
  {
    id: "col_nocturne_bloodmoon",
    name: "Nocturne · Bloodmoon Reliquary",
    tagline: "Hammered rose-gold oval reliquary, crimson garnet cabochons & eclipse crescents",
    overlayUrl: "/frames/col_nocturne_bloodmoon.png",
  },
  {
    id: "col_seraph_amethyst",
    name: "Seraph · Amethyst Crystal Wing",
    tagline: "Liquid dark-chrome gothic thorns fused with sweeping iridescent violet wing",
    overlayUrl: "/frames/col_seraph_amethyst.png",
  },
  {
    id: "col_seraph_valkyrie",
    name: "Seraph · Solar Valkyrie Wing",
    tagline: "Mirrored 24k champagne-gold thorns with radiant amber prism stained-glass wing",
    overlayUrl: "/frames/col_seraph_valkyrie.png",
  },
  {
    id: "col_seraph_twinwing",
    name: "Seraph · Glacier Twin-Wing",
    tagline: "Symmetrical platinum-chrome & ice-crystal dual seraph wings crowning both corners",
    overlayUrl: "/frames/col_seraph_twinwing.png",
  },
  {
    id: "col_baroque_monarch",
    name: "Baroque · Gilded Monarch",
    tagline: "Burnished 24k gold baroque filigree mirror with luminous amber Monarch butterflies",
    overlayUrl: "/frames/col_baroque_monarch.png",
  },
  // 6 Sovereign 1-of-1 Global Limited Edition Frames (Strictly ONE copy ever minted globally!)
  {
    id: "lim_midnight_clockwork_rose",
    name: "Midnight · Clockwork Rose [1/1]",
    tagline: "1-of-1 Sovereign Limited — Shattered obsidian gothic mirror, thorn tree, navy roses & Roman pocket clock",
    overlayUrl: "/frames/lim_midnight_clockwork_rose.png",
    maxGlobalSupply: 1,
  },
  {
    id: "lim_crimson_cathedral_shatter",
    name: "Cathedral · Crimson Shatter [1/1]",
    tagline: "1-of-1 Sovereign Limited — Carved antique bronze baroque frame with crimson-backed shattered cathedral glass",
    overlayUrl: "/frames/lim_crimson_cathedral_shatter.png",
    maxGlobalSupply: 1,
  },
  {
    id: "lim_eclipse_duality_sovereign",
    name: "Eclipse · Abyss & Seraph [1/1]",
    tagline: "1-of-1 Sovereign Limited — Split dual-realm stained glass: abyssal violet thorns vs 24k divine sunburst",
    overlayUrl: "/frames/lim_eclipse_duality_sovereign.png",
    maxGlobalSupply: 1,
  },
  {
    id: "lim_prism_horizon_rift",
    name: "Prism · Horizon Rift [1/1]",
    tagline: "1-of-1 Sovereign Limited — Impasto cobalt-gold prism currents, sumi-e ink vortex & azure diamond flares",
    overlayUrl: "/frames/lim_prism_horizon_rift.png",
    maxGlobalSupply: 1,
  },
  {
    id: "lim_void_canvas_vortex",
    name: "Void · Astral Impasto [1/1]",
    tagline: "1-of-1 Sovereign Limited — Deep-space liquid platinum-violet impasto swirl & translucent glass prism",
    overlayUrl: "/frames/lim_void_canvas_vortex.png",
    maxGlobalSupply: 1,
  },
  {
    id: "lim_kitsune_iridescent_shrine",
    name: "Shrine · Nine-Tails Iridescence [1/1]",
    tagline: "1-of-1 Sovereign Limited — Dark Japanese shrine roof, cyan moon, psychedelic marbled sky & kitsune halo",
    overlayUrl: "/frames/lim_kitsune_iridescent_shrine.png",
    maxGlobalSupply: 1,
  },
  // Super Limited Advance Christmas 2026 Tester Exclusive (Never in Shop or Relics!)
  {
    id: "lim_arcane_jinx",
    name: "Arcane · Jinx [Tester Limited]",
    tagline: "Super Limited Tester Exclusive — Backlit Arcane Zaun cathedral stained glass, hammered brass gears & neon shimmer graffiti",
    overlayUrl: "/frames/lim_arcane_jinx.png",
    isTesterExclusive: true,
  },
  // Expansion Mythic & Sovereign 1/1 Sculptural Frames
  {
    id: "exp_celestial_weaver",
    name: "Celestial · Weaver & Moons",
    tagline: "3D orbital gold-aurora planetary ribbons, giant ringed silver moon & star-weave crown",
    overlayUrl: "/frames/exp_celestial_weaver.png",
  },
  {
    id: "exp_golden_eclipse_eye",
    name: "Sovereign · 24k Eclipse Eye",
    tagline: "Black-lacquer & 24k gold-leaf solar eclipse eye pierced by a ceremonial golden arrow",
    overlayUrl: "/frames/exp_golden_eclipse_eye.png",
  },
  {
    id: "exp_nightmoth_pyre",
    name: "Nocturne · Night-Moth Pyre",
    tagline: "Starry obsidian velvet night-moths emerging through blazing crimson-rose & gold flame tendrils",
    overlayUrl: "/frames/exp_nightmoth_pyre.png",
  },
  {
    id: "exp_raven_sakura",
    name: "Oni · Three Ravens & Sakura",
    tagline: "Swooping jet-black ravens, crimson-blush sumi-e sakura branches & braided crimson knot pendant",
    overlayUrl: "/frames/exp_raven_sakura.png",
  },
  {
    id: "exp_void_cathedral_1of1",
    name: "Altar · Abyssal Cathedral [1/1]",
    tagline: "1-of-1 Sovereign Limited — Golden cathedral crown, monumental obsidian horns & crimson void eye",
    overlayUrl: "/frames/exp_void_cathedral_1of1.png",
    maxGlobalSupply: 1,
  },
  {
    id: "exp_monarch_nebula_1of1",
    name: "Monarch · Nebula Butterfly [1/1]",
    tagline: "1-of-1 Sovereign Limited — Giant cosmic marbled butterfly wings, 24k gold crescent & pearl butterfly crest",
    overlayUrl: "/frames/exp_monarch_nebula_1of1.png",
    maxGlobalSupply: 1,
  },
  {
    id: "exp_eclipse_katana_1of1",
    name: "Eclipse · Katana & Wolf [1/1]",
    tagline: "1-of-1 Sovereign Limited — Royal-indigo katana hilt & tassels, howling spirit wolf, crow & cobalt roses",
    overlayUrl: "/frames/exp_eclipse_katana_1of1.png",
    maxGlobalSupply: 1,
  },
  {
    id: "exp_hannya_ravens_1of1",
    name: "Hannya · Oni & Ravens [1/1]",
    tagline: "1-of-1 Sovereign Limited — Sculpted ivory Hannya Oni mask, three black ravens, blush sakura & red silk knot",
    overlayUrl: "/frames/exp_hannya_ravens_1of1.png",
    maxGlobalSupply: 1,
  },
  {
    id: "myth_bloodmoon_wisteria",
    name: "Upper Moon · Bloodmoon Wisteria",
    tagline: "Crimson blood moon, cascading wisteria blossoms, folding fan, red spider lilies & forged katana over ink clouds",
    overlayUrl: "/frames/myth_bloodmoon_wisteria.png",
  },
  {
    id: "myth_qilin_gilded_mist",
    name: "Twin Qilin · Gilded Silver Mist",
    tagline: "Intertwined obsidian & snow-white Qilins framed in champagne-gold foil glitter, silver sumi-e mist & crimson silk",
    overlayUrl: "/frames/myth_qilin_gilded_mist.png",
  },
  {
    id: "myth_qilin_obsidian_gold",
    name: "Twin Qilin · Obsidian Molten Gold",
    tagline: "Pitch-black & luminous white Qilins forged across blazing 24k molten gold leaf & blood-crimson silk ribbons",
    overlayUrl: "/frames/myth_qilin_obsidian_gold.png",
  },
  {
    id: "myth_qilin_azure_spirit",
    name: "Twin Qilin · Abyssal Azure Spirit",
    tagline: "Snow-white & obsidian Qilins coiled in electric sapphire foil glitter & luminous jade-cyan spirit ribbons",
    overlayUrl: "/frames/myth_qilin_azure_spirit.png",
  },
  {
    id: "myth_obsidian_lotus",
    name: "Mythic · Obsidian Lotus & Molten Gold",
    tagline: "Carved obsidian-gold museum rail with bursting gold-veined lotus petals & molten violet-gold ember waves",
    overlayUrl: "/frames/myth_obsidian_lotus.png",
  },
  {
    id: "myth_opera_dragon",
    name: "Mythic · Imperial Opera Dragon",
    tagline: "Gilded Peking Opera dragon crests, vermilion flame accents & sweeping impasto sumi-e oil brushstrokes",
    overlayUrl: "/frames/myth_opera_dragon.png",
  },
  {
    id: "myth_sumie_brush",
    name: "Mythic · Grand Sumi-e Brush",
    tagline: "Carved wood & gold calligraphy brush sweeping explosive wet black ink over vermilion-gold wave tapestry",
    overlayUrl: "/frames/myth_sumie_brush.png",
  },
  {
    id: "myth_yinyang_siren",
    name: "Mythic · Yin-Yang Ink Duality",
    tagline: "Split obsidian & ivory gallery frame crowned with Taijitu seal, ethereal silk tails & crimson blossoms",
    overlayUrl: "/frames/myth_yinyang_siren.png",
  },
  {
    id: "myth_abyssal_drift",
    name: "Mythic · Abyssal Void Drift",
    tagline: "Graphic ink-outlined teal-cerulean void tendrils, basalt shards, golden spores & white origami vessel",
    overlayUrl: "/frames/myth_abyssal_drift.png",
  },
  {
    id: "myth_crimson_covenant",
    name: "Mythic · Crimson Eclipse Covenant",
    tagline: "Engraved blood-crimson tarot frame crowned by a blazing solar eclipse, gothic ruins & golden astrolabe",
    overlayUrl: "/frames/myth_crimson_covenant.png",
  },
  {
    id: "myth_gilded_mahakala",
    name: "Mythic · Imperial Peacock Deity",
    tagline: "Dunhuang 24k gold-leaf temple molding with crimson-emerald peacock plumes, eclipse, bells & spirit stag",
    overlayUrl: "/frames/myth_gilded_mahakala.png",
  },
  {
    id: "myth_kitsune_ghostfire",
    name: "Mythic · Kitsune Ghostfire Scroll",
    tagline: "Sumi-e scroll frame ablaze with jade ghostfire, three celestial orbs, crimson nine-tails & kirikane gold",
    overlayUrl: "/frames/myth_kitsune_ghostfire.png",
  },
  {
    id: "myth_astral_chronosphere",
    name: "Mythic · Astral Chronosphere Tide",
    tagline: "Royal cobalt-sapphire & celestial brass clockwork astrolabe rings cresting with pearl-white cloud waves",
    overlayUrl: "/frames/myth_astral_chronosphere.png",
  },
  {
    id: "myth_nocturne_starwhale",
    name: "Mythic · Nocturne Starwhale Astrolabe",
    tagline: "Midnight violet watercolor & hand-etched silver filigree rings, eclipse moon & celestial starwhale",
    overlayUrl: "/frames/myth_nocturne_starwhale.png",
  },
  {
    id: "myth_scarlet_citadel",
    name: "Mythic · Scarlet Obsidian Inferno",
    tagline: "Razor-crisp architectural matte-black & scarlet frame slashed by asymmetric hand-inked sumi-e black and blood-crimson flames",
    overlayUrl: "/frames/myth_scarlet_citadel.png",
  },
  {
    id: "myth_crimson_spiderlily",
    name: "Mythic · Crimson Lily & Spiderweb",
    tagline: "Dark Tokyo editorial ink frame with angular scarlet spiderweb, crimson swallowtail butterflies, red spider lilies & halftone stars",
    overlayUrl: "/frames/myth_crimson_spiderlily.png",
  },
  {
    id: "myth_baroque_starlight",
    name: "Mythic · Gilded Baroque Starlight",
    tagline: "Museum Baroque oil-painted sunlit cumulus clouds & elongated hammered 24k gold celestial compass stars around a gilt oval",
    overlayUrl: "/frames/myth_baroque_starlight.png",
  },
  {
    id: "myth_sovereign_ribbon",
    name: "Mythic · Fleur-de-Lis & Velvet Ribbon",
    tagline: "Tarnished antique-gold fleur-de-lis royal crown with ruby cabochons & gold-stitched wine-crimson silk ribbon over matte noir",
    overlayUrl: "/frames/myth_sovereign_ribbon.png",
  },
  {
    id: "myth_iridescent_leviathan",
    name: "Mythic · Iridescent Ink Leviathan",
    tagline: "Contemporary Japanese ink & gouache obsidian koi-leviathan with translucent mint-jade fins, opal flecks & golden-vermilion ribbons",
    overlayUrl: "/frames/myth_iridescent_leviathan.png",
  },
  {
    id: "myth_jade_goldleaf_dragon",
    name: "Mythic · Emerald Gold-Leaf Dragon",
    tagline: "Traditional Japanese emerald sumi-e watercolor dragon surging through celadon ink mist splashed with hammered 24k gold leaf",
    overlayUrl: "/frames/myth_jade_goldleaf_dragon.png",
  },
];

export function getFrameById(id: FrameId): FrameOption {
  return FRAMES.find((f) => f.id === id) ?? FRAMES[0];
}

export const MORPHS: MorphPalette[] = COLOR_HUNT_MORPHS.map((m: ColorHuntMorphDef) => ({ ...m }));

export const AURAS: AuraOption[] = [
  { id: "none", name: "None", tagline: "Pure matte cardstock finish" },
  {
    id: "holographic_glint",
    name: "Holographic Sheen",
    tagline: "Subtle diagonal prismatic foil sweep",
  },
  {
    id: "rising_embers",
    name: "Floating Dust Motes",
    tagline: "Gentle drifting ambient light particles",
  },
  {
    id: "crackling_lightning",
    name: "Edge Shimmer",
    tagline: "Soft traveling light glint along card rim",
  },
  {
    id: "sakura_drift",
    name: "Petal Drift",
    tagline: "Airy drifting sakura petals at margins",
  },
  ...CARD_GLOWS.map((glow) => ({
    id: glow.id,
    name: glow.name,
    tagline: `${glow.tagline} (${glow.gradientHexes.join(" → ")})`,
  })),
];

export function getMorphById(id: MorphId): MorphPalette {
  return MORPHS.find((m) => m.id === id) ?? MORPHS[0];
}
